// One download per key, shared by everyone who asks for it while it runs (a hover prefetch
// and the viewer), so a file is never fetched twice at once. Progress reaches every caller.
const running = new Map(); // key -> { promise, controller, listeners, waiters, keepAlive }

const abortError = () => new DOMException('The operation was aborted.', 'AbortError');

// start(signal, emit) does the actual download once per key; emit(progress) reaches every onProgress.
// A caller whose signal aborts stops waiting; the download itself is aborted only when nobody
// is left waiting and no keepAlive caller (a prefetch) joined, so switching notes quickly
// still stops downloading files nobody wants.
export function joinDownload(key, start, { onProgress, signal, keepAlive = false } = {}) {
  if (signal?.aborted) return Promise.reject(abortError());
  let entry = running.get(key);
  if (!entry) {
    const controller = new AbortController();
    const listeners = new Set();
    entry = { controller, listeners, waiters: 0, keepAlive: false };
    entry.promise = Promise.resolve()
      .then(() => start(controller.signal, (progress) => listeners.forEach((listener) => listener(progress))))
      .finally(() => {
        if (running.get(key) === entry) running.delete(key);
      });
    running.set(key, entry);
  }
  const joined = entry;
  joined.keepAlive ||= keepAlive;
  joined.waiters += 1;
  if (onProgress) joined.listeners.add(onProgress);

  return new Promise((resolve, reject) => {
    let left = false;
    const leave = () => {
      if (left) return false;
      left = true;
      joined.waiters -= 1;
      if (onProgress) joined.listeners.delete(onProgress);
      signal?.removeEventListener('abort', onAbort);
      return true;
    };
    function onAbort() {
      if (!leave()) return;
      if (!joined.waiters && !joined.keepAlive) joined.controller.abort();
      reject(abortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    joined.promise.then(
      (value) => { if (leave()) resolve(value); },
      (err) => { if (leave()) reject(err); },
    );
  });
}
