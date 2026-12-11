import { useParams, Link, useNavigate } from 'react-router-dom';
import { useState, useEffect, useCallback } from 'react';
import { Info, Moon, Share2, Sun } from 'lucide-react';
import { api, getOfflineNote } from '../api/client';
import useRecordView from '../hooks/useRecordView';
import SecureNoteViewerLazy from '../components/SecureNoteViewerLazy';
import { useSeo } from '../utils/seo';
import { loadErrorMessage } from '../utils/loadError';
import { noteShareData } from '../utils/share';
import { useToast } from '../context/ToastContext';

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.25;

export default function PublicNoteView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [note, setNote] = useState(null);
  useRecordView(id, Boolean(note));
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [invertColors, setInvertColors] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const { addToast } = useToast();

  useSeo({
    title: note ? note.title : 'Shared Note',
    description: note
      ? (note.description || `View "${note.title}" shared on Notes Handling.`)
      : 'View shared notes on Notes Handling.',
    canonicalPath: `/view/note/${id}`,
    // Loading/error/private states shouldn't be indexed as if the note were viewable.
    noindex: !note,
  });

  const backUrl = note?.userId?._id ? `/profile/${note.userId._id}` : '/';
  const handleBack = useCallback(() => navigate(backUrl), [navigate, backUrl]);

  const zoomIn = useCallback(() => {
    setZoom((z) => Math.min(z + ZOOM_STEP, ZOOM_MAX));
  }, []);
  const zoomOut = useCallback(() => {
    setZoom((z) => Math.max(z - ZOOM_STEP, ZOOM_MIN));
  }, []);

  useEffect(() => {
    if (!id) {
      setError('Invalid note');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    api(`/public/notes/${id}`)
      .then(setNote)
      .catch(async (err) => {
        // No connection: open the copy saved with "Save offline", if any.
        const saved = !err.status && await getOfflineNote(id);
        if (saved) setNote(saved.note);
        else setError(loadErrorMessage(err, 'Note not found or private'));
      })
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === 'Escape') handleBack();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [handleBack]);

  const handleShare = useCallback(async () => {
    const data = noteShareData(note, window.location.origin);
    if (navigator.share) {
      try {
        await navigator.share(data);
      } catch (err) {
        if (err.name !== 'AbortError') addToast("Couldn't share this note.", 'error');
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(data.url);
      addToast('Link copied.', 'success');
    } catch {
      addToast(`Copy this link: ${data.url}`, 'info');
    }
  }, [note, addToast]);

  const preventContextMenu = useCallback((e) => e.preventDefault(), []);
  const preventDrag = useCallback((e) => e.preventDefault(), []);

  if (loading) {
    return (
      <div className="fullscreen-pdf-loading">
        <div className="spinner-border text-primary" role="status">
          <span className="visually-hidden">Loading...</span>
        </div>
      </div>
    );
  }

  if (error || !note) {
    return (
      <div className="fullscreen-pdf-loading d-flex flex-column align-items-center justify-content-center gap-3">
        <p className="text-danger mb-0">{error || 'Note not found or private'}</p>
        <Link to="/" className="btn btn-edura px-4">
          Home
        </Link>
      </div>
    );
  }

  return (
    <div
      className="fullscreen-pdf-wrapper secure-note-viewer secure-note-watermark no-drag"
      onContextMenu={preventContextMenu}
      onDragStart={preventDrag}
    >
      <div className="fullscreen-pdf-bar">
        <span className="fullscreen-pdf-title text-truncate" title={note.title}>{note.title}</span>
        <div className="d-flex align-items-center gap-2">
          <div className="fullscreen-pdf-zoom" role="group" aria-label="Zoom">
            <button
              type="button"
              className="fullscreen-pdf-zoom-btn"
              onClick={zoomOut}
              disabled={zoom <= ZOOM_MIN}
              title="Zoom out"
              aria-label="Zoom out"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M19 13H5v-2h14v2z"/></svg>
            </button>
            <span className="fullscreen-pdf-zoom-value" aria-live="polite">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              className="fullscreen-pdf-zoom-btn"
              onClick={zoomIn}
              disabled={zoom >= ZOOM_MAX}
              title="Zoom in"
              aria-label="Zoom in"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>
            </button>
            <button
              type="button"
              className="fullscreen-pdf-zoom-btn ms-2"
              onClick={() => setInvertColors(v => !v)}
              title="Toggle Dark Mode"
              aria-label="Toggle Dark Mode"
            >
              {invertColors ? <Sun size={14} /> : <Moon size={14} />}
            </button>
          </div>
          <div className="fullscreen-pdf-zoom" role="group" aria-label="Note actions">
            <button
              type="button"
              className="fullscreen-pdf-zoom-btn"
              onClick={() => setShowInfo((v) => !v)}
              title="Note details"
              aria-label="Note details"
              aria-expanded={showInfo}
              aria-controls="note-details"
            >
              <Info size={15} />
            </button>
            <button type="button" className="fullscreen-pdf-zoom-btn" onClick={handleShare} title="Share" aria-label="Share">
              <Share2 size={15} />
            </button>
          </div>
          <button type="button" className="btn btn-sm btn-outline-light" onClick={handleBack} aria-label="Back to profile">
            Back to profile
          </button>
        </div>
      </div>
      {showInfo && (
        <div id="note-details" className="fullscreen-pdf-details">
          <h1 className="fullscreen-pdf-details-title">{note.title}</h1>
          <p className="fullscreen-pdf-details-meta">
            {note.userId?._id && <>By <Link to={`/profile/${note.userId._id}`}>{note.userId.name}</Link></>}
            {note.userId?._id && note.createdAt && ' · '}
            {note.createdAt && new Date(note.createdAt).toLocaleDateString()}
          </p>
          {note.description && <p className="fullscreen-pdf-details-text">{note.description}</p>}
        </div>
      )}
      <div className="fullscreen-pdf-content">
        <SecureNoteViewerLazy
          publicNoteId={id}
          fullScreen={true}
          mimeType={note.mimeType}
          fileName={note.fileName || note.originalName}
          zoom={zoom}
          invertColors={invertColors}
        />
      </div>
    </div>
  );
}
