import { useMemo } from 'react';
import { getFolderPath, normalizeFolderId } from '../utils/folderTree';

function compareRootFolders(a, b) {
  const order = { root: 0, uncategorized: 1 };
  return (order[a.systemType] ?? 2) - (order[b.systemType] ?? 2)
    || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

export default function FolderNavigatorSidebar({
  folders = [],
  currentFolderId = null,
  allNotesView = false,
  searchQuery = '',
  onNavigate,
}) {
  const path = useMemo(() => getFolderPath(folders, currentFolderId), [folders, currentFolderId]);
  const currentId = normalizeFolderId(currentFolderId);
  const visibleFolders = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    if (query) {
      return folders
        .filter((folder) => folder.name?.toLocaleLowerCase().includes(query))
        .sort((a, b) => getFolderPath(folders, a._id).map((part) => part.name).join(' / ').localeCompare(
          getFolderPath(folders, b._id).map((part) => part.name).join(' / '),
          undefined,
          { sensitivity: 'base' },
        ));
    }
    const list = folders.filter((folder) => normalizeFolderId(folder.parentId) === currentId);
    return currentId ? list.sort(compareRootFolders) : list.sort(compareRootFolders);
  }, [folders, currentId, searchQuery]);

  const navigateTo = (folderId) => onNavigate(folderId, { clearSearch: Boolean(searchQuery.trim()) });

  return (
    <aside className="categories-sidebar folder-navigator-sidebar" aria-label="My Files folders">
      <h2 className="folder-navigator-title">My Files</h2>
      <nav aria-label="Folder breadcrumbs" className="folder-navigator-breadcrumbs">
        <button type="button" className="folder-navigator-crumb" onClick={() => onNavigate(null, { clearSearch: Boolean(searchQuery.trim()) })}>
          My Files
        </button>
        {path.map((folder, index) => (
          <span className="folder-navigator-crumb-part" key={folder._id}>
            <span aria-hidden>/</span>
            {index === path.length - 1 && !allNotesView && !searchQuery.trim() ? (
              <span className="folder-navigator-current" aria-current="page">{folder.name}</span>
            ) : (
              <button type="button" className="folder-navigator-crumb" onClick={() => navigateTo(folder._id)}>{folder.name}</button>
            )}
          </span>
        ))}
        {allNotesView && <span className="folder-navigator-current">All Notes</span>}
        {searchQuery.trim() && <span className="folder-navigator-current">Search results</span>}
      </nav>

      <button
        type="button"
        className={`folder-navigator-all ${allNotesView ? 'selected' : ''}`}
        onClick={() => onNavigate(null, { viewAll: true })}
      >
        <span aria-hidden>▦</span> All Notes
      </button>

      <div className="folder-navigator-list" aria-label={searchQuery.trim() ? 'Matching folders' : 'Folders in this location'}>
        {visibleFolders.map((folder) => {
          const folderId = normalizeFolderId(folder._id);
          const folderPath = getFolderPath(folders, folderId).map((item) => item.name).join(' / ');
          return (
            <button
              type="button"
              className={`folder-navigator-item ${currentId === folderId ? 'current' : ''}`}
              key={folderId}
              onClick={() => navigateTo(folderId)}
              title={folderPath}
              aria-label={`Open ${folderPath}`}
            >
              <span className="folder-navigator-icon" aria-hidden>{folder.systemType === 'uncategorized' ? '▱' : '📁'}</span>
              <span className="folder-navigator-name">{folder.name}</span>
              {searchQuery.trim() && <small className="folder-navigator-path">{folderPath}</small>}
            </button>
          );
        })}
        {visibleFolders.length === 0 && (
          <p className="small text-muted px-2 py-2 mb-0">
            {searchQuery.trim() ? 'No matching folders.' : 'No folders here.'}
          </p>
        )}
      </div>
    </aside>
  );
}
