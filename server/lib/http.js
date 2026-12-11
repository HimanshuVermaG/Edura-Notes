import { allowedMimes } from '../middleware/uploadMiddleware.js';

// Strips CR/LF/quotes/control characters from a user-supplied filename before
// it goes into a Content-Disposition header, so an uploaded file's original
// name can't break out of the quoted value and inject extra header directives.
export function sanitizeFilenameForHeader(name) {
  const cleaned = String(name || 'file')
    .replace(/[\r\n"]/g, '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .trim();
  return cleaned || 'file';
}

export function getMimeType(note) {
  if (note.mimeType) return note.mimeType;
  const ext = (note.fileName || '').toLowerCase().replace(/.*\./, '');
  const mime = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };
  return mime[ext] || 'application/octet-stream';
}

// Headers for every note file reply. The type comes from the note and must be an allowed upload
// type, never from Drive or Cloudinary, so a swapped or mislabeled file can't be served as HTML or
// SVG; nosniff and the sandbox CSP stop it running as a page even when the URL is opened directly.
export function setNoteFileHeaders(res, note, { contentLength, fileName }) {
  const type = getMimeType(note);
  res.setHeader('Content-Type', allowedMimes.includes(type) ? type : 'application/octet-stream');
  if (contentLength) res.setHeader('Content-Length', contentLength);
  res.setHeader('Content-Disposition', `inline; filename="${sanitizeFilenameForHeader(fileName)}"`);
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Type, Content-Disposition');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
}
