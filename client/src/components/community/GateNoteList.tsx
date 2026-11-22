import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, Loader2, Star, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { communityPageNumbers, optimisticCommunityVote } from '../../utils/communityFeed';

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
}: GateNoteListProps) {
  const [voteOverrides, setVoteOverrides] = useState<Record<string, { score: number; userVote: number }>>({});
  const [votingIds, setVotingIds] = useState<string[]>([]);
  const [removingIds, setRemovingIds] = useState<string[]>([]);
  const voteOverridesRef = useRef(voteOverrides);
  const bookmarkSet = useMemo(() => new Set(bookmarks), [bookmarks]);
  const pageNumbers = useMemo(() => communityPageNumbers(page, totalPages), [page, totalPages]);

  useEffect(() => {
    voteOverridesRef.current = voteOverrides;
  }, [voteOverrides]);

  useEffect(() => {
    const visibleIds = new Set(notes.map((note) => String(note._id || note.id)));
    const next = Object.fromEntries(Object.entries(voteOverridesRef.current).filter(([id]) => visibleIds.has(id)));
    voteOverridesRef.current = next;
    setVoteOverrides(next);
  }, [notes]);

  const updateVoteOverride = useCallback((noteId: string, value: { score: number; userVote: number }) => {
    const next = { ...voteOverridesRef.current, [noteId]: value };
    voteOverridesRef.current = next;
    setVoteOverrides(next);
  }, []);

  const handleVote = useCallback(async (note: any, nextUserVote: number) => {
    if (!currentUser) return;
    const noteId = String(note._id || note.id);
    const previous = voteOverridesRef.current[noteId] || { score: note.score || 0, userVote: note.userVote || 0 };
    updateVoteOverride(noteId, optimisticCommunityVote(previous.score, previous.userVote, nextUserVote));
    setVotingIds((ids) => [...ids, noteId]);
    try {
      const result = await api('/community-spaces/vote', {
        method: 'POST',
        body: JSON.stringify({ noteId, value: nextUserVote }),
      });
      updateVoteOverride(noteId, result);
    } catch (error) {
      console.error('Vote failed:', error);
      updateVoteOverride(noteId, previous);
    } finally {
      setVotingIds((ids) => ids.filter((id) => id !== noteId));
    }
  }, [currentUser, updateVoteOverride]);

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
      {loading && notes.length === 0 && (
        <div className="community-state-message" role="status">
          <Loader2 size={18} className="spinner-border spinner-border-sm" aria-hidden="true" /> Loading notes…
        </div>
      )}
      {!loading && !error && notes.length === 0 && (
        <div className="drive-empty-state community-empty-state">
          <p>No approved notes in this topic yet</p>
          <span>Check another topic or contribute a note to get the conversation started.</span>
        </div>
      )}
      {notes.length > 0 && (
        <div className="drive-file-table-wrap community-table-wrap">
          <table className="drive-file-table community-table community-note-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Contributor</th>
                <th scope="col">Date added</th>
                <th scope="col">Votes</th>
                <th scope="col"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {notes.map((note) => {
                const noteId = String(note._id || note.id);
                const vote = voteOverrides[noteId] || { score: note.score || 0, userVote: note.userVote || 0 };
                const author = typeof note.userId === 'object' ? note.userId : null;
                const authorId = author?._id || note.userId;
                const isOwner = Boolean(currentUser && authorId && String(authorId) === String(currentUser._id));
                const title = note.title || note.originalName || 'Untitled note';
                const isBookmarked = bookmarkSet.has(noteId);
                return (
                  <tr key={noteId} className="drive-file-row community-note-row">
                    <td>
                      <button type="button" className="drive-file-name-button community-note-name" onClick={() => handleSelectNote(note)}>
                        <FileText size={20} strokeWidth={1.8} aria-hidden="true" />
                        <span className="drive-file-name-copy">
                          <span className="drive-file-name">{title}</span>
                          <small>{note.description || 'No description provided.'}</small>
                        </span>
                      </button>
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
                      <div className="community-vote-controls" aria-label={`Vote score ${vote.score}`}>
                        <button type="button" className={`community-vote-button ${vote.userVote === 1 ? 'active-upvote' : ''}`} onClick={() => handleVote(note, vote.userVote === 1 ? 0 : 1)} disabled={!currentUser || votingIds.includes(noteId)} title={currentUser ? 'Upvote' : 'Sign in to vote'} aria-label={`Upvote ${title}`}>
                          <ThumbsUp size={15} aria-hidden="true" />
                        </button>
                        <span className="community-vote-score">{vote.score}</span>
                        <button type="button" className={`community-vote-button ${vote.userVote === -1 ? 'active-downvote' : ''}`} onClick={() => handleVote(note, vote.userVote === -1 ? 0 : -1)} disabled={!currentUser || votingIds.includes(noteId)} title={currentUser ? 'Downvote' : 'Sign in to vote'} aria-label={`Downvote ${title}`}>
                          <ThumbsDown size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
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
                        <button type="button" className="community-note-open" onClick={() => handleSelectNote(note)}>Open</button>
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
