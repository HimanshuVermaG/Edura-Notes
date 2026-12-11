import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp, RotateCcw, X } from 'lucide-react';

function statusText(item) {
  if (item.status === 'queued') return 'Waiting…';
  if (item.status === 'uploading') return item.progress >= 100 ? 'Processing…' : `${item.progress}%`;
  if (item.status === 'cancelled') return 'Cancelled';
  return null;
}

// Drive-style floating list of uploads; stays on screen across pages.
export default function UploadsPanel({ items, summary, onCancel, onRetry, onClear }) {
  const [collapsed, setCollapsed] = useState(false);
  if (!items.length) return null;

  const heading = summary.active
    ? `Uploading ${summary.active} ${summary.active === 1 ? 'file' : 'files'}`
    : `${summary.done} ${summary.done === 1 ? 'upload' : 'uploads'} complete`;
  const failedNote = summary.failed ? ` · ${summary.failed} failed` : '';

  return createPortal(
    <section className="uploads-panel edura-card" aria-labelledby="uploads-panel-title">
      <header className="uploads-panel-header">
        <h2 id="uploads-panel-title" aria-live="polite">{heading}{failedNote}</h2>
        <button
          type="button"
          className="uploads-panel-icon"
          aria-expanded={!collapsed}
          aria-controls="uploads-panel-list"
          aria-label={collapsed ? 'Show uploads' : 'Hide uploads'}
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="uploads-panel-icon"
          aria-label="Close uploads"
          title={summary.active ? 'Wait for uploads to finish, or cancel them' : 'Close'}
          disabled={summary.active > 0}
          onClick={onClear}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {!collapsed && (
        <ul id="uploads-panel-list" className="uploads-panel-list">
          {items.map((item) => {
            const text = statusText(item);
            const canCancel = item.status === 'queued' || item.status === 'uploading';
            const canRetry = item.status === 'failed' || item.status === 'cancelled';
            return (
              <li key={item.id} className="uploads-panel-row">
                <div className="uploads-panel-main">
                  <span className="uploads-panel-name" title={item.title}>{item.title}</span>
                  {text && <span className="uploads-panel-status">{text}</span>}
                  {item.status === 'done' && (
                    <Link className="uploads-panel-status" to={item.folderId ? `/dashboard?folderId=${item.folderId}` : '/dashboard'}>
                      Uploaded · Open folder
                    </Link>
                  )}
                  {item.status === 'failed' && <span className="uploads-panel-status uploads-panel-error">{item.error}</span>}
                  {item.status === 'uploading' && (
                    <span
                      className="uploads-panel-bar"
                      role="progressbar"
                      aria-label={`Uploading ${item.title}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={item.progress}
                    >
                      <span style={{ width: `${item.progress}%` }} />
                    </span>
                  )}
                </div>
                {canCancel && (
                  <button type="button" className="uploads-panel-icon" aria-label={`Cancel ${item.title}`} title="Cancel" onClick={() => onCancel(item.id)}>
                    <X size={16} aria-hidden="true" />
                  </button>
                )}
                {canRetry && (
                  <button type="button" className="uploads-panel-icon" aria-label={`Retry ${item.title}`} title="Retry" onClick={() => onRetry(item.id)}>
                    <RotateCcw size={16} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>,
    document.body,
  );
}
