export function getResourceType(mimeType) {
  if (!mimeType) return 'raw';
  if (mimeType === 'application/pdf') return 'raw';
  if (mimeType.startsWith('image/')) return 'image';
  return 'raw';
}
