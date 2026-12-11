import { joinDownload } from '../utils/sharedDownload';

const getToken = () => localStorage.getItem('notes_token');

/** Base URL for API (empty = same origin / Vite proxy). Set VITE_API_URL when backend is on another host (e.g. Vercel). */
const apiBase = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

/** Full URL for an API path (e.g. '/notes' -> 'https://api.example.com/api/notes' or '/api/notes' when apiBase is empty). */
export function getApiUrl(path) {
  if (typeof path !== 'string' || path.startsWith('http')) return path;
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${apiBase}/api${p}`;
}

// A 401 from any authenticated call means the token is missing/expired/invalid.
// There's no per-request way to "fix" that, so broadcast it once here and let
// AuthContext (mounted at the app root) sign the user out / redirect, instead
// of every page's fetch `.catch()` silently swallowing it into a blank state.
// Only fire for requests that actually sent a token — an anonymous request
// getting a 401 is expected (e.g. hitting a protected route while a guest)
// and shouldn't force a sign-out.
function notifyUnauthorized(hadToken) {
  if (hadToken) window.dispatchEvent(new CustomEvent('edura:unauthorized'));
}

export async function api(url, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers,
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(getApiUrl(url), { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) notifyUnauthorized(!!token);
    throw Object.assign(new Error(data.message || res.statusText || 'Request failed'), { status: res.status });
  }
  return data;
}

export async function apiForm(url, formData, options = {}) {
  const token = getToken();
  const headers = { ...options.headers };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(getApiUrl(url), {
    ...options,
    method: options.method || 'POST',
    body: formData,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) notifyUnauthorized(!!token);
    throw Object.assign(new Error(data.message || res.statusText || 'Request failed'), { status: res.status });
  }
  return data;
}

// Multipart upload with progress (fetch can't report upload progress).
// onProgress gets 0–100; aborting the signal rejects with an AbortError.
export function apiUpload(url, formData, { onProgress, signal, method = 'POST' } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'));
      return;
    }
    const token = getToken();
    const xhr = new XMLHttpRequest();
    xhr.open(method, getApiUrl(url));
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch { /* non-JSON error page */ }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
        return;
      }
      if (xhr.status === 401) notifyUnauthorized(!!token);
      reject(Object.assign(new Error(data.message || xhr.statusText || 'Upload failed'), { status: xhr.status }));
    };
    xhr.onerror = () => reject(Object.assign(new Error("Can't reach the server. Check your connection and try again."), { status: 0 }));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(formData);
  });
}

// ─── IndexedDB Blob Cache ─────────────────────────────────────────────────────
// Persists downloaded file blobs across page reloads and browser sessions.
// Uses a TTL of 1 hour so stale files don't linger forever.

const IDB_NAME = 'edura-blob-cache';
const IDB_STORE = 'blobs';
const IDB_VERSION = 2;
// Notes saved with "Save offline": { noteId, fileUrl, blob, note, savedAt }, no TTL.
// shortcut: offline copies don't refresh when the owner replaces the file; re-save to update.
const OFFLINE_STORE = 'offline';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

let _db = null;

function openDB() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE, { keyPath: 'url' });
      if (!db.objectStoreNames.contains(OFFLINE_STORE)) {
        db.createObjectStore(OFFLINE_STORE, { keyPath: 'noteId' }).createIndex('fileUrl', 'fileUrl');
      }
    };
    req.onsuccess = (e) => {
      _db = e.target.result;
      // Another tab is upgrading the database: let it, and reopen on next use.
      _db.onversionchange = () => { _db.close(); _db = null; };
      resolve(_db);
    };
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(url) {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(url);
      req.onsuccess = () => {
        const record = req.result;
        if (!record) return resolve(null);
        // Expire stale entries
        if (Date.now() - record.cachedAt > CACHE_TTL_MS) {
          idbDelete(url);
          return resolve(null);
        }
        resolve(record.blob);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbSet(url, blob) {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ url, blob, cachedAt: Date.now() });
      tx.oncomplete = resolve;
      tx.onerror = resolve; // fail silently
    });
  } catch {
    // IndexedDB unavailable (private browsing, etc.) — no-op
  }
}

async function idbDelete(url) {
  try {
    const db = await openDB(); 
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(url);
  } catch {
    // no-op
  }
}

// In-memory cache as a fast first-layer (avoids IndexedDB round-trip in the
// same tab session — still useful when navigating between notes quickly)
const memCache = new Map();

async function cacheGet(url) {
  if (memCache.has(url)) return memCache.get(url);
  const blob = await idbGet(url);
  if (blob) memCache.set(url, blob);
  return blob || null;
}

async function cacheSet(url, blob) {
  memCache.set(url, blob);
  await idbSet(url, blob);
}

// Export so other modules can explicitly invalidate an entry (e.g. after edit)
export async function invalidateBlobCache(url) {
  memCache.delete(url);
  await idbDelete(url);
}

// Runs one request on a store and resolves with its result once the transaction commits.
function idbRequest(storeName, mode, run) {
  return openDB().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const req = run(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

// fileUrl is the URL the viewer loads the note from (see utils/offlineNotes.js).
export async function saveNoteOffline(note, fileUrl) {
  const blob = await apiGetBlob(fileUrl);
  const record = { noteId: String(note._id), fileUrl, blob, note, savedAt: Date.now() };
  await idbRequest(OFFLINE_STORE, 'readwrite', (store) => store.put(record));
  return record;
}

export const removeNoteOffline = (noteId) => idbRequest(OFFLINE_STORE, 'readwrite', (store) => store.delete(String(noteId)));
export const listOfflineNotes = () => idbRequest(OFFLINE_STORE, 'readonly', (store) => store.getAll()).catch(() => []);
export const getOfflineNote = (noteId) => idbRequest(OFFLINE_STORE, 'readonly', (store) => store.get(String(noteId))).catch(() => null);
const getOfflineBlob = (fileUrl) => idbRequest(OFFLINE_STORE, 'readonly', (store) => store.index('fileUrl').get(fileUrl))
  .then((record) => record?.blob || null)
  .catch(() => null);

// Clears every cached blob and every offline copy. Must be called on sign-out:
// cacheGet() is checked before any auth/network call, so without this a file
// viewed while signed in stays servable (with zero auth check) to anyone using
// the same browser profile for up to the cache's TTL, even after logout.
export async function clearBlobCache() {
  memCache.clear();
  try {
    const db = await openDB();
    await new Promise((resolve) => {
      const tx = db.transaction([IDB_STORE, OFFLINE_STORE], 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.objectStore(OFFLINE_STORE).clear();
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    });
  } catch {
    // IndexedDB unavailable — memCache.clear() above still covers this tab
  }
}

// Account menu "Clear cache": removes every note file this site stored on the device
// (opened, prefetched and saved-offline copies) and the offline app shell, then reloads.
// localStorage (sign-in, bookmarks, joined spaces, theme) is kept.
export async function clearSiteCache() {
  await clearBlobCache();
  try {
    const keys = 'caches' in window ? await caches.keys() : [];
    await Promise.all(keys.filter((key) => key.startsWith('edura-')).map((key) => caches.delete(key)));
  } catch {
    // Cache Storage unavailable (e.g. private mode); the note files are already gone
  }
  window.location.reload();
}
// ─────────────────────────────────────────────────────────────────────────────

// Public file URLs go out without the token: their route ignores it, and Vercel's CDN
// only caches requests that carry no Authorization header.
function fileRequestAuth(url) {
  const token = url.startsWith('/public/') ? null : getToken();
  return { token, headers: token ? { Authorization: `Bearer ${token}` } : {} };
}

export async function apiGetBlob(url) {
  const cached = await cacheGet(url);
  if (cached) return cached;

  const { token, headers } = fileRequestAuth(url);
  let res;
  try {
    res = await fetch(getApiUrl(url), { headers });
  } catch (err) {
    // No connection: use the copy saved with "Save offline", if there is one.
    const saved = await getOfflineBlob(url);
    if (saved) return saved;
    throw err;
  }
  if (!res.ok) {
    if (res.status === 401) notifyUnauthorized(!!token);
    const contentType = res.headers.get('Content-Type') || '';
    const isJson = contentType.includes('application/json');
    const message = isJson
      ? (await res.json().catch(() => ({}))).message
      : null;
    throw Object.assign(new Error(message || res.statusText || 'Failed to load file'), { status: res.status });
  }
  const blob = await res.blob();
  await cacheSet(url, blob);
  return blob;
}

// Downloads a note file into the blob cache, reporting progress through emit.
async function downloadFileBlob(url, signal, emit) {
  const { token, headers } = fileRequestAuth(url);
  let res;
  try {
    res = await fetch(getApiUrl(url), { headers, signal });
  } catch (err) {
    const saved = err.name !== 'AbortError' && await getOfflineBlob(url);
    if (!saved) throw err;
    emit(100);
    return saved;
  }

  if (!res.ok) {
    if (res.status === 401) notifyUnauthorized(!!token);
    const contentType = res.headers.get('Content-Type') || '';
    const isJson = contentType.includes('application/json');
    const message = isJson
      ? (await res.json().catch(() => ({}))).message
      : null;
    throw Object.assign(new Error(message || res.statusText || 'Failed to load file'), { status: res.status });
  }

  const contentLength = res.headers.get('content-length');
  const total = parseInt(contentLength, 10);



  const reader = res.body.getReader();
  let loaded = 0;
  const chunks = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (!contentLength || isNaN(total)) {
      emit(-loaded); // Send negative value to indicate raw bytes instead of percentage
    } else {
      emit(Math.round((loaded / total) * 100));
    }
  }

  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const blob = new Blob(chunks, { type: contentType });
  await cacheSet(url, blob);
  return blob;
}

const startFileDownload = (url) => (signal, emit) => downloadFileBlob(url, signal, emit);

export async function apiGetBlobWithProgress(url, onProgress, signal) {
  const cached = await cacheGet(url);
  if (cached) {
    if (onProgress) onProgress(100);
    return cached;
  }
  // Joins a download a hover prefetch already started instead of fetching the file again.
  return joinDownload(url, startFileDownload(url), { onProgress, signal });
}

// Starts downloading a note file before it's opened (see utils/notePrefetch.js), into the same cache.
export async function prefetchFile(url) {
  if (navigator.onLine === false || navigator.connection?.saveData) return;
  if (await cacheGet(url)) return;
  joinDownload(url, startFileDownload(url), { keepAlive: true }).catch(() => {});
}
