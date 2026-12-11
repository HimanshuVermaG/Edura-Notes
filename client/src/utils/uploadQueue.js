// Pure helpers for the upload queue in context/UploadsContext.jsx.
export const MAX_PARALLEL_UPLOADS = 2;

// Queued items that may start now without going over the parallel limit.
export function nextToStart(items, maxParallel = MAX_PARALLEL_UPLOADS) {
  const running = items.filter((item) => item.status === 'uploading').length;
  return items.filter((item) => item.status === 'queued').slice(0, Math.max(0, maxParallel - running));
}

export function queueSummary(items) {
  const count = (status) => items.filter((item) => item.status === status).length;
  const queued = count('queued');
  const uploading = count('uploading');
  return {
    total: items.length,
    queued,
    uploading,
    active: queued + uploading,
    done: count('done'),
    failed: count('failed'),
    cancelled: count('cancelled'),
  };
}

export const patchItem = (items, id, patch) => items.map((item) => (item.id === id ? { ...item, ...patch } : item));
