import React, { useMemo } from 'react';
import { ArrowLeft, Compass, Hash, LayoutGrid, Users } from 'lucide-react';
import WorkspaceSidebar from '../WorkspaceSidebar';

export default function CommunitySidebar({
  mode = 'browse',
  spaces = [],
  joinedSpaces = [],
  collection = 'all',
  onSelectCollection,
  selectedCategory = 'All',
  onSelectCategory,
  space,
  topic,
  onSelectTopic,
  onBack,
}) {
  const categories = useMemo(() => {
    const counts = new Map();
    spaces.forEach((spaceItem) => {
      const category = spaceItem.category || 'General';
      counts.set(category, (counts.get(category) || 0) + 1);
    });
    return [...counts.entries()].sort(([left], [right]) => left.localeCompare(right));
  }, [spaces]);

  return (
    <WorkspaceSidebar className="community-sidebar" ariaLabel="My Files and Community navigation">
      {mode === 'browse' ? (
        <>
          <h2 className="workspace-sidebar-heading">Spaces</h2>
          <nav className="workspace-sidebar-nav workspace-sidebar-feature-nav community-sidebar-navigation" aria-label="Space views">
            <button type="button" className={`workspace-sidebar-link ${collection === 'all' ? 'selected' : ''}`} onClick={() => onSelectCollection?.('all')} aria-current={collection === 'all' ? 'page' : undefined}>
              <LayoutGrid size={18} aria-hidden="true" /><span>All Spaces</span><span className="community-sidebar-count">{spaces.length}</span>
            </button>
            <button type="button" className={`workspace-sidebar-link ${collection === 'joined' ? 'selected' : ''}`} onClick={() => onSelectCollection?.('joined')} aria-current={collection === 'joined' ? 'page' : undefined}>
              <Users size={18} aria-hidden="true" /><span>Joined Spaces</span><span className="community-sidebar-count">{joinedSpaces.length}</span>
            </button>
            <button type="button" className={`workspace-sidebar-link ${collection === 'discover' ? 'selected' : ''}`} onClick={() => onSelectCollection?.('discover')} aria-current={collection === 'discover' ? 'page' : undefined}>
              <Compass size={18} aria-hidden="true" /><span>Discover</span><span className="community-sidebar-count">{Math.max(0, spaces.length - joinedSpaces.length)}</span>
            </button>
          </nav>

          <div className="workspace-sidebar-divider" aria-hidden="true" />
          <h2 className="workspace-sidebar-heading">Categories</h2>
          <nav className="workspace-sidebar-nav workspace-sidebar-feature-nav community-sidebar-navigation community-sidebar-categories" aria-label="Community categories">
            <button type="button" className={`workspace-sidebar-link ${selectedCategory === 'All' ? 'selected' : ''}`} onClick={() => onSelectCategory?.('All')} aria-current={selectedCategory === 'All' ? 'page' : undefined}>
              <Hash size={17} aria-hidden="true" /><span>All categories</span>
            </button>
            {categories.map(([category, count]) => (
              <button type="button" key={category} className={`workspace-sidebar-link ${selectedCategory === category ? 'selected' : ''}`} onClick={() => onSelectCategory?.(category)} aria-current={selectedCategory === category ? 'page' : undefined}>
                <Hash size={17} aria-hidden="true" /><span>{category}</span><span className="community-sidebar-count">{count}</span>
              </button>
            ))}
          </nav>
          <select className="form-select community-sidebar-select" aria-label="Community category" value={selectedCategory} onChange={(event) => onSelectCategory?.(event.target.value)}>
            <option value="All">All categories</option>
            {categories.map(([category, count]) => (
              <option key={category} value={category}>{category} ({count})</option>
            ))}
          </select>
        </>
      ) : (
        <>
          <button type="button" className="workspace-sidebar-link community-sidebar-back" onClick={onBack}>
            <ArrowLeft size={18} aria-hidden="true" /><span>All Spaces</span>
          </button>
          <div className="workspace-sidebar-divider" aria-hidden="true" />
          <h2 className="workspace-sidebar-heading">{space?.name || 'Topics'}</h2>
          <nav className="workspace-sidebar-nav workspace-sidebar-feature-nav community-sidebar-navigation community-sidebar-topics" aria-label={`${space?.name || 'Community'} topics`}>
            {(space?.topics || []).map((item) => (
              <button type="button" key={item.id} className={`workspace-sidebar-link ${item.title === topic ? 'selected' : ''}`} onClick={() => onSelectTopic?.(item.title)} aria-current={item.title === topic ? 'page' : undefined}>
                <span className="community-sidebar-topic-name">{item.title}</span><span className="community-sidebar-count">{item.count || 0}</span>
              </button>
            ))}
          </nav>
          <select className="form-select community-sidebar-select" aria-label={`${space?.name || 'Community'} topic`} value={topic || ''} onChange={(event) => onSelectTopic?.(event.target.value)}>
            {(space?.topics || []).map((item) => (
              <option key={item.id} value={item.title}>{item.title} ({item.count || 0})</option>
            ))}
          </select>
        </>
      )}
    </WorkspaceSidebar>
  );
}
