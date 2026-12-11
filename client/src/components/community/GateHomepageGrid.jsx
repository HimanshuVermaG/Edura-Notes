import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronRight, FileText, Search, Users } from 'lucide-react';
import CommunityIcon from './CommunityIcon';

const COLOR_MAP = {
  'from-indigo-600 to-purple-600': '#1e40af',
  'from-amber-500 to-orange-600': '#b45309',
  'from-violet-500 to-indigo-600': '#4338ca',
  'from-emerald-500 to-teal-600': '#0f766e',
  'from-slate-700 to-slate-900': '#334155',
};

function contributorImage(contributor) {
  return contributor.picture
    || `https://ui-avatars.com/api/?name=${encodeURIComponent(contributor.name || 'User')}&background=0D8ABC&color=fff`;
}

export default function GateHomepageGrid({
  spaces = [],
  topContributors = [],
  searchQuery = '',
  setSearchQuery,
  onResetFilters,
  collection = 'all',
  selectedCategory = 'All',
  onSelectSpace,
  joinedSpaces = [],
  toggleJoinSpace,
  notesCountBySpace = {},
  noteResults = null,
}) {
  const filteredSpaces = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return spaces.filter((space) => {
      const isJoined = joinedSpaces.includes(space.id);
      const searchable = [space.name, space.description, ...(space.tags || [])]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase();
      return (!query || searchable.includes(query))
        && (selectedCategory === 'All' || (space.category || 'General') === selectedCategory)
        && (collection === 'all' || (collection === 'joined' ? isJoined : !isJoined));
    });
  }, [spaces, searchQuery, joinedSpaces, selectedCategory, collection]);

  const heading = collection === 'joined' ? 'Joined Spaces' : collection === 'discover' ? 'Discover Spaces' : 'All Spaces';

  return (
    <div className="community-page-content">
      <header className="drive-files-header community-page-header">
        <nav className="drive-breadcrumbs" aria-label="Community hierarchy">
          <span className="drive-breadcrumb-current" aria-current="page">Community</span>
        </nav>
        <h1 className="drive-files-title">Community</h1>
        <p className="community-page-description">Find a space, explore shared notes, and learn with other contributors.</p>
        <div className="drive-files-toolbar">
          <div className="drive-search input-group">
            <label className="visually-hidden" htmlFor="community-space-search">Search spaces and notes</label>
            <span className="input-group-text bg-edura-card border-end-0"><Search size={17} aria-hidden="true" /></span>
            <input
              id="community-space-search"
              className="form-control border-start-0"
              type="search"
              placeholder="Search spaces and notes"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            {searchQuery && <button type="button" className="btn btn-outline-secondary" onClick={() => setSearchQuery('')}>Clear</button>}
          </div>
        </div>
      </header>

      {noteResults}

      {topContributors.length > 0 && (
        <section className="community-contributors-section" aria-labelledby="community-contributors-heading">
          <div className="community-section-heading">
            <h2 id="community-contributors-heading">Top Contributors</h2>
            <span>{topContributors.length} active contributors</span>
          </div>
          <div className="community-contributors-strip">
            {topContributors.map((contributor) => (
              <Link key={contributor._id} to={`/profile/${contributor._id}`} className="community-contributor-link">
                <img
                  src={contributorImage(contributor)}
                  alt=""
                  className="community-contributor-avatar"
                  onError={(event) => { event.currentTarget.src = contributorImage({ name: contributor.name }); }}
                />
                <span className="community-contributor-copy">
                  <span className="community-contributor-name">{contributor.name || 'User'}</span>
                  <small>{contributor.contributions} {contributor.contributions === 1 ? 'note' : 'notes'}</small>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="community-spaces-heading">
        <div className="community-section-heading community-spaces-heading">
          <div>
            <h2 id="community-spaces-heading">{heading}</h2>
            <p>{filteredSpaces.length} {filteredSpaces.length === 1 ? 'space' : 'spaces'}</p>
          </div>
        </div>

        {filteredSpaces.length > 0 ? (
          <div className="drive-file-table-wrap community-table-wrap">
            <table className="drive-file-table community-table community-space-table">
              <thead>
                <tr>
                  <th scope="col">Space</th>
                  <th scope="col">Category</th>
                  <th scope="col">Members</th>
                  <th scope="col">Notes</th>
                  <th scope="col">Membership</th>
                </tr>
              </thead>
              <tbody>
                {filteredSpaces.map((space) => {
                  const isJoined = joinedSpaces.includes(space.id);
                  const noteCount = notesCountBySpace[space.id] || 0;
                  const iconColor = COLOR_MAP[space.color] || '#1e40af';
                  return (
                    <tr key={space.id} className="drive-file-row community-space-row">
                      <td>
                        <button type="button" className="drive-file-name-button community-space-name" onClick={() => onSelectSpace(space)}>
                          <span className="community-space-icon" style={{ color: iconColor }}><CommunityIcon name={space.icon} size={20} aria-hidden="true" /></span>
                          <span className="drive-file-name-copy">
                            <span className="drive-file-name">{space.name}</span>
                            <small>{space.description || 'No description available.'}</small>
                          </span>
                        </button>
                      </td>
                      <td><span className="community-category-label">{space.category || 'General'}</span></td>
                      <td><span className="community-table-metric"><Users size={15} aria-hidden="true" />{space.membersCount || 0}</span></td>
                      <td><span className="community-table-metric"><FileText size={15} aria-hidden="true" />{noteCount}</span></td>
                      <td>
                        <div className="community-membership-cell">
                          {isJoined && <span className="community-joined-label"><Check size={14} aria-hidden="true" /> Joined</span>}
                          <button
                            type="button"
                            className={`btn btn-sm ${isJoined ? 'btn-outline-secondary' : 'btn-outline-primary'}`}
                            onClick={() => toggleJoinSpace(space.id)}
                            aria-label={`${isJoined ? 'Leave' : 'Join'} ${space.name}`}
                          >
                            {isJoined ? 'Leave' : 'Join'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="drive-empty-state community-empty-state">
            <p>No spaces found</p>
            <span>Try another search, category, or space filter.</span>
            {(searchQuery || selectedCategory !== 'All' || collection !== 'all') && (
              <button type="button" className="btn btn-outline-secondary btn-sm mt-3" onClick={onResetFilters}>Reset filters</button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
