// Extracts a Drive file id only from an actual drive.google.com URL — the
// previous check (`/[-\w]{25,}/` matched anywhere) accepted any 25+ char
// token, letting a non-Drive URL be stored and later rendered to other users
// as a trustworthy "Drive link". Not server-side exploitable (fetchDriveStream
// always hits the hardcoded drive.google.com endpoint regardless), but there's
// no reason to accept and store a link that isn't actually one.
export function extractDriveFileId(link) {
  if (!link) return null;
  let url;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (!/(^|\.)drive\.google\.com$/i.test(url.hostname)) return null;
  const match = link.match(/[-\w]{25,}/);
  return match ? match[0] : null;
}

const DRIVE_NOT_SHARED = "This Google Drive file isn't shared publicly.";

function driveError(status, message) {
  return Object.assign(new Error(message), { status });
}

// Maps a fetchDriveStream failure to an HTTP reply. Errors without a status
// come from fetch itself (DNS, timeout), so Drive could not be reached.
export function driveErrorResponse(err) {
  if (err?.status) return { status: err.status, message: err.message };
  return { status: 502, message: 'Google Drive could not be reached. Try again.' };
}

export async function fetchDriveStream(fileId) {
  const initialUrl = `https://drive.google.com/uc?export=download&id=${fileId}`;
  let response = await fetch(initialUrl);

  // Google Drive returns 200 OK with HTML for the virus scan warning page
  const contentType = response.headers.get('content-type') || '';
  if (response.ok && contentType.includes('text/html')) {
    const text = await response.text();
    
    // Check if there is a download form (new Google Drive structure)
    const formMatch = text.match(/<form[^>]*id="download-form"[^>]*action="([^"]+)"/i);
    if (formMatch) {
      const actionUrl = formMatch[1];
      const url = new URL(actionUrl.startsWith('http') ? actionUrl : `https://drive.google.com${actionUrl}`);
      
      const inputRegex = /<input[^>]*type="hidden"[^>]*name="([^"]+)"[^>]*value="([^"]*)"/gi;
      let match;
      while ((match = inputRegex.exec(text)) !== null) {
        url.searchParams.append(match[1], match[2]);
      }
      
      response = await fetch(url.toString());
    } else {
      // Fallback for older structure: look for confirm token
      const match = text.match(/confirm=([a-zA-Z0-9-_]+)/);
      if (match) {
        const confirmToken = match[1];
        const confirmUrl = `https://drive.google.com/uc?export=download&id=${fileId}&confirm=${confirmToken}`;
        response = await fetch(confirmUrl);
      } else {
        throw driveError(403, DRIVE_NOT_SHARED);
      }
    }
  }

  if (!response.ok) {
    if (response.status === 404) throw driveError(404, 'This file was removed from Google Drive.');
    if (response.status === 401 || response.status === 403) throw driveError(403, DRIVE_NOT_SHARED);
    throw driveError(502, `Google Drive returned an error (${response.status}). Try again later.`);
  }

  // Ensure we didn't get HTML again
  const finalContentType = response.headers.get('content-type') || '';
  if (finalContentType.includes('text/html')) {
    throw driveError(403, DRIVE_NOT_SHARED);
  }

  return response;
}
