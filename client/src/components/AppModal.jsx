import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

// Small dialog shell: Escape and backdrop click close it (unless busy), focus moves
// into it on open and back to the opener on close.
export default function AppModal({ open, onClose, labelledBy, busy = false, wide = false, onSubmit, children }) {
  const dialogRef = useRef(null);
  const latest = useRef({ busy, onClose });
  latest.current = { busy, onClose };

  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    const first = dialogRef.current?.querySelector('[autofocus], input:not([type="hidden"]):not([disabled]), select, textarea, button:not(.btn-close)');
    first?.focus();
    const onKey = (event) => {
      if (event.key === 'Escape' && !latest.current.busy) latest.current.onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener instanceof HTMLElement && document.contains(opener)) opener.focus();
    };
  }, [open]);

  if (!open) return null;
  const Tag = onSubmit ? 'form' : 'div';
  return createPortal(
    <div
      className="app-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <Tag
        ref={dialogRef}
        className={`app-modal edura-card p-4${wide ? ' app-modal-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        onSubmit={onSubmit}
      >
        {children}
      </Tag>
    </div>,
    document.body,
  );
}
