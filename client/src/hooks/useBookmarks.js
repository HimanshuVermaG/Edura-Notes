import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BOOKMARKS_CHANGED_EVENT,
  getBookmarkStorageKey,
  readBookmarks,
  toggleBookmarkId,
  writeBookmarks,
} from '../utils/bookmarks';

export default function useBookmarks(userId) {
  const storageKey = getBookmarkStorageKey(userId);
  const [bookmarkIds, setBookmarkIds] = useState(() => readBookmarks(userId));

  useEffect(() => {
    setBookmarkIds(readBookmarks(userId));
    const handleBookmarksChanged = (event) => {
      if (event.detail?.storageKey === storageKey) setBookmarkIds(event.detail.ids);
    };
    const handleStorage = (event) => {
      if (event.key === storageKey) setBookmarkIds(readBookmarks(userId));
    };
    window.addEventListener(BOOKMARKS_CHANGED_EVENT, handleBookmarksChanged);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(BOOKMARKS_CHANGED_EVENT, handleBookmarksChanged);
      window.removeEventListener('storage', handleStorage);
    };
  }, [storageKey, userId]);

  const toggleBookmark = useCallback((noteId) => {
    const next = toggleBookmarkId(readBookmarks(userId), noteId);
    writeBookmarks(userId, next);
    setBookmarkIds(next);
  }, [userId]);

  const bookmarkedIds = useMemo(() => new Set(bookmarkIds), [bookmarkIds]);
  return { bookmarkIds, bookmarkedIds, toggleBookmark };
}
