import React, { useCallback, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, Loader2, Star, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { communityPageNumbers } from '../../utils/communityFeed';
import { openIntentProps, shouldPrefetch } from '../../utils/notePrefetch';
import TableSkeleton from '../TableSkeleton';

interface GateNoteListProps {
  notes: any[];
  bookmarks: string[];
  toggleBookmark: (id: string) => void;
  handleSelectNote: (note: any) => void;
  currentUser?: any;
  onRefresh: () => void;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  loading: boolean;
  error: string;
  showSpace?: boolean;
  emptyTitle?: string;
  emptyText?: string;
  selectable?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
}

function formatDate(value: string | Date | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function GateNoteList({
  notes,
  bookmarks,
  toggleBookmark,
  handleSelectNote,
  currentUser,
  onRefresh,
  page,
  totalPages,
  onPageChange,
  loading,
  error,
  showSpace = false,
  emptyTitle = 'No approved notes in this topic yet',
  emptyText = 'Check another topic or contribute a note to get the conversation started.',
  selectable = false,
  selectedIds,
  onToggleSelect,
}: GateNoteListProps) {
  const [removingIds, setRemovingIds] = useState<string[]>([]);
  const bookmarkSet = useMemo(() => new Set(bookmarks), [bookmarks]);
  const pageNumbers = useMemo(() => communityPageNumbers(page, totalPages), [page, totalPages]);

  const handleRemove = useCallback(async (note: any) => {
    if (!window.confirm('Remove this file from the community? It will remain in your personal files.')) return;
    const noteId = String(note._id || note.id);
    setRemovingIds((ids) => [...ids, noteId]);
    try {
      await api(`/notes/${noteId}/uncontribute`, { method: 'PUT' });
      await onRefresh();
    } catch (error) {
      console.error('Could not remove Community note:', error);
      window.alert('Failed to remove note.');
    } finally {
      setRemovingIds((ids) => ids.filter((id) => id !== noteId));
    }
  }, [onRefresh]);

  return (
    <div className="community-note-list">
      {error && (
        <div className="alert alert-danger d-flex align-items-center justify-content-between gap-3" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-sm btn-outline-danger flex-shrink-0" onClick={onRefresh}>Retry</button>
        </div>
      )}
      {/* Placeholder on every load, so a previous topic's notes never show under the new heading. */}
      {loading && (
        <TableSkeleton headers={['Name', 'Contributor', 'Date added', '']} label="Loading notes…" className="community-table community-note-table" />
      )}
      {!loading && !error && notes.length === 0 && (
        <div className="drive-empty-state community-empty-state">
          <p>{emptyTitle}</p>
          <span>{emptyText}</span>
        </div>
      )}
      {!loading && notes.length > 0 && (
        <div className="drive-file-table-wrap community-table-wrap">
          <table className="drive-file-table community-table community-note-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Contributor</th>
                <th scope="col">Date added</th>
                <th scope="col"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {notes.map((note) => {
                const noteId = String(note._id || note.id);
                const author = typeof note.userId === 'object' ? note.userId : null;
                const authorId = author?._id || note.userId;
                const isOwner = Boolean(currentUser && authorId && String(authorId) === String(currentUser._id));
                const title = note.title || note.originalName || 'Untitled note';
                const isBookmarked = bookmarkSet.has(noteId);
                const openIntent = shouldPrefetch(note) ? openIntentProps(`/public/notes/${noteId}/file`) : {};
                return (
                  <tr key={noteId} className="drive-file-row community-note-row">
                    <td>
                      <div className="drive-file-select-cell">
                        {selectable && (
                          <input
                            type="checkbox"
                            className="form-check-input drive-file-checkbox"
                            checked={Boolean(selectedIds?.has(noteId))}
                            onChange={() => onToggleSelect?.(noteId)}
                            aria-label={`Select ${title}`}
                          />
                        )}
                        <button type="button" className="drive-file-name-button community-note-name" title={title} onClick={() => handleSelectNote(note)} {...openIntent}>
                          <FileText size={20} strokeWidth={1.8} aria-hidden="true" />
                          <span className="drive-file-name-copy">
                            <span className="drive-file-name">{title}</span>
                            <small>{note.description || 'No description provided.'}</small>
                            {showSpace && note.communitySpaceId?.name && (
                              <small className="drive-file-location">{[note.communitySpaceId.name, note.communityTopic].filter(Boolean).join(' › ')}</small>
                            )}
                          </span>
                        </button>
                      </div>
                    </td>
                    <td>
                      {authorId ? (
                        <Link to={`/profile/${authorId}`} className="community-note-author">
                          {author?.picture && <img src={author.picture} alt="" className="community-note-avatar" />}
                          <span>{author?.name || 'User'}</span>
                        </Link>
                      ) : <span className="community-note-author">Community member</span>}
                    </td>
                    <td><time dateTime={note.createdAt || undefined}>{formatDate(note.createdAt)}</time></td>
                    <td>
                      <div className="drive-file-actions">
                        <button type="button" className={`drive-file-action ${isBookmarked ? 'bookmarked' : ''}`} onClick={() => toggleBookmark(noteId)} aria-label={`${isBookmarked ? 'Remove bookmark from' : 'Bookmark'} ${title}`} aria-pressed={isBookmarked} title={isBookmarked ? 'Remove bookmark' : 'Bookmark'}>
                          <Star size={17} fill={isBookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
                        </button>
                        {isOwner && (
                          <button type="button" className="drive-file-action danger" onClick={() => handleRemove(note)} disabled={removingIds.includes(noteId)} aria-label={`Remove ${title} from Community`} title="Remove from Community">
                            {removingIds.includes(noteId) ? <Loader2 size={16} className="spinner-border spinner-border-sm" aria-hidden="true" /> : <Trash2 size={17} aria-hidden="true" />}
                          </button>
                        )}
                        <button type="button" className="community-note-open" onClick={() => handleSelectNote(note)} {...openIntent}>Open</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {totalPages > 1 && (
        <nav className="drive-pagination community-pagination" aria-label="Community note pages">
          <span className="community-pagination-summary">Page {page} of {totalPages}</span>
          <div className="d-flex align-items-center justify-content-center gap-2 flex-wrap">
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => onPageChange(page - 1)} disabled={page <= 1 || loading}>
              <ChevronLeft size={16} aria-hidden="true" /> Previous
            </button>
            {pageNumbers.map((pageNumber, index) => (
              <React.Fragment key={pageNumber}>
                {index > 0 && pageNumber - pageNumbers[index - 1] > 1 && <span aria-hidden="true" className="px-1">…</span>}
                <button type="button" className={`btn btn-sm ${pageNumber === page ? 'btn-primary' : 'btn-outline-secondary'}`} aria-current={pageNumber === page ? 'page' : undefined} aria-label={`Page ${pageNumber}`} onClick={() => onPageChange(pageNumber)} disabled={loading}>
                  {pageNumber}
                </button>
              </React.Fragment>
            ))}
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => onPageChange(page + 1)} disabled={page >= totalPages || loading}>
              Next <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}
