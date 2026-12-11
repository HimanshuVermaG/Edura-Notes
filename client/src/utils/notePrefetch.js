// Start downloading a Drive note while the user is still pointing at it, so Google's
// 1–3 s wait before the first byte overlaps with the click instead of following it.
const MAX_PREFETCH_BYTES = 10 * 1024 * 1024;
const HOVER_DELAY_MS = 150;

// shortcut: Drive notes ≤10 MB with a known size only; widen to uploaded files if those opens also feel slow.
// Owner lists carry driveLink; replies about other people's notes carry isDrive instead. Older Drive notes have no size.
export const shouldPrefetch = (note) => Boolean(note)
  && Boolean(note.driveLink || note.isDrive)
  && note.size != null
  && note.size <= MAX_PREFETCH_BYTES;

const hoverTimers = new Map(); // fileUrl -> timeout, kept outside renders so leave always clears enter
let viewerWarmed = false;

function startOpening(fileUrl) {
  clearTimeout(hoverTimers.get(fileUrl));
  hoverTimers.delete(fileUrl);
  if (!viewerWarmed) {
    viewerWarmed = true;
    // Same chunk SecureNoteViewerLazy loads; it also starts the PDF worker.
    import('../components/SecureNoteViewer').catch(() => { viewerWarmed = false; });
  }
  // Loaded lazily so this file stays importable in node tests (api/client uses import.meta.env).
  import('../api/client').then(({ prefetchFile }) => prefetchFile(fileUrl)).catch(() => {});
}

// Handlers for a note's open link or button; fileUrl is the URL the viewer will request.
export function openIntentProps(fileUrl) {
  return {
    onPointerEnter: () => {
      clearTimeout(hoverTimers.get(fileUrl));
      hoverTimers.set(fileUrl, setTimeout(() => startOpening(fileUrl), HOVER_DELAY_MS));
    },
    onPointerLeave: () => {
      clearTimeout(hoverTimers.get(fileUrl));
      hoverTimers.delete(fileUrl);
    },
    onFocus: () => startOpening(fileUrl),
    onPointerDown: () => startOpening(fileUrl),
  };
}
