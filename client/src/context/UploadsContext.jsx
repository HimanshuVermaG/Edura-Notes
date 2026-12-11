import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { apiUpload } from '../api/client';
import UploadsPanel from '../components/UploadsPanel';
import { useAuth } from './AuthContext';
import { nextToStart, patchItem, queueSummary } from '../utils/uploadQueue';

const UploadsContext = createContext(null);
let lastId = 0;

// App-wide upload queue: files keep uploading while the user moves between pages,
// and the floating UploadsPanel shows their progress.
export function UploadsProvider({ children }) {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [completedVersion, setCompletedVersion] = useState(0);
  const controllers = useRef(new Map());
  const update = useCallback((id, patch) => setItems((current) => patchItem(current, id, patch)), []);

  // items: [{ file or driveLink, title, folderId, isPublic, description }]
  const enqueue = useCallback((newItems) => {
    setItems((current) => [
      ...current,
      ...newItems.map((item) => ({ ...item, id: `upload-${++lastId}`, status: 'queued', progress: 0, error: '' })),
    ]);
  }, []);

  useEffect(() => {
    for (const item of nextToStart(items)) {
      if (controllers.current.has(item.id)) continue;
      const controller = new AbortController();
      controllers.current.set(item.id, controller);
      update(item.id, { status: 'uploading', progress: 0, error: '' });
      const formData = new FormData();
      if (item.file) formData.append('file', item.file);
      else formData.append('driveLink', item.driveLink);
      formData.append('title', item.title);
      if (item.description) formData.append('description', item.description);
      if (item.folderId) formData.append('folderId', item.folderId);
      formData.append('isPublic', String(Boolean(item.isPublic)));
      apiUpload('/notes', formData, {
        signal: controller.signal,
        onProgress: (progress) => update(item.id, { progress }),
      })
        .then((note) => {
          update(item.id, { status: 'done', progress: 100, note });
          setCompletedVersion((value) => value + 1);
        })
        .catch((error) => update(item.id, error.name === 'AbortError'
          ? { status: 'cancelled' }
          : { status: 'failed', error: error.message || 'Upload failed' }))
        .finally(() => controllers.current.delete(item.id));
    }
  }, [items, update]);

  const cancel = useCallback((id) => {
    const controller = controllers.current.get(id);
    if (controller) controller.abort();
    else update(id, { status: 'cancelled' });
  }, [update]);

  const retry = useCallback((id) => update(id, { status: 'queued', progress: 0, error: '' }), [update]);

  const clearFinished = useCallback(() => {
    setItems((current) => current.filter((item) => item.status === 'queued' || item.status === 'uploading'));
  }, []);

  // A different account (or signing out) must not see or keep the previous user's uploads.
  const userId = user?._id || null;
  const previousUserId = useRef(userId);
  useEffect(() => {
    if (previousUserId.current === userId) return;
    previousUserId.current = userId;
    controllers.current.forEach((controller) => controller.abort());
    setItems([]);
  }, [userId]);

  const summary = useMemo(() => queueSummary(items), [items]);

  // Leaving the page would drop the uploads still running.
  useEffect(() => {
    if (!summary.active) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [summary.active]);

  const value = useMemo(
    () => ({ items, summary, completedVersion, enqueue, cancel, retry, clearFinished }),
    [items, summary, completedVersion, enqueue, cancel, retry, clearFinished],
  );

  return (
    <UploadsContext.Provider value={value}>
      {children}
      <UploadsPanel items={items} summary={summary} onCancel={cancel} onRetry={retry} onClear={clearFinished} />
    </UploadsContext.Provider>
  );
}

export function useUploads() {
  const context = useContext(UploadsContext);
  if (!context) throw new Error('useUploads must be used inside UploadsProvider');
  return context;
}
