import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import AppModal from './AppModal';
import FolderTreeSelect from './FolderTreeSelect';
import { api, apiForm } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useUploads } from '../context/UploadsContext';
import { isDriveFolderLink, isValidDriveLink } from '../utils/driveLink';
import { formatBytes } from '../utils/storage';
import { dirOf, driveEntries, planFolderTree, readDroppedFiles } from '../utils/folderUpload';
import { titleFromFileName, validateUploadFile } from '../utils/uploadFile';

// shortcut: 100 files per batch, raise or chunk if users upload bigger folders.
const MAX_FILES = 100;
let lastKey = 0;

// [{ file, path }] -> dialog entries; hidden system files (.DS_Store etc.) are dropped quietly.
function toEntries(list) {
  return list
    .filter(({ file }) => !file.name.startsWith('.'))
    .map(({ file, path }) => ({ key: `file-${++lastKey}`, file, name: file.name, size: file.size, path: path || file.name, error: validateUploadFile(file) }));
}

const pickedFiles = (input) => Array.from(input.files || []).map((file) => ({ file, path: file.webkitRelativePath || file.name }));

export default function UploadNoteModal({
  open,
  onClose,
  folders = [],
  initialFolderId = '',
  initialFiles = [],
  atStorageLimit = false,
  storageLeftBytes = null,
  onUploaded,
  onFoldersChanged,
}) {
  const { addToast } = useToast();
  const { enqueue } = useUploads();
  const uncategorizedFolderId = folders.find((folder) => folder.systemType === 'uncategorized')?._id || '';
  const rootFolderId = folders.find((folder) => folder.systemType === 'root')?._id || '';
  const [mode, setMode] = useState('file'); // 'file' or 'link'
  const [entries, setEntries] = useState([]);
  const [driveLink, setDriveLink] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [folderId, setFolderId] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [dragging, setDragging] = useState(false);
  // What the pasted Drive link holds: idle, checking, file, folder, error or unavailable (no API key on the server).
  const [linkCheck, setLinkCheck] = useState({ state: 'idle' });
  const folderInputRef = useRef(null);

  const chooseFiles = (list) => {
    const next = toEntries(list);
    setError(next.length > MAX_FILES ? `Upload at most ${MAX_FILES} files at a time. The first ${MAX_FILES} are listed.` : '');
    setEntries(next.slice(0, MAX_FILES));
    setTitle(next.length === 1 ? titleFromFileName(next[0].name) : '');
  };

  // Fresh form each time the dialog opens, starting in the folder the user is in.
  useEffect(() => {
    if (!open) return;
    setMode('file');
    setDriveLink('');
    setTitle('');
    setDescription('');
    setIsPublic(false);
    setError('');
    setEntries([]);
    setLinkCheck({ state: 'idle' });
    setFolderId(initialFolderId || uncategorizedFolderId);
    if (initialFiles.length) chooseFiles(initialFiles);
    // Only on open: later folder or file prop changes must not wipe what the user typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // If the chosen folder is deleted meanwhile, don't submit an id that no longer exists.
  useEffect(() => {
    if (folders.length && folderId && !folders.some((folder) => folder._id === folderId)) {
      setFolderId(uncategorizedFolderId);
    }
  }, [folders, folderId, uncategorizedFolderId]);

  // Look inside a pasted Drive link once typing pauses: a folder lists its files, a file prefills the title.
  useEffect(() => {
    if (mode !== 'link') return undefined;
    setEntries([]);
    const link = driveLink.trim();
    if (!isValidDriveLink(link)) {
      setLinkCheck({ state: 'idle' });
      return undefined;
    }
    setLinkCheck({ state: 'checking' });
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api(`/notes/drive-info?link=${encodeURIComponent(link)}`, { signal: controller.signal })
        .then((info) => {
          if (info.kind === 'folder') {
            setEntries(driveEntries(info.files));
            setLinkCheck({ state: 'folder', name: info.name, truncated: info.truncated });
          } else {
            setLinkCheck({ state: 'file', file: info.file });
            setTitle((current) => current || titleFromFileName(info.file.name));
          }
        })
        .catch((err) => {
          if (err.name === 'AbortError') return;
          setLinkCheck({
            state: err.status === 503 ? 'unavailable' : 'error',
            message: err.status ? err.message : "Can't reach the server to check this link.",
          });
        });
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [driveLink, mode]);

  const validEntries = entries.filter((entry) => !entry.error);
  const skippedCount = entries.length - validEntries.length;
  const single = entries.length === 1 && !entries[0].path.includes('/');
  const totalBytes = validEntries.reduce((sum, entry) => sum + (entry.file ? entry.size : 0), 0);
  const importingFolder = mode === 'link' && linkCheck.state === 'folder';
  const showEntryList = entries.length > 0 && (importingFolder || !single);
  // Without the server's Drive API a file link can still be saved unchecked, but a folder can't be read.
  const linkBlocked = ['checking', 'error'].includes(linkCheck.state)
    || (linkCheck.state === 'file' && !linkCheck.file.supported)
    || (linkCheck.state === 'unavailable' && isDriveFolderLink(driveLink.trim()));
  const overStorage = storageLeftBytes != null && totalBytes > storageLeftBytes;

  // Creates the dropped/picked folder tree under the chosen folder (reusing same-name
  // folders) and returns a function mapping a file's folder path to its folder id.
  const prepareFolders = async () => {
    const dirs = planFolderTree(validEntries.map((entry) => entry.path));
    if (!dirs.length) return () => folderId;
    // Uncategorized can't hold folders, so folder uploads start in Root instead.
    const base = folderId === uncategorizedFolderId ? rootFolderId : folderId;
    const known = folders.map((folder) => ({ _id: folder._id, name: folder.name, parentId: String(folder.parentId || '') }));
    const ids = new Map([['', base]]);
    for (const dir of dirs) {
      const parentId = ids.get(dirOf(dir));
      const name = dir.slice(dir.lastIndexOf('/') + 1);
      let folder = known.find((item) => item.parentId === String(parentId) && item.name.toLowerCase() === name.toLowerCase());
      if (!folder) {
        folder = await api('/folders', { method: 'POST', body: JSON.stringify({ name, parentId }) });
        known.push({ _id: folder._id, name: folder.name, parentId: String(folder.parentId || '') });
      }
      ids.set(dir, folder._id);
    }
    onFoldersChanged?.();
    return (dir) => (dir ? ids.get(dir) : folderId);
  };

  // Files picked or dropped, or the files of a Drive folder: create their folders, then queue them.
  const submitEntries = async () => {
    if (!validEntries.length) {
      setError(entries.length ? `None of these files can be added. Only PDFs and images${mode === 'file' ? ' up to 10 MB' : ''} are allowed.` : 'Please select a file');
      return;
    }
    if (single && !title.trim()) {
      setError('Title is required');
      return;
    }
    setSubmitting(true);
    try {
      const folderFor = await prepareFolders();
      enqueue(validEntries.map((entry) => ({
        ...(entry.file ? { file: entry.file } : { driveLink: entry.driveLink }),
        title: single ? title.trim() : titleFromFileName(entry.name) || entry.name,
        description: single ? description.trim() : '',
        folderId: folderFor(dirOf(entry.path)),
        isPublic,
      })));
      onClose();
    } catch (err) {
      setError(err.message || 'Could not create the folders for this upload');
    } finally {
      setSubmitting(false);
    }
  };

  const submitLink = async () => {
    if (!isValidDriveLink(driveLink.trim())) {
      setError('Please provide a valid Google Drive link (e.g. https://drive.google.com/file/d/.../view)');
      return;
    }
    if (!title.trim()) {
      setError('Title is required');
      return;
    }
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('driveLink', driveLink.trim());
      formData.append('title', title.trim());
      if (description.trim()) formData.append('description', description.trim());
      if (folderId) formData.append('folderId', folderId);
      formData.append('isPublic', String(isPublic));
      await apiForm('/notes', formData, { method: 'POST' });
      addToast('Note uploaded successfully.', 'success');
      onUploaded?.(folderId);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to upload note');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    setError('');
    if (mode === 'file' || importingFolder) submitEntries();
    else submitLink();
  };

  const stopDrag = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const submitLabel = importingFolder
    ? `Import ${validEntries.length} ${validEntries.length === 1 ? 'file' : 'files'}`
    : mode === 'link' ? 'Save link' : validEntries.length > 1 ? `Upload ${validEntries.length} files` : 'Upload file';

  const linkStatus = {
    checking: { text: 'Checking link…' },
    file: linkCheck.file && (linkCheck.file.supported
      ? { text: `${linkCheck.file.name} · ${linkCheck.file.mimeType === 'application/pdf' ? 'PDF' : 'Image'}${linkCheck.file.size != null ? ` · ${formatBytes(linkCheck.file.size)}` : ''}` }
      : { text: `${linkCheck.file.name}: ${linkCheck.file.reason}`, isError: true }),
    error: { text: linkCheck.message, isError: true },
    unavailable: isDriveFolderLink(driveLink.trim())
      ? { text: `${linkCheck.message} Folder links can't be imported yet.`, isError: true }
      : { text: "This link couldn't be checked, but you can still save it." },
  }[linkCheck.state];

  const entryList = showEntryList && (
    <>
      <p className="upload-file-list-summary small mb-1" role="status">
        {importingFolder && `${linkCheck.name} · `}
        {validEntries.length} {validEntries.length === 1 ? 'file' : 'files'}
        {mode === 'file' && ` · ${formatBytes(totalBytes)}`}
        {skippedCount > 0 && ` · ${skippedCount} will be skipped`}
        {importingFolder && linkCheck.truncated && '. Only the first 100 files are listed.'}
      </p>
      <ul className="upload-file-list" aria-label={importingFolder ? 'Files to import' : 'Files to upload'}>
        {entries.map((entry) => (
          <li key={entry.key} className={entry.error ? 'is-rejected' : ''}>
            <span className="upload-file-list-name" title={entry.path}>
              {entry.name}
              {dirOf(entry.path) && <small>{dirOf(entry.path)}</small>}
            </span>
            <span className="upload-file-list-meta">{entry.error || (entry.size != null ? formatBytes(entry.size) : '')}</span>
            <button
              type="button"
              className="upload-file-list-remove"
              aria-label={`Remove ${entry.path}`}
              onClick={() => setEntries((current) => current.filter((item) => item.key !== entry.key))}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </>
  );

  return (
    <AppModal open={open} onClose={onClose} labelledBy="upload-note-title" busy={submitting} wide onSubmit={handleSubmit}>
      <div className="d-flex align-items-start justify-content-between gap-3 mb-3">
        <h2 id="upload-note-title" className="h5 mb-0">Upload note</h2>
        <button type="button" className="btn-close" aria-label="Close" disabled={submitting} onClick={onClose} />
      </div>
      {atStorageLimit && (
        <div className="alert alert-warning py-2 small" role="alert">
          <strong>Storage limit reached.</strong> Delete some files or ask an admin to increase your limit. You can still save Google Drive links.
        </div>
      )}
      {mode === 'file' && overStorage && !atStorageLimit && (
        <div className="alert alert-warning py-2 small" role="alert">
          These files need {formatBytes(totalBytes)}; you have {formatBytes(storageLeftBytes)} left. Remove some files or free up space.
        </div>
      )}
      {error && <div className="alert alert-danger py-2 small mb-3" role="alert">{error}</div>}

      <div className="btn-group mb-3" role="group" aria-label="Upload type">
        <input type="radio" className="btn-check" name="upload-note-mode" id="upload-note-mode-file" autoComplete="off" checked={mode === 'file'} onChange={() => { setMode('file'); setError(''); setEntries([]); }} />
        <label className="btn btn-outline-primary btn-sm" htmlFor="upload-note-mode-file">Upload files</label>
        <input type="radio" className="btn-check" name="upload-note-mode" id="upload-note-mode-link" autoComplete="off" checked={mode === 'link'} onChange={() => { setMode('link'); setError(''); setEntries([]); }} />
        <label className="btn btn-outline-primary btn-sm" htmlFor="upload-note-mode-link">Google Drive link</label>
      </div>

      <div className="upload-file-layout">
        {mode === 'file' ? (
          // keys stop React reusing the hidden folder <input> as the link <input> on mode switch
          <div key="files" className="upload-file-picker">
            <div
              className={`upload-file-dropzone ${dragging ? 'upload-file-dropzone-dragover' : ''}`}
              onDragOver={(event) => { stopDrag(event); setDragging(true); }}
              onDragLeave={(event) => { stopDrag(event); setDragging(false); }}
              onDrop={(event) => {
                stopDrag(event);
                setDragging(false);
                readDroppedFiles(event.dataTransfer).then((list) => { if (list.length) chooseFiles(list); });
              }}
            >
              <input
                id="upload-note-file"
                type="file"
                multiple
                accept=".pdf,application/pdf,.jpg,.jpeg,.png,.gif,.webp,image/jpeg,image/png,image/gif,image/webp"
                onChange={(event) => { chooseFiles(pickedFiles(event.target)); event.target.value = ''; }}
                aria-label="Choose files"
              />
              <label htmlFor="upload-note-file" className="upload-file-dropzone-label">
                <span className="upload-file-dropzone-icon" aria-hidden>
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                    <path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM14 13v4h-4v-4H7l5-5 5 5h-3z" />
                  </svg>
                </span>
                <span className="upload-file-dropzone-text">Click to choose files or drag them here</span>
                <span className="upload-file-dropzone-hint">PDF, PNG, JPG up to 10MB each</span>
              </label>
              {single && (
                <p className="upload-file-dropzone-selected small mb-0">
                  Selected: <strong>{entries[0].name}</strong>
                </p>
              )}
            </div>
            <input
              ref={folderInputRef}
              id="upload-note-folder-input"
              type="file"
              className="visually-hidden"
              webkitdirectory=""
              multiple
              tabIndex={-1}
              onChange={(event) => { chooseFiles(pickedFiles(event.target)); event.target.value = ''; }}
            />
            <button type="button" className="btn btn-link btn-sm px-0 upload-folder-link" onClick={() => folderInputRef.current?.click()}>
              Upload a folder instead
            </button>
            {entryList}
          </div>
        ) : (
          <div key="link" className="upload-file-field upload-file-link-field">
            <label htmlFor="upload-note-link" className="form-label small fw-bold">Google Drive link to a file or folder</label>
            <input
              id="upload-note-link"
              type="url"
              className="form-control form-control-sm"
              value={driveLink}
              onChange={(event) => setDriveLink(event.target.value)}
              placeholder="e.g. https://drive.google.com/drive/folders/1vN_XYZ..."
              aria-describedby="upload-note-link-hint"
            />
            <small id="upload-note-link-hint" className="text-muted mt-2 d-block">
              Paste a link to a file or a folder shared with "<strong>Anyone with the link</strong>". A folder&apos;s PDFs and images are added as notes in the same folder structure; the files stay in Drive.
            </small>
            {linkStatus && !importingFolder && (
              <p className={`upload-link-status small mb-0 mt-2 ${linkStatus.isError ? 'is-error' : ''}`} role="status">{linkStatus.text}</p>
            )}
            {importingFolder && <div className="mt-2">{entryList}</div>}
          </div>
        )}

        <div className="upload-file-form-column">
          {(mode === 'link' ? !importingFolder : single || !entries.length) && (
            <div className="upload-file-field">
              <label htmlFor="upload-note-name" className="form-label small">Title</label>
              <input
                id="upload-note-name"
                type="text"
                className="form-control form-control-sm"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g. Chapter 4 Summary"
              />
            </div>
          )}
          <div className="upload-file-field">
            <label id="upload-note-folder-label" className="form-label small">Folder</label>
            <FolderTreeSelect
              id="upload-note-folder"
              labelId="upload-note-folder-label"
              folders={folders}
              value={folderId}
              onChange={setFolderId}
              uncategorizedFolderId={uncategorizedFolderId}
              className="form-select-sm"
            />
            {showEntryList && (
              <small className="text-muted d-block mt-1">Each file is titled from its name. Folders you upload keep their structure.</small>
            )}
          </div>
          <div className="upload-file-field" role="group" aria-labelledby="upload-note-visibility-label">
            <span id="upload-note-visibility-label" className="form-label small d-block">Visibility</span>
            <div className="upload-file-visibility-radios">
              <label className="upload-file-radio-label">
                <input type="radio" name="upload-note-visibility" value="false" checked={!isPublic} onChange={() => setIsPublic(false)} className="form-check-input" />
                <span>Private</span>
              </label>
              <label className="upload-file-radio-label">
                <input type="radio" name="upload-note-visibility" value="true" checked={isPublic} onChange={() => setIsPublic(true)} className="form-check-input" />
                <span>Public</span>
              </label>
            </div>
          </div>
          {(mode === 'link' ? !importingFolder : single || !entries.length) && (
            <div className="upload-file-field upload-file-description">
              <label htmlFor="upload-note-description" className="form-label small">Description (Optional)</label>
              <textarea
                id="upload-note-description"
                className="form-control form-control-sm upload-description-input"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Optional description for this note"
                rows={3}
              />
            </div>
          )}
        </div>
      </div>

      <div className="d-flex justify-content-end gap-2 mt-4">
        <button type="button" className="btn btn-sm btn-outline-secondary" disabled={submitting} onClick={onClose}>Cancel</button>
        <button
          type="submit"
          className="btn btn-sm btn-edura"
          disabled={submitting || (mode === 'file'
            ? !validEntries.length || atStorageLimit || overStorage
            : importingFolder ? !validEntries.length : !driveLink.trim() || linkBlocked)}
        >
          {submitting ? 'Processing…' : submitLabel}
        </button>
      </div>
    </AppModal>
  );
}
