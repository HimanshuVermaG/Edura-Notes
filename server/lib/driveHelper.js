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

import { allowedMimes } from '../middleware/uploadMiddleware.js';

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

// ─── Google Drive API (needs GOOGLE_API_KEY) ──────────────────────────────────
// Reads metadata and folder listings of items shared with "Anyone with the link".

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const DRIVE_NOT_PUBLIC = "This Drive file or folder doesn't exist or isn't shared with 'Anyone with the link'.";
const DRIVE_NOT_SET_UP = "Google Drive folder import isn't set up on this server.";
export const DRIVE_FOLDER_LINK_MESSAGE = 'This is a folder link. Use Upload in My Files to import the files in a folder.';
// shortcut: 100 files / 50 folders per import, page through more if users import bigger folders.
export const DRIVE_IMPORT_MAX_FILES = 100;
const DRIVE_IMPORT_MAX_FOLDERS = 50;
const DRIVE_ID = /^[-\w]{25,}$/;

// Which kind of Drive item a link points at: { kind: 'file' | 'folder', id, resourceKey } or null.
export function parseDriveLink(link) {
  let url;
  try {
    url = new URL(String(link || '').trim());
  } catch {
    return null;
  }
  if (!/(^|\.)drive\.google\.com$/i.test(url.hostname)) return null;
  const resourceKey = url.searchParams.get('resourcekey') || null;
  const folderId = url.pathname.match(/\/folders\/([-\w]+)/)?.[1]
    || (/\/folderview$/.test(url.pathname) ? url.searchParams.get('id') : null);
  if (folderId) return DRIVE_ID.test(folderId) ? { kind: 'folder', id: folderId, resourceKey } : null;
  const fileId = url.pathname.match(/\/file\/d\/([-\w]+)/)?.[1] || url.searchParams.get('id');
  return fileId && DRIVE_ID.test(fileId) ? { kind: 'file', id: fileId, resourceKey } : null;
}

async function driveApi(path, params, resourceKeys = []) {
  const key = process.env.GOOGLE_API_KEY;
  if (!key) throw driveError(503, DRIVE_NOT_SET_UP);
  const url = new URL(`${DRIVE_API}/${path}`);
  for (const [name, value] of Object.entries({ ...params, supportsAllDrives: 'true', key })) url.searchParams.set(name, value);
  const headers = resourceKeys.length ? { 'X-Goog-Drive-Resource-Keys': resourceKeys.join(',') } : {};
  // Never log or return `url`: it contains the API key.
  const res = await fetch(url, { headers });
  if (res.ok) return res.json();
  const body = await res.json().catch(() => ({}));
  const reason = body.error?.errors?.[0]?.reason || body.error?.status || '';
  if (res.status === 404) throw driveError(404, DRIVE_NOT_PUBLIC);
  if (/rateLimit|RESOURCE_EXHAUSTED/i.test(reason)) throw driveError(429, 'Google Drive is busy right now. Try again in a minute.');
  if (res.status === 400 || /accessNotConfigured|keyInvalid|ipRefererBlocked|PERMISSION_DENIED/i.test(reason)) {
    console.error(`[drive] Drive API rejected the server's API key (${res.status} ${reason})`);
    throw driveError(503, DRIVE_NOT_SET_UP);
  }
  if (res.status === 401 || res.status === 403) throw driveError(403, DRIVE_NOT_PUBLIC);
  throw driveError(502, `Google Drive returned an error (${res.status}). Try again later.`);
}

const resourceKeyHeader = (id, resourceKey) => (resourceKey ? [`${id}/${resourceKey}`] : []);

function importSupport(mimeType = '') {
  if (allowedMimes.includes(mimeType)) return { supported: true, reason: null };
  if (mimeType === 'application/vnd.google-apps.shortcut') return { supported: false, reason: "Shortcuts aren't supported" };
  if (mimeType.startsWith('application/vnd.google-apps.')) return { supported: false, reason: "Google Docs files can't be imported; export them as PDF" };
  return { supported: false, reason: 'Only images (JPEG, PNG, GIF, WebP) and PDFs are allowed' };
}

