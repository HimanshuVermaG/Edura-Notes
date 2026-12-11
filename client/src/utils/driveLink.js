// A bare "25+ word/hyphen characters somewhere in the string" check accepts
// any non-URL string — this actually requires a drive.google.com URL.
// Folder links are imported file by file (see GET /notes/drive-info), never saved as one note.
export const isDriveFolderLink = (link) => isValidDriveLink(link) && /\/folders\/|\/folderview\b/i.test(link);

export function isValidDriveLink(link) {
  if (!link) return false;
  try {
    const url = new URL(link);
    return /(^|\.)drive\.google\.com$/i.test(url.hostname) && /[-\w]{25,}/.test(link);
  } catch {
    return false;
  }
}
