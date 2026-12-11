// Client-side checks before upload; the server checks size and type again.
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const ALLOWED_EXT = ['.pdf', '.jpg', '.jpeg', '.png', '.gif', '.webp'];

export function validateUploadFile(file) {
  if (!file) return 'Please select a file';
  if (file.size > MAX_FILE_SIZE) return 'File must be 10 MB or smaller';
  const ext = '.' + (file.name.split('.').pop() || '').toLowerCase();
  if (!ALLOWED_EXT.includes(ext) && !ALLOWED_TYPES.includes(file.type)) {
    return 'Only images (JPEG, PNG, GIF, WebP) and PDFs are allowed';
  }
  return null;
}

// "Chapter 4.pdf" -> "Chapter 4", used to prefill the title.
export const titleFromFileName = (name = '') => name.replace(/\.[^.]+$/, '').trim();