// The link stored on the note; the resource key is kept for files shared before Drive's 2021 link update.
const driveFileLink = (item) => `https://drive.google.com/file/d/${item.id}/view${item.resourceKey ? `?resourcekey=${encodeURIComponent(item.resourceKey)}` : ''}`;

const driveFileInfo = (item, path) => ({
  id: item.id,
  name: item.name,
  mimeType: item.mimeType,
  size: item.size != null ? Number(item.size) : null,
  link: driveFileLink(item),
  ...(path ? { path } : {}),
  ...importSupport(item.mimeType),
});

const ITEM_FIELDS = 'id,name,mimeType,size,resourceKey';

function getDriveItem(id, resourceKey) {
  return driveApi(`files/${id}`, { fields: ITEM_FIELDS }, resourceKeyHeader(id, resourceKey));
}

// Breadth-first listing of a shared folder. Paths start with the folder's own name,
// so the client recreates it like a dropped folder.
async function listDriveFolder(root, resourceKey) {
  // A "/" inside a Drive name would read as another folder level.
  const segment = (name) => String(name || 'Untitled').replace(/\//g, '-');
  const files = [];
  const queue = [{ id: root.id, path: segment(root.name), keys: resourceKeyHeader(root.id, resourceKey || root.resourceKey) }];
  let folderCount = 1;
  let truncated = false;
  while (queue.length && !truncated) {
    const folder = queue.shift();
    let pageToken;
    do {
      const page = await driveApi('files', {
        q: `'${folder.id}' in parents and trashed = false`,
        fields: `nextPageToken,files(${ITEM_FIELDS})`,
        pageSize: '1000',
        orderBy: 'folder,name',
        includeItemsFromAllDrives: 'true',
        ...(pageToken ? { pageToken } : {}),
      }, folder.keys);
      for (const item of page.files || []) {
        const path = `${folder.path}/${segment(item.name)}`;
        if (item.mimeType === FOLDER_MIME) {
          if (folderCount >= DRIVE_IMPORT_MAX_FOLDERS) { truncated = true; break; }
          folderCount += 1;
          queue.push({ id: item.id, path, keys: [...folder.keys, ...resourceKeyHeader(item.id, item.resourceKey)] });
        } else {
          if (files.length >= DRIVE_IMPORT_MAX_FILES) { truncated = true; break; }
          files.push(driveFileInfo(item, path));
        }
      }
      pageToken = page.nextPageToken;
    } while (pageToken && !truncated);
  }
  return { name: root.name, files, truncated };
}

// What a pasted link holds: { kind: 'file', file } or { kind: 'folder', name, files, truncated }.
export async function inspectDriveLink(link) {
  const parsed = parseDriveLink(link);
  if (!parsed) throw driveError(400, 'Paste a Google Drive file or folder link');
  const item = await getDriveItem(parsed.id, parsed.resourceKey);
  if (item.mimeType !== FOLDER_MIME) return { kind: 'file', file: driveFileInfo(item) };
  return { kind: 'folder', ...(await listDriveFolder(item, parsed.resourceKey)) };
}

// Checks a Drive link before it is saved on a note. Without an API key only the link's
// shape can be checked, so the note keeps the old generic name and type.
export async function resolveDriveFileLink(link) {
  const parsed = parseDriveLink(link);
  if (!parsed) throw driveError(400, 'Invalid Google Drive link format');
  if (parsed.kind === 'folder') throw driveError(400, DRIVE_FOLDER_LINK_MESSAGE);
  if (!process.env.GOOGLE_API_KEY) return { originalName: 'Drive File', mimeType: 'application/pdf', size: null };
  const item = await getDriveItem(parsed.id, parsed.resourceKey);
  if (item.mimeType === FOLDER_MIME) throw driveError(400, DRIVE_FOLDER_LINK_MESSAGE);
  const info = driveFileInfo(item);
  if (!info.supported) throw driveError(400, info.reason);
  return { originalName: info.name, mimeType: info.mimeType, size: info.size };
}
