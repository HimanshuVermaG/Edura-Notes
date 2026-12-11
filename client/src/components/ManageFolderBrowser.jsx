import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Folder } from 'lucide-react';
import { api } from '../api/client';
import FolderTreeSelect from './FolderTreeSelect';
import {
  getFolderIdAndDescendantIds,
  getFolderPath,
  normalizeFolderId,
  buildFolderTree,
} from '../utils/folderTree';

function FolderIcon() {
  return <span className="manage-folder-icon" aria-hidden><Folder size={18} strokeWidth={1.9} /></span>;
}

export default function ManageFolderBrowser({
  folders = [],
  currentFolderId = null,
  allNotesView = false,
  searchQuery = '',
  onNavigate,
  onRefresh,
  onNotify,
}) {
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [movingFolder, setMovingFolder] = useState(null);
  const [moveDestinationId, setMoveDestinationId] = useState('');

  const path = useMemo(() => getFolderPath(folders, currentFolderId), [folders, currentFolderId]);
  const normalizedCurrentId = normalizeFolderId(currentFolderId);
  const rootFolder = folders.find((folder) => folder.systemType === 'root');
  const uncategorizedFolder = folders.find((folder) => folder.systemType === 'uncategorized');
  const rootFolderId = normalizeFolderId(rootFolder?._id);
  const uncategorizedFolderId = normalizeFolderId(uncategorizedFolder?._id);
  const folderItems = useMemo(() => {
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
    if (allNotesView || !normalizedCurrentId) {
      return folders.filter((folder) => !normalizeFolderId(folder.parentId)).sort((a, b) => {
        const order = { root: 0, uncategorized: 1 };
        return (order[a.systemType] ?? 2) - (order[b.systemType] ?? 2);
      });
    }
    return folders.filter((folder) => normalizeFolderId(folder.parentId) === normalizedCurrentId);
  }, [folders, normalizedCurrentId, allNotesView, searchQuery]);

  const currentParentId = normalizedCurrentId && normalizedCurrentId !== uncategorizedFolderId && !allNotesView
    ? normalizedCurrentId
    : rootFolderId;

  const createFolder = async (event) => {
    event.preventDefault();
    const name = newName.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      await api('/folders', {
        method: 'POST',
        body: JSON.stringify({ name, parentId: currentParentId }),
      });
      setNewName('');
      setCreating(false);
      onNotify?.('Folder created', 'success');
      await onRefresh?.();
      if (currentParentId === rootFolderId && normalizedCurrentId !== rootFolderId) {
        onNavigate(rootFolderId, { clearSearch: true });
      }
    } catch (error) {
      onNotify?.(error.message || 'Could not create folder', 'error');
    } finally {
      setBusy(false);
    }
  };

  const renameFolder = async (folder) => {
    const name = window.prompt('Rename folder', folder.name);
    if (name == null || !name.trim() || name.trim() === folder.name) return;
    try {
      await api(`/folders/${folder._id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: name.trim() }),
      });
      onNotify?.('Folder renamed', 'success');
      await onRefresh?.();
    } catch (error) {
      onNotify?.(error.message || 'Could not rename folder', 'error');
    }
  };

  const deleteFolder = async (folder) => {
    const confirmed = window.confirm(
      `Delete “${folder.name}”? Its direct notes will move to Uncategorized, and its direct child folders will move to this folder’s parent. Their contents will stay attached.`,
    );
    if (!confirmed) return;
    try {
      await api(`/folders/${folder._id}`, { method: 'DELETE' });
      onNotify?.('Folder deleted', 'success');
      if (normalizedCurrentId === String(folder._id)) {
        onNavigate(normalizeFolderId(folder.parentId), { clearSearch: false });
      }
      await onRefresh?.();
    } catch (error) {
      onNotify?.(error.message || 'Could not delete folder', 'error');
    }
  };

  const openMove = (folder) => {
    setMovingFolder(folder);
    setMoveDestinationId(normalizeFolderId(folder.parentId) || rootFolderId || '');
  };

  const moveFolder = async (event) => {
    event.preventDefault();
    if (!movingFolder || busy) return;
    setBusy(true);
    try {
      await api(`/folders/${movingFolder._id}`, {
        method: 'PUT',
        body: JSON.stringify({ parentId: moveDestinationId || rootFolderId }),
      });
      setMovingFolder(null);
      onNotify?.('Folder moved', 'success');
      await onRefresh?.();
    } catch (error) {
      onNotify?.(error.message || 'Could not move folder', 'error');
    } finally {
      setBusy(false);
    }
  };

  const folderTree = useMemo(() => buildFolderTree(folders), [folders]);
  const moveExcludedIds = movingFolder
    ? getFolderIdAndDescendantIds(folderTree, movingFolder._id)
    : [];
  const navigateTo = (id) => onNavigate(id, { clearSearch: Boolean(searchQuery.trim()) });

  return (
    <section className="manage-folder-browser edura-card p-3 p-md-4 mb-4" aria-label="Folder browser">
      <div className="manage-folder-browser-top">
        <nav aria-label="Folder breadcrumbs" className="manage-folder-breadcrumbs">
          <button type="button" className="manage-folder-crumb" onClick={() => onNavigate(null, { viewAll: false, clearSearch: Boolean(searchQuery.trim()) })}>
            My Files
          </button>
          {path.map((folder, index) => (
            <span className="manage-folder-crumb-part" key={folder._id}>
              <span aria-hidden className="manage-folder-crumb-separator">/</span>
              {index === path.length - 1 && !allNotesView && !searchQuery.trim() ? (
                <span className="manage-folder-crumb-current" aria-current="page">{folder.name}</span>
              ) : (
                <button type="button" className="manage-folder-crumb" onClick={() => navigateTo(folder._id)}>{folder.name}</button>
              )}
            </span>
          ))}
          {allNotesView && <span className="manage-folder-crumb-part"><span aria-hidden className="manage-folder-crumb-separator">/</span><span className="manage-folder-crumb-current">All Notes</span></span>}
          {searchQuery.trim() && <span className="manage-folder-crumb-part"><span aria-hidden className="manage-folder-crumb-separator">/</span><span className="manage-folder-crumb-current">Search results</span></span>}
        </nav>
        <div className="manage-folder-browser-actions">
          <button
            type="button"
            className={`btn btn-sm ${allNotesView ? 'btn-edura' : 'btn-outline-secondary'}`}
            onClick={() => onNavigate(null, { viewAll: true })}
          >
            All Notes
          </button>
          <button type="button" className="btn btn-sm btn-edura" onClick={() => setCreating((value) => !value)}>
            {creating ? 'Cancel' : '+ New folder'}
          </button>
        </div>
      </div>

      {creating && (
        <form className="manage-folder-create-form" onSubmit={createFolder}>
          <label className="visually-hidden" htmlFor="manage-new-folder-name">New folder name</label>
          <input
            id="manage-new-folder-name"
            className="form-control form-control-sm"
            autoFocus
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="Folder name"
            maxLength={100}
          />
          <button type="submit" className="btn btn-sm btn-primary" disabled={busy || !newName.trim()}>
            {busy ? 'Creating…' : 'Create folder'}
          </button>
        </form>
      )}

      {folderItems.length > 0 ? (
        <div className="manage-folder-grid">
          {folderItems.map((folder) => {
            const fullPath = getFolderPath(folders, folder._id).map((part) => part.name).join(' / ');
            return (
              <article className="manage-folder-card" key={folder._id}>
                <button type="button" className="manage-folder-open" onClick={() => navigateTo(folder._id)} title={fullPath}>
                  <FolderIcon />
                  <span className="manage-folder-card-name">{folder.name}</span>
                  {searchQuery.trim() && <small className="manage-folder-card-path">{fullPath}</small>}
                </button>
                <div className="manage-folder-card-actions">
                  {!folder.systemType && (
                    <>
                      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => renameFolder(folder)} aria-label={`Rename ${fullPath}`} title="Rename">Rename</button>
                      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => openMove(folder)} aria-label={`Move ${fullPath}`} title="Move">Move</button>
                      <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => deleteFolder(folder)} aria-label={`Delete ${fullPath}`} title="Delete">Delete</button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="manage-folder-empty small text-muted mb-0">
          {searchQuery.trim() ? 'No folders match this search.' : allNotesView ? 'No folders yet.' : 'No subfolders here.'}
        </p>
      )}

      {movingFolder && createPortal(
        <div className="manage-folder-modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !busy) setMovingFolder(null);
        }}>
          <form className="manage-folder-move-modal edura-card p-4" role="dialog" aria-modal="true" aria-labelledby="move-folder-title" onSubmit={moveFolder}>
            <h2 id="move-folder-title" className="h5">Move “{movingFolder.name}”</h2>
            <p className="small text-muted">The folder’s notes and child folders stay inside it.</p>
            <label id="move-folder-destination-label" className="form-label small">New parent folder</label>
            <FolderTreeSelect
              id="manage-move-folder-destination"
              labelId="move-folder-destination-label"
              folders={folders}
              value={moveDestinationId}
              onChange={setMoveDestinationId}
              excludeFolderIds={moveExcludedIds}
              uncategorizedFolderId={uncategorizedFolderId}
              emptyValue={rootFolderId}
              emptyLabel="Root directory"
              hideRootFolder
              inline
            />
            <div className="d-flex justify-content-end gap-2 mt-4">
              <button type="button" className="btn btn-sm btn-outline-secondary" disabled={busy} onClick={() => setMovingFolder(null)}>Cancel</button>
              <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>{busy ? 'Moving…' : 'Move folder'}</button>
            </div>
          </form>
        </div>,
        document.body,
      )}
    </section>
  );
}
