import React, { useEffect, useState } from 'react';
import { Check, FileText, PlusCircle, Search, Users } from 'lucide-react';
import CommunityIcon from './CommunityIcon';
import GateNoteList from './GateNoteList';
import CommunityNoteSearch from './CommunityNoteSearch';
import { COMMUNITY_SEARCH_MIN_LENGTH } from '../../utils/communityFeed';

const COLOR_MAP = {
  'from-indigo-600 to-purple-600': '#1e40af',
  'from-amber-500 to-orange-600': '#b45309',
  'from-violet-500 to-indigo-600': '#4338ca',
  'from-emerald-500 to-teal-600': '#0f766e',
  'from-slate-700 to-slate-900': '#334155',
};

export default function GateCommunityDetail({
  space,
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
}) {
  const [noteQuery, setNoteQuery] = useState('');
  const searching = noteQuery.trim().length >= COMMUNITY_SEARCH_MIN_LENGTH;
  const activeTopic = space.topics?.find((item) => item.title === topic);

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
            <span className="community-space-heading-icon" style={{ color: COLOR_MAP[space.color] || 'var(--edura-primary)' }}>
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
            <span className="community-sort-label">Newest first</span>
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
          />
        </section>
      )}
    </div>
  );
}
