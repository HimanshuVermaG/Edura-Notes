import { CloudCheck, CloudDownload, FileText, Folder, FolderInput, Star, Trash2, RotateCcw, ExternalLink, Pencil } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getFolderPath, normalizeFolderId } from '../utils/folderTree';
import { formatBytes } from '../utils/storage';
import { contributionStatus } from '../utils/noteStatus';
import { openIntentProps, shouldPrefetch } from '../utils/notePrefetch';
import { offlineFileUrl } from '../utils/offlineNotes';

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function noteOwner(note, currentUserId) {
  const owner = note.userId;
  const ownerId = normalizeFolderId(owner);
  if (!ownerId || ownerId === String(currentUserId || '')) return 'me';
  return typeof owner === 'object' ? owner.name || 'Unknown' : 'Unknown';
}

function noteViewPath(note, currentUserId) {
  const ownerId = normalizeFolderId(note.userId);
  return !ownerId || ownerId === String(currentUserId || '')
    ? `/notes/${note._id}/view`
    : `/view/note/${note._id}`;
}

export default function DriveFileTable({
  folders = [],
  folderRows = [],
  notes = [],
  currentUserId,
  dateMode = 'modified',
  showLocations = false,
  bookmarkedIds = new Set(),
  onToggleBookmark,
  offlineIds = new Set(),
  offlineBusyIds = new Set(),
  onToggleOffline,
  onOpenFolder,
  onSoftDelete,
  trashMode = false,
  onRestore,
  onPurge,
  selectable = false,
  selectedIds = new Set(),
  onToggleSelect,
  onRenameFolder,
  onMoveFolder,
  onDeleteFolder,
}) {
  const dateLabel = dateMode === 'uploaded' ? 'Date uploaded' : dateMode === 'deleted' ? 'Date deleted' : 'Date modified';

  return (
    <div className="drive-file-table-wrap">
      <table className="drive-file-table">
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Owner</th>
            <th scope="col">{dateLabel}</th>
            <th scope="col">File size</th>
            <th scope="col"><span className="visually-hidden">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {folderRows.map((folder) => {
            const folderPath = getFolderPath(folders, folder._id).map((item) => item.name).join(' / ');
            return (
              <tr key={`folder-${folder._id}`} className="drive-file-row drive-folder-row">
                <td>
                  <button type="button" className="drive-file-name-button" onClick={() => onOpenFolder?.(folder._id)} title={`Open ${folderPath}`}>
                    <Folder size={20} strokeWidth={1.8} aria-hidden="true" />
                    <span className="drive-file-name-copy">
                      <span className="drive-file-name">{folder.name}</span>
                      {showLocations && folderPath && <small>{folderPath}</small>}
                    </span>
                  </button>
                </td>
                <td>me</td>
                <td>{formatDate(folder.updatedAt || folder.createdAt)}</td>
                <td>—</td>
                <td>
                  {!folder.systemType && (onRenameFolder || onMoveFolder || onDeleteFolder) && (
                    <div className="drive-file-actions">
                      {onRenameFolder && <button type="button" className="drive-file-action" onClick={() => onRenameFolder(folder)} aria-label={`Rename ${folderPath}`} title="Rename"><Pencil size={17} /></button>}
                      {onMoveFolder && <button type="button" className="drive-file-action" onClick={() => onMoveFolder(folder)} aria-label={`Move ${folderPath}`} title="Move"><FolderInput size={17} /></button>}
                      {onDeleteFolder && <button type="button" className="drive-file-action danger" onClick={() => onDeleteFolder(folder)} aria-label={`Delete ${folderPath}`} title="Delete folder"><Trash2 size={17} /></button>}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
          {notes.map((note) => {
            const folderId = normalizeFolderId(note.folderId);
            const location = folderId
              ? getFolderPath(folders, folderId).map((folder) => folder.name).join(' / ')
              : 'Uncategorized';
            const ownerId = normalizeFolderId(note.userId);
            const isOwner = !ownerId || ownerId === String(currentUserId || '');
            const dateValue = dateMode === 'uploaded'
              ? note.createdAt
              : dateMode === 'deleted'
                ? note.deletedAt
                : note.updatedAt || note.createdAt;
            const target = noteViewPath(note, currentUserId);
            const status = isOwner ? contributionStatus(note) : null;
            const title = note.title || note.originalName || 'Untitled note';
            const saved = bookmarkedIds.has(String(note._id));
            const offline = offlineIds.has(String(note._id));
            return (
              <tr key={`note-${note._id}`} className={`drive-file-row ${trashMode ? 'drive-file-row-trashed' : ''}`}>
                <td>
                  {trashMode ? (
                    <div className="drive-file-name-button drive-file-name-static">
                      <FileText size={20} strokeWidth={1.8} aria-hidden="true" />
                      <span className="drive-file-name-copy">
                        <span className="drive-file-name">{title}</span>
                        {note.originalName && note.originalName !== title && <small>{note.originalName}</small>}
                      </span>
                    </div>
                  ) : (
                    <div className="drive-file-select-cell">
                    {selectable && isOwner && (
                      <input
                        type="checkbox"
                        className="form-check-input drive-file-checkbox"
                        checked={selectedIds.has(String(note._id))}
                        onChange={() => onToggleSelect?.(String(note._id))}
                        aria-label={`Select ${title}`}
                      />
                    )}
                    <Link
                      to={target}
                      className="drive-file-name-button"
                      title={`Open ${title}`}
                      {...(shouldPrefetch(note) ? openIntentProps(offlineFileUrl(note, currentUserId)) : {})}
                    >
                      <FileText size={20} strokeWidth={1.8} aria-hidden="true" />
                      <span className="drive-file-name-copy">
                        <span className="drive-file-name">{title}</span>
                        {note.originalName && note.originalName !== title && <small>{note.originalName}</small>}
                        {showLocations && <small className="drive-file-location">{location}</small>}
                        {status && <span className={`note-status-badge note-status-${status.tone}`} title={`${status.text}. ${status.hint}`}>{status.text}</span>}
                      </span>
                    </Link>
                    </div>
                  )}
                </td>
                <td>{noteOwner(note, currentUserId)}</td>
                <td>{formatDate(dateValue)}</td>
                <td>{note.size != null ? formatBytes(note.size) : '—'}</td>
                <td>
                  <div className="drive-file-actions">
                    {trashMode ? (
                      <>
                        <button type="button" className="drive-file-action" onClick={() => onRestore?.(note)} aria-label={`Restore ${title}`} title="Restore"><RotateCcw size={17} /></button>
                        <button type="button" className="drive-file-action danger" onClick={() => onPurge?.(note)} aria-label={`Permanently delete ${title}`} title="Delete permanently"><Trash2 size={17} /></button>
                      </>
                    ) : (
                      <>
                        {onToggleBookmark && (
                          <button
                            type="button"
                            className={`drive-file-action ${saved ? 'bookmarked' : ''}`}
                            onClick={() => onToggleBookmark(note._id)}
                            aria-label={`${saved ? 'Remove bookmark from' : 'Bookmark'} ${title}`}
                            aria-pressed={saved}
                            title={saved ? 'Remove bookmark' : 'Bookmark'}
                          >
                            <Star size={17} fill={saved ? 'currentColor' : 'none'} />
                          </button>
                        )}
                        {onToggleOffline && (
                          <button
                            type="button"
                            className={`drive-file-action ${offline ? 'saved-offline' : ''}`}
                            onClick={() => onToggleOffline(note)}
                            disabled={offlineBusyIds.has(String(note._id))}
                            aria-label={`${offline ? 'Remove offline copy of' : 'Save offline'} ${title}`}
                            aria-pressed={offline}
                            title={offline ? 'Saved on this device. Press to remove.' : 'Save offline'}
                          >
                            {offline ? <CloudCheck size={17} /> : <CloudDownload size={17} />}
                          </button>
                        )}
                        {!isOwner && <Link to={target} className="drive-file-action" aria-label={`Open ${title}`} title="Open"><ExternalLink size={17} /></Link>}
                        {isOwner && <Link to={`/notes/${note._id}/edit`} className="drive-file-action" aria-label={`Edit ${title}`} title="Edit"><Pencil size={17} /></Link>}
                        {isOwner && onSoftDelete && <button type="button" className="drive-file-action danger" onClick={() => onSoftDelete(note)} aria-label={`Move ${title} to Trash`} title="Move to Trash"><Trash2 size={17} /></button>}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
