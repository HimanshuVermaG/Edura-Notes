import { useEffect, useRef, useState } from 'react';
import AppModal from './AppModal';
import FolderTreeSelect from './FolderTreeSelect';
import { apiForm } from '../api/client';
import { useToast } from '../context/ToastContext';
import { isValidDriveLink } from '../utils/driveLink';
import { titleFromFileName, validateUploadFile } from '../utils/uploadFile';

export default function UploadNoteModal({
  open,
  onClose,
  folders = [],
  initialFolderId = '',
  initialFile = null,
  atStorageLimit = false,
  onUploaded,
}) {
  const { addToast } = useToast();
  const uncategorizedFolderId = folders.find((folder) => folder.systemType === 'uncategorized')?._id || '';
  const [mode, setMode] = useState('file'); // 'file' or 'link'
  const [file, setFile] = useState(null);
  const [driveLink, setDriveLink] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [folderId, setFolderId] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef(null);

  const chooseFile = (next) => {
    setError(validateUploadFile(next) || '');
    setFile(next || null);
    if (next) setTitle((current) => current || titleFromFileName(next.name));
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
    setFile(null);
    setFolderId(initialFolderId || uncategorizedFolderId);
    if (initialFile) chooseFile(initialFile);
    // Only on open: later folder or file prop changes must not wipe what the user typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // If the chosen folder is deleted meanwhile, don't submit an id that no longer exists.
  useEffect(() => {
    if (folders.length && folderId && !folders.some((folder) => folder._id === folderId)) {
      setFolderId(uncategorizedFolderId);
    }
  }, [folders, folderId, uncategorizedFolderId]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (mode === 'file') {
      const fileError = validateUploadFile(file);
      if (fileError) {
        setError(fileError);
        return;
      }
    } else if (!isValidDriveLink(driveLink.trim())) {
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
      if (mode === 'file') formData.append('file', file);
      else formData.append('driveLink', driveLink.trim());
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

  const stopDrag = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <AppModal open={open} onClose={onClose} labelledBy="upload-note-title" busy={submitting} wide onSubmit={handleSubmit}>
      <h2 id="upload-note-title" className="h5 mb-3">Upload note</h2>
      {atStorageLimit && (
        <div className="alert alert-warning py-2 small" role="alert">
          <strong>Storage limit reached.</strong> Delete some files or ask an admin to increase your limit. You can still save Google Drive links.
        </div>
      )}
      {error && <div className="alert alert-danger py-2 small mb-3" role="alert">{error}</div>}

      <div className="btn-group mb-3" role="group" aria-label="Upload type">
        <input type="radio" className="btn-check" name="upload-note-mode" id="upload-note-mode-file" autoComplete="off" checked={mode === 'file'} onChange={() => { setMode('file'); setError(''); }} />
        <label className="btn btn-outline-primary btn-sm" htmlFor="upload-note-mode-file">Upload file</label>
        <input type="radio" className="btn-check" name="upload-note-mode" id="upload-note-mode-link" autoComplete="off" checked={mode === 'link'} onChange={() => { setMode('link'); setError(''); }} />
        <label className="btn btn-outline-primary btn-sm" htmlFor="upload-note-mode-link">Google Drive link</label>
      </div>

      <div className="upload-file-layout">
        {mode === 'file' ? (
          <div
            className={`upload-file-dropzone ${dragging ? 'upload-file-dropzone-dragover' : ''}`}
            onDragOver={(event) => { stopDrag(event); setDragging(true); }}
            onDragLeave={(event) => { stopDrag(event); setDragging(false); }}
            onDrop={(event) => {
              stopDrag(event);
              setDragging(false);
              const dropped = event.dataTransfer?.files?.[0];
              if (dropped) chooseFile(dropped);
            }}
          >
            <input
              ref={fileInputRef}
              id="upload-note-file"
              type="file"
              accept=".pdf,application/pdf,.jpg,.jpeg,.png,.gif,.webp,image/jpeg,image/png,image/gif,image/webp"
              onChange={(event) => chooseFile(event.target.files?.[0] || null)}
              aria-label="Choose file"
            />
            <label htmlFor="upload-note-file" className="upload-file-dropzone-label">
              <span className="upload-file-dropzone-icon" aria-hidden>
                <svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                  <path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM14 13v4h-4v-4H7l5-5 5 5h-3z" />
                </svg>
              </span>
              <span className="upload-file-dropzone-text">Click to upload or drag and drop</span>
              <span className="upload-file-dropzone-hint">PDF, PNG, JPG up to 10MB</span>
            </label>
            {file && (
              <p className="upload-file-dropzone-selected small mb-0">
                Selected: <strong>{file.name}</strong>
              </p>
            )}
          </div>
        ) : (
          <div className="upload-file-field upload-file-link-field">
            <label htmlFor="upload-note-link" className="form-label small fw-bold">Google Drive public link</label>
            <input
              id="upload-note-link"
              type="url"
              className="form-control form-control-sm"
              value={driveLink}
              onChange={(event) => setDriveLink(event.target.value)}
              placeholder="e.g. https://drive.google.com/file/d/1vN_XYZ.../view"
            />
            <small className="text-muted mt-2 d-block">
              Ensure the link sharing is set to "<strong>Anyone with the link</strong>". The secure viewer will proxy the file automatically.
            </small>
          </div>
        )}

        <div className="upload-file-form-column">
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
        </div>
      </div>

      <div className="d-flex justify-content-end gap-2 mt-4">
        <button type="button" className="btn btn-sm btn-outline-secondary" disabled={submitting} onClick={onClose}>Cancel</button>
        <button
          type="submit"
          className="btn btn-sm btn-edura"
          disabled={submitting || (mode === 'file' ? !file || atStorageLimit : !driveLink)}
        >
          {submitting ? 'Processing…' : mode === 'file' ? 'Upload file' : 'Save link'}
        </button>
      </div>
    </AppModal>
  );
}
