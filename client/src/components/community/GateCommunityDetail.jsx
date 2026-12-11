import { useEffect, useState } from 'react';
import { Check, FileText, PlusCircle, Search, Users } from 'lucide-react';
import CommunityIcon, { spaceColor } from './CommunityIcon';
import GateNoteList from './GateNoteList';
import CommunityNoteSearch from './CommunityNoteSearch';
import CommunityMoveModal from './CommunityMoveModal';
import SortBySelect from '../SortBySelect';
import { COMMUNITY_SEARCH_MIN_LENGTH, COMMUNITY_SORT_OPTIONS } from '../../utils/communityFeed';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';

export default function GateCommunityDetail({
  space,
  spaces = [],
  onBack,
  isJoined,
  toggleJoinSpace,
  onContribute,
  bookmarks,
  toggleBookmark,
  handleSelectNote,
  currentUser,
  topic,
  notes,
  page,
  totalPages,
  totalNotes,
  loading,
  error,
  onPageChange,
  onRefresh,
  sort = 'newest',
  onSortChange,
}) {
  const [noteQuery, setNoteQuery] = useState('');
  const searching = noteQuery.trim().length >= COMMUNITY_SEARCH_MIN_LENGTH;
  const activeTopic = space.topics?.find((item) => item.title === topic);
  const { addToast } = useToast();

  // Admins can select notes on this page to move them or take them out of Community.
  const isAdmin = currentUser?.role === 'admin';
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [moveOpen, setMoveOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const selectMode = isAdmin && selecting && !searching;
  const selectedList = [...selectedIds];
  const pageIds = notes.map((note) => String(note._id || note.id));
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const notesLabel = (count) => `${count} ${count === 1 ? 'note' : 'notes'}`;

  // A bulk action must only touch notes still on screen, so selection resets with the list.
  useEffect(() => {
    setSelectedIds(new Set());
  }, [notes]);

  const toggleSelect = (id) => setSelectedIds((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const handleMove = async (communitySpaceId, communityTopic) => {
    try {
      const result = await api('/admin/community-notes/move', {
        method: 'PUT',
        body: JSON.stringify({ noteIds: selectedList, communitySpaceId, communityTopic }),
      });
      const spaceName = spaces.find((item) => item.id === communitySpaceId)?.name || 'the space';
      addToast(`Moved ${notesLabel(result.count)} to ${spaceName} › ${communityTopic}`, 'success');
      await onRefresh();
      return true;
    } catch (error) {
      addToast(error.message || 'Could not move notes', 'error');
      return false;
    }
  };

  const handleRemove = async () => {
    const one = selectedList.length === 1;
    const kept = one
      ? "It stays in its owner's files, and the owner can contribute it again."
      : "They stay in their owners' files, and owners can contribute them again.";
    if (!window.confirm(`Remove ${notesLabel(selectedList.length)} from Community? ${kept}`)) return;
    setRemoving(true);
    try {
      const result = await api('/admin/community-notes/remove', { method: 'PUT', body: JSON.stringify({ noteIds: selectedList }) });
      addToast(`Removed ${notesLabel(result.count)} from Community`, 'success');
      await onRefresh();
    } catch (error) {
      addToast(error.message || 'Could not remove notes', 'error');
    } finally {
      setRemoving(false);
    }
  };

  // Picking a topic or another space leaves search mode.
  useEffect(() => {
    setNoteQuery('');
  }, [space.id, topic]);
  const noteCount = space.topics?.reduce((sum, item) => sum + (item.count || 0), 0) || 0;

  const handleContributeClick = () => {
    if (!isJoined) toggleJoinSpace(space.id);
    onContribute();
  };

  return (
    <div className="community-page-content">
      <header className="drive-files-header community-page-header">
        <nav className="drive-breadcrumbs" aria-label="Community hierarchy">
          <button type="button" className="drive-breadcrumb-link" onClick={onBack}>Community</button>
          <span className="drive-breadcrumb-part"><span aria-hidden="true">›</span><span className="drive-breadcrumb-current">{space.name}</span></span>
          <span className="drive-breadcrumb-part"><span aria-hidden="true">›</span><span className="drive-breadcrumb-current" aria-current="page">{activeTopic?.title || topic}</span></span>
        </nav>

        <div className="community-space-heading">
          <div className="community-space-heading-main">
            <span className="community-space-heading-icon" style={{ background: spaceColor(space.color) }}>
              <CommunityIcon name={space.icon} size={27} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="community-eyebrow">{space.category || 'General'} Space</p>
              <h1 className="drive-files-title">{space.name}</h1>
              <p className="community-space-description">{space.description || 'No description available for this community.'}</p>
            </div>
          </div>
          <div className="community-space-heading-actions">
            <div className="community-space-summary" aria-label={`${space.membersCount || 0} members and ${noteCount} notes`}>
              <span><Users size={15} aria-hidden="true" />{space.membersCount || 0} members</span>
              <span><FileText size={15} aria-hidden="true" />{noteCount} notes</span>
            </div>
            <button type="button" onClick={() => toggleJoinSpace(space.id)} className={`btn fw-semibold ${isJoined ? 'btn-outline-secondary' : 'btn-primary'}`}>
              {isJoined ? <span className="d-inline-flex align-items-center gap-2"><Check size={16} aria-hidden="true" />Joined</span> : 'Join Space'}
            </button>
            <button type="button" onClick={handleContributeClick} className="btn btn-primary d-inline-flex align-items-center gap-2">
              <PlusCircle size={16} aria-hidden="true" />Contribute
            </button>
          </div>
        </div>

        {space.tags?.length > 0 && (
          <div className="community-space-tags" aria-label="Space tags">
            {space.tags.map((tag) => <span key={tag} className="community-category-label">#{tag}</span>)}
          </div>
        )}

        <div className="drive-files-toolbar mt-3">
          <div className="drive-search input-group">
            <label className="visually-hidden" htmlFor="community-note-search">Search notes in {space.name}</label>
            <span className="input-group-text bg-edura-card border-end-0"><Search size={17} aria-hidden="true" /></span>
            <input
              id="community-note-search"
              className="form-control border-start-0"
              type="search"
              placeholder={`Search notes in ${space.name}`}
              value={noteQuery}
              onChange={(event) => setNoteQuery(event.target.value)}
            />
            {noteQuery && <button type="button" className="btn btn-outline-secondary" onClick={() => setNoteQuery('')}>Clear</button>}
          </div>
          {isAdmin && !searching && notes.length > 0 && (
            <button
              type="button"
              className={`btn btn-sm ${selectMode ? 'btn-edura' : 'btn-outline-secondary'}`}
              aria-pressed={selectMode}
              onClick={() => { setSelecting((value) => !value); setSelectedIds(new Set()); }}
            >
              {selectMode ? 'Done' : 'Select'}
            </button>
          )}
        </div>
      </header>

      {searching ? (
        <CommunityNoteSearch
          query={noteQuery}
          spaceId={space.id}
          bookmarks={bookmarks}
          toggleBookmark={toggleBookmark}
          handleSelectNote={handleSelectNote}
          currentUser={currentUser}
        />
      ) : (

        <section aria-labelledby="community-topic-heading">
          <div className="community-section-heading community-spaces-heading">
            <div>
              <h2 id="community-topic-heading">{activeTopic?.title || topic}</h2>
              <p>{totalNotes} {totalNotes === 1 ? 'note' : 'notes'}</p>
            </div>
            <SortBySelect sortBy={sort} onSortByChange={onSortChange} options={COMMUNITY_SORT_OPTIONS} />
          </div>
          <GateNoteList
            notes={notes}
            bookmarks={bookmarks}
            toggleBookmark={toggleBookmark}
            handleSelectNote={handleSelectNote}
            currentUser={currentUser}
            onRefresh={onRefresh}
            page={page}
            totalPages={totalPages}
            onPageChange={onPageChange}
            loading={loading}
            error={error}
            selectable={selectMode}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
          />
          {selectMode && notes.length > 0 && (
            <div className="bulk-bar" role="region" aria-label="Actions for selected notes">
              <label className="bulk-bar-all">
                <input
                  type="checkbox"
                  className="form-check-input"
                  checked={allOnPageSelected}
                  onChange={() => setSelectedIds(allOnPageSelected ? new Set() : new Set(pageIds))}
                />
                <span>{selectedIds.size ? `${selectedIds.size} selected` : 'Select all on this page'}</span>
              </label>
              <div className="bulk-bar-actions">
                <button type="button" className="btn btn-sm btn-outline-primary" disabled={!selectedIds.size || removing} onClick={() => setMoveOpen(true)}>Move</button>
                <button type="button" className="btn btn-sm btn-outline-danger" disabled={!selectedIds.size || removing} onClick={handleRemove}>
                  {removing ? 'Removing…' : 'Remove from Community'}
                </button>
              </div>
            </div>
          )}
        </section>
      )}
      {isAdmin && (
        <CommunityMoveModal
          open={moveOpen}
          count={selectedIds.size}
          spaces={spaces}
          currentSpaceId={space.id}
          currentTopic={activeTopic?.title || topic}
          onClose={() => setMoveOpen(false)}
          onMove={handleMove}
        />
      )}
    </div>
  );
}
