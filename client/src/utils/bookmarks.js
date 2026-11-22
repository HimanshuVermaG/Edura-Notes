export const BOOKMARKS_CHANGED_EVENT = 'notes:bookmarks-changed';

export function getBookmarkStorageKey(userId) {
  return userId ? `community_bookmarks_${userId}` : 'community_bookmarks';
}

export function normalizeBookmarkIds(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((id) => String(id || '').trim()).filter(Boolean))];
}

export function parseBookmarkIds(serialized) {
  try {
    return normalizeBookmarkIds(JSON.parse(serialized || '[]'));
  } catch {
    return [];
  }
}

export function toggleBookmarkId(bookmarkIds, noteId) {
  const id = String(noteId || '').trim();
  if (!id) return normalizeBookmarkIds(bookmarkIds);
  const current = normalizeBookmarkIds(bookmarkIds);
  return current.includes(id)
    ? current.filter((bookmarkId) => bookmarkId !== id)
    : [...current, id];
}

export function readBookmarks(userId) {
  if (typeof window === 'undefined') return [];
  try {
    return parseBookmarkIds(window.localStorage.getItem(getBookmarkStorageKey(userId)));
  } catch {
    return [];
  }
}

export function writeBookmarks(userId, bookmarkIds) {
  const ids = normalizeBookmarkIds(bookmarkIds);
  if (typeof window === 'undefined') return ids;
  const storageKey = getBookmarkStorageKey(userId);
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(ids));
    window.dispatchEvent(new CustomEvent(BOOKMARKS_CHANGED_EVENT, {
      detail: { storageKey, ids },
    }));
  } catch {
    // Keep the in-memory state usable if browser storage is unavailable.
  }
  return ids;
}
