import { useEffect, useMemo, useState } from 'react';
import AppModal from './AppModal';
import FolderTreeSelect from './FolderTreeSelect';
import { buildFolderTree, getFolderIdAndDescendantIds, normalizeFolderId } from '../utils/folderTree';

export function NewFolderModal({ open, onClose, onCreate }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setName('');
  }, [open]);

  const submit = async (event) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    const created = await onCreate(name.trim());
    setBusy(false);
    if (created) onClose();
  };

  return (
    <AppModal open={open} onClose={onClose} labelledBy="new-folder-title" busy={busy} onSubmit={submit}>
      <h2 id="new-folder-title" className="h5">New folder</h2>
      <label className="form-label small" htmlFor="new-folder-name">Folder name</label>
      <input
        id="new-folder-name"
        className="form-control form-control-sm"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="e.g. Semester 5"
        maxLength={100}
      />
      <div className="d-flex justify-content-end gap-2 mt-4">
        <button type="button" className="btn btn-sm btn-outline-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-sm btn-edura" disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create folder'}</button>
      </div>
    </AppModal>
  );
}

export function FolderMoveModal({ folders = [], folder, onClose, onMove, rootFolderId, uncategorizedFolderId }) {
  const [destinationId, setDestinationId] = useState('');
  const [busy, setBusy] = useState(false);
  const folderTree = useMemo(() => buildFolderTree(folders), [folders]);
  // A folder can't move into itself or one of its own subfolders.
  const excludedIds = folder ? getFolderIdAndDescendantIds(folderTree, folder._id) : [];

  useEffect(() => {
    if (folder) setDestinationId(normalizeFolderId(folder.parentId) || rootFolderId || '');
  }, [folder, rootFolderId]);

  const submit = async (event) => {
    event.preventDefault();
    if (!folder || busy) return;
    setBusy(true);
    const moved = await onMove(folder, destinationId);
    setBusy(false);
    if (moved) onClose();
  };

  return (
    <AppModal open={Boolean(folder)} onClose={onClose} labelledBy="move-folder-title" busy={busy} onSubmit={submit}>
      <h2 id="move-folder-title" className="h5">Move “{folder?.name}”</h2>
      <p className="small text-muted">The folder’s notes and child folders stay inside it.</p>
      <label id="move-folder-destination-label" className="form-label small">New parent folder</label>
      <FolderTreeSelect
        id="move-folder-destination"
        labelId="move-folder-destination-label"
        folders={folders}
        value={destinationId}
        onChange={setDestinationId}
        excludeFolderIds={excludedIds}
        uncategorizedFolderId={uncategorizedFolderId}
        emptyValue={rootFolderId}
        emptyLabel="Root directory"
        hideRootFolder
        inline
      />
      <div className="d-flex justify-content-end gap-2 mt-4">
        <button type="button" className="btn btn-sm btn-outline-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-sm btn-edura" disabled={busy}>{busy ? 'Moving…' : 'Move folder'}</button>
      </div>
    </AppModal>
  );
}

export function NotesMoveModal({ open, count, folders = [], uncategorizedFolderId = '', onClose, onMove }) {
  const [destinationId, setDestinationId] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setDestinationId(uncategorizedFolderId || '');
  }, [open, uncategorizedFolderId]);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const moved = await onMove(destinationId);
    setBusy(false);
    if (moved) onClose();
  };

  return (
    <AppModal open={open} onClose={onClose} labelledBy="move-notes-title" busy={busy} onSubmit={submit}>
      <h2 id="move-notes-title" className="h5">Move {count} {count === 1 ? 'note' : 'notes'}</h2>
      <label id="move-notes-destination-label" className="form-label small">Folder</label>
      <FolderTreeSelect
        id="move-notes-destination"
        labelId="move-notes-destination-label"
        folders={folders}
        value={destinationId}
        onChange={setDestinationId}
        uncategorizedFolderId={uncategorizedFolderId}
        inline
      />
      <div className="d-flex justify-content-end gap-2 mt-4">
        <button type="button" className="btn btn-sm btn-outline-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-sm btn-edura" disabled={busy}>{busy ? 'Moving…' : 'Move'}</button>
      </div>
    </AppModal>
  );
}
