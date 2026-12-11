import { normalizeFolderId } from './folderTree.js';

// The file URL the viewer will request: own notes open in the owner viewer, others in the public one
// (same rule as DriveFileTable's open link). Offline copies are looked up by this URL.
export function offlineFileUrl(note, currentUserId) {
  const ownerId = normalizeFolderId(note.userId);
  return !ownerId || ownerId === String(currentUserId || '')
    ? `/notes/${note._id}/file`
    : `/public/notes/${note._id}/file`;
}

// Saved copies whose note the user can no longer open (deleted, made private, unbookmarked).
export function staleOfflineIds(savedIds, accessibleIds) {
  const keep = new Set(Array.from(accessibleIds, String));
  return savedIds.filter((id) => !keep.has(String(id)));
}
