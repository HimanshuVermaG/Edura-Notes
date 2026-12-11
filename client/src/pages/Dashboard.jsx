import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FolderPlus, Upload } from 'lucide-react';
import Layout from '../components/Layout';
import MyFilesSidebar from '../components/MyFilesSidebar';
import DriveFileTable from '../components/DriveFileTable';
import TableSkeleton from '../components/TableSkeleton';
import SortBySelect from '../components/SortBySelect';
import UploadNoteModal from '../components/UploadNoteModal';
import { FolderMoveModal, NewFolderModal, NotesMoveModal } from '../components/FolderDialogs';
import useFolderActions from '../hooks/useFolderActions';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useUploads } from '../context/UploadsContext';
import { readDroppedFiles } from '../utils/folderUpload';
import { loadErrorMessage } from '../utils/loadError';
import { api, listOfflineNotes, removeNoteOffline, saveNoteOffline } from '../api/client';
import { offlineFileUrl, staleOfflineIds } from '../utils/offlineNotes';
import { formatBytes } from '../utils/storage';
import useBookmarks from '../hooks/useBookmarks';
import { normalizeFolderId, visibleFolderPath } from '../utils/folderTree';
import { useSeo } from '../utils/seo';

const PAGE_SIZES = [10, 20, 50, 100];
const BOOKMARK_BATCH_SIZE = 100;
const VALID_VIEWS = new Set(['all', 'recent', 'bookmarks', 'trash']);
const SORT_CHOICES = [
  { value: 'modified', label: 'Last modified' },
  { value: 'uploaded', label: 'Date uploaded' },
  { value: 'name', label: 'Name' },
  { value: 'size', label: 'Size' },
];

function noteMatchesSearch(note, query) {
  if (!query) return true;
  const searchable = [note.title, note.description, note.originalName]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase();
  return searchable.includes(query);
}

export default function Dashboard() {
  useSeo({ title: 'My Files', canonicalPath: '/dashboard', noindex: true });
  const { user } = useAuth();
  const { addToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get('view');
  const currentView = VALID_VIEWS.has(requestedView) ? requestedView : 'files';
  const currentFolderId = currentView === 'files' ? searchParams.get('folderId') : null;
  const [folders, setFolders] = useState([]);
  const [notes, setNotes] = useState([]);
  const [notesTotal, setNotesTotal] = useState(0);
  const [trashCount, setTrashCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [usedBytes, setUsedBytes] = useState(null);
  const [limitBytes, setLimitBytes] = useState(null);
  const [unmeasuredCount, setUnmeasuredCount] = useState(0);
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [sort, setSort] = useState('modified');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFiles, setUploadFiles] = useState([]);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [movingFolder, setMovingFolder] = useState(null);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [moveNotesOpen, setMoveNotesOpen] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [offlineRecords, setOfflineRecords] = useState([]);
  const [offlineBusyIds, setOfflineBusyIds] = useState(() => new Set());
  const [showingOffline, setShowingOffline] = useState(false);
  const loadSequence = useRef(0);
  const { bookmarkIds, bookmarkedIds, toggleBookmark } = useBookmarks(user?._id);
  const bookmarkKey = currentView === 'bookmarks' ? bookmarkIds.join(',') : '';
  const refreshOffline = useCallback(() => listOfflineNotes().then(setOfflineRecords), []);
  useEffect(() => { refreshOffline(); }, [refreshOffline, user?._id]);
  const offlineIds = useMemo(() => new Set(offlineRecords.map((record) => record.noteId)), [offlineRecords]);
  const offlineBytes = offlineRecords.reduce((sum, record) => sum + (record.blob?.size || 0), 0);

  const navigateView = useCallback((view = 'files', folderId = null) => {
    const next = new URLSearchParams(searchParams);
    next.delete('folderId');
    next.delete('view');
    if (view !== 'files') next.set('view', view);
    if (view === 'files' && folderId) next.set('folderId', String(folderId));
    setSearchParams(next);
    setPage(1);
    setSearchQuery('');
    setSearchInput('');
  }, [searchParams, setSearchParams]);

  const notesUrl = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), limit: String(pageSize) });
    const search = searchQuery.trim();
    if (currentView === 'recent') params.set('sort', 'uploaded');
    else if (sort !== 'modified') params.set('sort', sort);
    if (search && !['bookmarks', 'trash'].includes(currentView)) params.set('search', search);
    else if (currentView === 'files' && currentFolderId) params.set('folderId', currentFolderId);
    // The top level of My Files is Root plus the notes without a folder (Uncategorized).
    else if (currentView === 'files') params.set('folderIds', 'root,uncategorized');
    else if (!['all', 'recent'].includes(currentView)) return null;
    if (currentView === 'bookmarks' || currentView === 'trash') return null;
    return `/notes?${params.toString()}`;
  }, [currentView, currentFolderId, searchQuery, page, pageSize, sort]);

  const refreshData = useCallback(() => setRefreshVersion((value) => value + 1), []);

  // files: [{ file, path }] from a drop, to prefill the dialog.
  const openUpload = useCallback((files = []) => {
    setUploadFiles(files);
    setUploadOpen(true);
  }, []);

  // Show notes as each queued upload finishes (the queue lives in UploadsContext).
  const { completedVersion } = useUploads();
  useEffect(() => {
    if (completedVersion) refreshData();
  }, [completedVersion, refreshData]);

  // /dashboard?upload=1 (top-bar Upload button, old /manage links) opens the upload dialog.
  useEffect(() => {
    if (searchParams.get('upload') !== '1') return;
    openUpload();
    const next = new URLSearchParams(searchParams);
    next.delete('upload');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, openUpload]);

  // A bulk action must only touch notes still on screen, so selection resets with the list.
  useEffect(() => {
    setSelectedIds(new Set());
  }, [notesUrl, refreshVersion]);

  const openFolder = useCallback((folderId) => navigateView('files', folderId), [navigateView]);
  const folderActions = useFolderActions({
    folders,
    currentFolderId: currentView === 'files' ? currentFolderId : null,
    onChanged: refreshData,
    onNavigate: openFolder,
  });

  // Getting-started card: My Files root only, until dismissed or the first note exists.
  const isRootView = currentView === 'files' && !currentFolderId && !searchQuery.trim();
  const welcomeKey = `nh-welcome-done-${user?._id || ''}`;
  const [welcomeHidden, setWelcomeHidden] = useState(false);
  const [hasNotes, setHasNotes] = useState(true);
  const welcomeDone = welcomeHidden || localStorage.getItem(welcomeKey) === '1';

  const dismissWelcome = () => {
    localStorage.setItem(welcomeKey, '1');
    setWelcomeHidden(true);
  };

  useEffect(() => {
    if (!isRootView || welcomeDone || !user?._id) return undefined;
    let cancelled = false;
    api('/notes?limit=1')
      .then((response) => {
        if (cancelled) return;
        const any = (response?.total ?? 0) > 0;
        if (any) localStorage.setItem(welcomeKey, '1');
        setHasNotes(any);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [isRootView, welcomeDone, welcomeKey, user?._id, refreshVersion]);

  useEffect(() => {
    setSearchQuery('');
    setSearchInput('');
    setPage(1);
  }, [currentView, currentFolderId]);

  useEffect(() => {
    const sequence = ++loadSequence.current;
    let cancelled = false;
    const isCurrent = () => !cancelled && loadSequence.current === sequence;

    async function loadData() {
      setLoading(true);
      setLoadError('');
      setShowingOffline(false);
      // Start the notes list with the folders instead of after them; it is only used
      // once the folders confirm the requested folder still exists.
      const notesRequest = notesUrl ? api(notesUrl) : null;
      notesRequest?.catch(() => {});
      try {
        const [folderList, storageResult] = await Promise.all([
          api('/folders'),
          api('/notes/storage').catch(() => null),
        ]);
        if (!isCurrent()) return;
        const folderRecords = Array.isArray(folderList) ? folderList : [];
        setFolders(folderRecords);
        setStorageUnavailable(!storageResult);
        setUsedBytes(storageResult?.usedBytes ?? null);
        setLimitBytes(storageResult?.limitBytes ?? null);
        setUnmeasuredCount(storageResult?.unmeasuredCount ?? 0);

        let nextNotes = [];
        let total = 0;

        if (currentView === 'trash') {
          const trashRecords = await api('/notes/trash/list');
          if (!isCurrent()) return;
          const search = searchQuery.trim().toLocaleLowerCase();
          const allTrashRecords = Array.isArray(trashRecords) ? trashRecords : [];
          const filtered = allTrashRecords
            .filter((note) => noteMatchesSearch(note, search))
            .sort((a, b) => new Date(b.deletedAt || 0) - new Date(a.deletedAt || 0));
          setTrashCount(allTrashRecords.length);
          total = filtered.length;
          nextNotes = filtered.slice((page - 1) * pageSize, page * pageSize);
        } else if (currentView === 'bookmarks') {
          const chunks = [];
          for (let index = 0; index < bookmarkIds.length; index += BOOKMARK_BATCH_SIZE) {
            chunks.push(bookmarkIds.slice(index, index + BOOKMARK_BATCH_SIZE));
          }
          const responses = await Promise.all(chunks.map((ids) => (
            api(`/notes/bookmarks?ids=${encodeURIComponent(ids.join(','))}`)
          )));
          if (!isCurrent()) return;
          const byId = new Map(responses.flatMap((response) => Array.isArray(response) ? response : [])
            .map((note) => [String(note._id), note]));
          // Drop offline copies of notes that were deleted, made private or unbookmarked.
          listOfflineNotes().then((records) => {
            const stale = staleOfflineIds(records.map((record) => record.noteId), byId.keys());
            if (stale.length) Promise.all(stale.map(removeNoteOffline)).then(refreshOffline);
          });
          const search = searchQuery.trim().toLocaleLowerCase();
          const ordered = bookmarkIds
            .map((id) => byId.get(String(id)))
            .filter((note) => note && noteMatchesSearch(note, search));
          total = ordered.length;
          nextNotes = ordered.slice((page - 1) * pageSize, page * pageSize);
        } else if (notesUrl) {
          const requestedFolderExists = !currentFolderId
            || folderRecords.some((folder) => String(folder._id) === currentFolderId);
          if (requestedFolderExists) {
            const notesResponse = await notesRequest;
            if (!isCurrent()) return;
            nextNotes = Array.isArray(notesResponse) ? notesResponse : notesResponse?.notes ?? [];
            total = Array.isArray(notesResponse) ? notesResponse.length : notesResponse?.total ?? 0;
          }
        }

        if (!isCurrent()) return;
        setNotes(nextNotes);
        setNotesTotal(total);
      } catch (error) {
        if (!isCurrent()) return;
        // No connection in Bookmarks: list the notes saved on this device instead.
        if (currentView === 'bookmarks' && !error.status) {
          const records = await listOfflineNotes();
          if (!isCurrent()) return;
          if (records.length) {
            const byId = new Map(records.map((record) => [record.noteId, record.note]));
            const search = searchQuery.trim().toLocaleLowerCase();
            const saved = bookmarkIds
              .map((id) => byId.get(String(id)))
              .filter((note) => note && noteMatchesSearch(note, search));
            setFolders([]);
            setNotes(saved.slice((page - 1) * pageSize, page * pageSize));
            setNotesTotal(saved.length);
            setShowingOffline(true);
            return;
          }
        }
        setFolders([]);
        setNotes([]);
        setNotesTotal(0);
        setTrashCount(0);
        setLoadError(loadErrorMessage(error, 'This folder no longer exists.'));
      } finally {
        if (isCurrent()) setLoading(false);
      }
    }

    loadData();
    return () => { cancelled = true; };
  }, [currentView, currentFolderId, notesUrl, bookmarkKey, bookmarkIds, searchQuery, page, pageSize, refreshVersion, refreshOffline]);

  // A folder that no longer exists, or Root/Uncategorized (shown as the top level), opens My Files.
  useEffect(() => {
    if (loading || !currentFolderId) return;
    const folder = folders.find((item) => String(item._id) === currentFolderId);
    if (folder && !folder.systemType) return;
    navigateView('files');
  }, [folders, currentFolderId, loading, navigateView]);

  const handleSearch = () => {
    setPage(1);
    setSearchQuery(searchInput.trim());
  };

  const currentFolderPath = visibleFolderPath(folders, currentFolderId);
  const { rootFolderId } = folderActions;
  const matchingFolders = useMemo(() => {
    if (!['files', 'all'].includes(currentView)) return [];
    const search = searchQuery.trim().toLocaleLowerCase();
    // Root and Uncategorized are the top level itself, never rows in it.
    const userFolders = folders.filter((folder) => !folder.systemType);
    let visibleFolders;
    if (search) {
      visibleFolders = userFolders.filter((folder) => folder.name?.toLocaleLowerCase().includes(search));
    } else if (currentView === 'files' && currentFolderId) {
      visibleFolders = userFolders.filter((folder) => normalizeFolderId(folder.parentId) === currentFolderId);
    } else {
      visibleFolders = userFolders.filter((folder) => [null, rootFolderId].includes(normalizeFolderId(folder.parentId)));
    }
    return visibleFolders.sort((left, right) => (
      (left.name || '').localeCompare(right.name || '', undefined, { sensitivity: 'base' })
    ));
  }, [folders, currentView, currentFolderId, searchQuery, rootFolderId]);

  const title = searchQuery.trim()
    ? 'Search results'
    : currentView === 'recent'
      ? 'Recent'
      : currentView === 'bookmarks'
        ? 'Bookmarks'
        : currentView === 'trash'
          ? 'Trash'
          : currentView === 'all'
            ? 'All Notes'
            : currentFolderPath.at(-1)?.name || 'My Files';

  const breadcrumbViewLabel = currentView === 'recent'
    ? 'Recent'
    : currentView === 'bookmarks'
      ? 'Bookmarks'
      : currentView === 'trash'
        ? 'Trash'
        : currentView === 'all'
          ? 'All Notes'
          : null;

  // Trash is reversible, so delete straight away and offer Undo instead of a confirm.
  const toggleOffline = async (note) => {
    const id = String(note._id);
    const title = note.title || 'note';
    setOfflineBusyIds((current) => new Set(current).add(id));
    try {
      if (offlineIds.has(id)) {
        await removeNoteOffline(id);
        addToast(`Removed the offline copy of “${title}”`, 'success');
      } else {
        await saveNoteOffline(note, offlineFileUrl(note, user?._id));
        addToast(`“${title}” is saved on this device`, 'success');
      }
      await refreshOffline();
    } catch (error) {
      addToast(error.name === 'QuotaExceededError' ? 'Not enough space on this device' : error.message || 'Could not save this note offline', 'error');
    } finally {
      setOfflineBusyIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  };

  const handleSoftDelete = async (note) => {
    try {
      await api(`/notes/${note._id}`, { method: 'DELETE' });
      refreshData();
      addToast(`Moved “${note.title || 'note'}” to Trash`, 'success', {
        action: { label: 'Undo', onClick: () => handleRestore(note) },
      });
    } catch (error) {
      addToast(error.message || 'Could not move note to Trash', 'error');
    }
  };

  const handleRestore = async (note) => {
    try {
      await api(`/notes/trash/restore/${note._id}`, { method: 'PUT' });
      addToast('Note restored', 'success');
      refreshData();
    } catch (error) {
      addToast(error.message || 'Could not restore note', 'error');
    }
  };

  const handlePurge = async (note) => {
    if (!window.confirm(`Permanently delete “${note.title || 'this note'}”? This cannot be undone.`)) return;
    try {
      await api(`/notes/trash/purge/${note._id}`, { method: 'DELETE' });
      addToast('Note permanently deleted', 'success');
      refreshData();
    } catch (error) {
      addToast(error.message || 'Could not permanently delete note', 'error');
    }
  };

  const handleEmptyTrash = async () => {
    if (!window.confirm('Permanently delete all notes in Trash? This cannot be undone.')) return;
    try {
      await api('/notes/trash/empty', { method: 'POST' });
      addToast('Trash emptied', 'success');
      refreshData();
    } catch (error) {
      addToast(error.message || 'Could not empty Trash', 'error');
    }
  };

  const selectedList = [...selectedIds];
  const canSelect = ['files', 'all', 'recent'].includes(currentView);
  const selectMode = selecting && canSelect;
  const ownNoteIds = notes
    .filter((note) => !normalizeFolderId(note.userId) || normalizeFolderId(note.userId) === String(user?._id || ''))
    .map((note) => String(note._id));
  const allOnPageSelected = ownNoteIds.length > 0 && ownNoteIds.every((id) => selectedIds.has(id));

  const toggleSelect = (id) => setSelectedIds((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const handleBulkMove = async (folderId) => {
    try {
      await api('/notes/bulk-move', { method: 'PUT', body: JSON.stringify({ noteIds: selectedList, folderId: folderId || null }) });
      addToast(`${selectedList.length} note${selectedList.length === 1 ? '' : 's'} moved`, 'success');
      refreshData();
      return true;
    } catch (error) {
      addToast(error.message || 'Could not move notes', 'error');
      return false;
    }
  };

  const handleBulkVisibility = async (isPublic) => {
    try {
      await api('/notes/bulk-visibility', { method: 'PUT', body: JSON.stringify({ noteIds: selectedList, isPublic }) });
      addToast(`${selectedList.length} note${selectedList.length === 1 ? '' : 's'} set to ${isPublic ? 'Public' : 'Private'}`, 'success');
      refreshData();
    } catch (error) {
      addToast(error.message || 'Could not change visibility', 'error');
    }
  };

  const handleBulkTrash = async () => {
    const ids = selectedList;
    try {
      await api('/notes/bulk-delete', { method: 'POST', body: JSON.stringify({ noteIds: ids }) });
      refreshData();
      addToast(`Moved ${ids.length} note${ids.length === 1 ? '' : 's'} to Trash`, 'success', {
        action: {
          label: 'Undo',
          onClick: async () => {
            // shortcut: one restore request per note (max 100 per page), add a bulk-restore route if pages grow.
            const results = await Promise.allSettled(ids.map((id) => api(`/notes/trash/restore/${id}`, { method: 'PUT' })));
            const failed = results.filter((result) => result.status === 'rejected').length;
            addToast(failed ? `${ids.length - failed} restored, ${failed} could not be restored` : 'Notes restored', failed ? 'error' : 'success');
            refreshData();
          },
        },
      });
    } catch (error) {
      addToast(error.message || 'Could not move notes to Trash', 'error');
    }
  };

  // Drag a file onto My Files to upload it into the open folder.
  const canDropUpload = currentView === 'files' || currentView === 'all';
  const dropFolderName = currentView === 'files' && currentFolderId ? currentFolderPath.at(-1)?.name || 'this folder' : 'My Files';
  const isFileDrag = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');
  const dropHandlers = canDropUpload ? {
    onDragOver: (event) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      setDropActive(true);
    },
    onDragLeave: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setDropActive(false);
    },
    onDrop: (event) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      setDropActive(false);
      readDroppedFiles(event.dataTransfer).then((files) => {
        if (files.length) openUpload(files);
      });
    },
  } : {};

  const showSort = currentView === 'all' || (currentView === 'files' && (Boolean(currentFolderId) || Boolean(searchQuery.trim())));

  const totalPages = Math.max(1, Math.ceil(notesTotal / pageSize));
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);
  const from = notesTotal === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, notesTotal);
  const showLocations = currentView !== 'files' || Boolean(currentFolderId) || currentView === 'all' || Boolean(searchQuery.trim());

  return (
    <Layout>
      <div className="app-with-sidebar myfiles-layout">
        <MyFilesSidebar
          currentView={currentView}
          onUpload={() => openUpload()}
          usedBytes={usedBytes}
          limitBytes={limitBytes}
          unmeasuredCount={unmeasuredCount}
          storageUnavailable={storageUnavailable}
          onNavigateView={() => {
            setPage(1);
            setSearchQuery('');
            setSearchInput('');
          }}
        />

        <main className="categories-main myfiles-main" {...dropHandlers}>
          {dropActive && (
            <div className="myfiles-drop-overlay" aria-hidden="true">
              <Upload size={28} />
              <span>Drop to upload to {dropFolderName}</span>
            </div>
          )}
          <div className="drive-files-header">
            <nav className="drive-breadcrumbs" aria-label="File hierarchy">
              <button type="button" onClick={() => navigateView('files')} className="drive-breadcrumb-link">My Files</button>
              {currentView === 'files' ? currentFolderPath.map((folder, index) => (
                <span className="drive-breadcrumb-part" key={folder._id}>
                  <span aria-hidden="true">›</span>
                  {index === currentFolderPath.length - 1 ? (
                    <span className="drive-breadcrumb-current" aria-current="page">{folder.name}</span>
                  ) : (
                    <button type="button" className="drive-breadcrumb-link" onClick={() => navigateView('files', folder._id)}>{folder.name}</button>
                  )}
                </span>
              )) : breadcrumbViewLabel && (
                <span className="drive-breadcrumb-part"><span aria-hidden="true">›</span><span className="drive-breadcrumb-current" aria-current="page">{breadcrumbViewLabel}</span></span>
              )}
            </nav>
            <h1 className="drive-files-title">{title}</h1>

            <div className="drive-files-toolbar">
              <div className="drive-search input-group">
                <label className="visually-hidden" htmlFor="myfiles-search">Search files and folders</label>
                <input
                  id="myfiles-search"
                  className="form-control"
                  type="search"
                  placeholder="Search files and folders"
                  value={searchInput}
                  onChange={(event) => {
                    setSearchInput(event.target.value);
                    if (!event.target.value) {
                      setSearchQuery('');
                      setPage(1);
                    }
                  }}
                  onKeyDown={(event) => event.key === 'Enter' && (event.preventDefault(), handleSearch())}
                />
                <button type="button" className="btn btn-edura" onClick={handleSearch}>Search</button>
              </div>
              <div className="drive-files-toolbar-actions">
                {(currentView === 'files' || currentView === 'all' || currentView === 'recent') && (
                  <button type="button" className="btn btn-sm btn-edura" onClick={() => openUpload()}>
                    <Upload size={16} aria-hidden="true" /> Upload
                  </button>
                )}
                {(currentView === 'files' || currentView === 'all') && (
                  <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setNewFolderOpen(true)}>
                    <FolderPlus size={16} aria-hidden="true" /> New folder
                  </button>
                )}
                {showSort && <SortBySelect sortBy={sort} onSortByChange={(value) => { setSort(value); setPage(1); }} options={SORT_CHOICES} />}
                {canSelect && notes.length > 0 && (
                  <button
                    type="button"
                    className={`btn btn-sm ${selectMode ? 'btn-edura' : 'btn-outline-secondary'}`}
                    aria-pressed={selectMode}
                    onClick={() => { setSelecting((value) => !value); setSelectedIds(new Set()); }}
                  >
                    {selectMode ? 'Done' : 'Select'}
                  </button>
                )}
                {(currentView === 'files' || currentView === 'all') && (
                  <button
                    type="button"
                    className={`btn btn-sm ${currentView === 'all' ? 'btn-edura' : 'btn-outline-secondary'}`}
                    onClick={() => navigateView(currentView === 'all' ? 'files' : 'all')}
                  >
                    {currentView === 'all' ? 'My Files' : 'All Notes'}
                  </button>
                )}
                {currentView === 'trash' && trashCount > 0 && (
                  <button type="button" className="btn btn-sm btn-outline-danger" onClick={handleEmptyTrash}>Empty Trash</button>
                )}
              </div>
            </div>

            {currentView === 'trash' && <p className="drive-view-hint">Items in Trash are permanently deleted after 30 days.</p>}
            {currentView === 'bookmarks' && (showingOffline || offlineRecords.length > 0) && (
              <p className={`drive-view-hint ${showingOffline ? 'drive-view-hint-offline' : ''}`} role="status">
                {showingOffline && <strong>Can&apos;t reach the server, so this list shows notes saved on this device. </strong>}
                {offlineRecords.length} {offlineRecords.length === 1 ? 'note' : 'notes'} saved on this device · {formatBytes(offlineBytes)}
              </p>
            )}
          </div>

          {isRootView && !welcomeDone && !hasNotes && !loading && !loadError && (
            <section className="welcome-card" aria-labelledby="welcome-card-title">
              <div className="welcome-card-head">
                <h2 id="welcome-card-title" className="welcome-card-title">Get started</h2>
                <button type="button" className="btn btn-sm btn-link welcome-card-dismiss" onClick={dismissWelcome}>Dismiss</button>
              </div>
              <ol className="welcome-steps">
                <li><button type="button" className="welcome-step-action" onClick={() => openUpload()}>Upload your first note</button><span>A PDF, an image or a Google Drive link.</span></li>
                <li><button type="button" className="welcome-step-action" onClick={() => setNewFolderOpen(true)}>Make a folder</button><span>Group notes by subject or semester.</span></li>
                <li><Link to="/community">Join a Community space</Link><span>Find notes other students shared, and share yours.</span></li>
              </ol>
            </section>
          )}

          {loading ? (
            <TableSkeleton headers={['Name', 'Owner', 'Date', 'File size', '']} label="Loading files…" />
          ) : loadError ? (
            <div className="drive-empty-state" role="alert">
              <p>Your files couldn't be loaded.</p>
              <span>{loadError}</span>
              <button type="button" className="btn btn-edura btn-sm mt-3" onClick={refreshData}>Try again</button>
            </div>
          ) : (matchingFolders.length > 0 || notes.length > 0) ? (
            <>
              <DriveFileTable
                folders={folders}
                folderRows={matchingFolders}
                notes={notes}
                currentUserId={user?._id}
                dateMode={currentView === 'recent' || sort === 'uploaded' ? 'uploaded' : currentView === 'trash' ? 'deleted' : 'modified'}
                showLocations={showLocations}
                bookmarkedIds={bookmarkedIds}
                onToggleBookmark={currentView === 'trash' ? undefined : toggleBookmark}
                offlineIds={offlineIds}
                offlineBusyIds={offlineBusyIds}
                onToggleOffline={currentView === 'bookmarks' ? toggleOffline : undefined}
                onOpenFolder={openFolder}
                onRenameFolder={folderActions.renameFolder}
                onMoveFolder={setMovingFolder}
                onDeleteFolder={folderActions.deleteFolder}
                selectable={selectMode}
                selectedIds={selectedIds}
                onToggleSelect={toggleSelect}
                onSoftDelete={currentView === 'trash' ? undefined : handleSoftDelete}
                trashMode={currentView === 'trash'}
                onRestore={handleRestore}
                onPurge={handlePurge}
              />
              {selectMode && (
                <div className="bulk-bar" role="region" aria-label="Actions for selected notes">
                  <label className="bulk-bar-all">
                    <input
                      type="checkbox"
                      className="form-check-input"
                      checked={allOnPageSelected}
                      onChange={() => setSelectedIds(allOnPageSelected ? new Set() : new Set(ownNoteIds))}
                    />
                    <span>{selectedIds.size ? `${selectedIds.size} selected` : 'Select all on this page'}</span>
                  </label>
                  <div className="bulk-bar-actions">
                    <button type="button" className="btn btn-sm btn-outline-primary" disabled={!selectedIds.size} onClick={() => setMoveNotesOpen(true)}>Move</button>
                    <button type="button" className="btn btn-sm btn-outline-secondary" disabled={!selectedIds.size} onClick={() => handleBulkVisibility(true)}>Make public</button>
                    <button type="button" className="btn btn-sm btn-outline-secondary" disabled={!selectedIds.size} onClick={() => handleBulkVisibility(false)}>Make private</button>
                    <button type="button" className="btn btn-sm btn-outline-danger" disabled={!selectedIds.size} onClick={handleBulkTrash}>Move to Trash</button>
                  </div>
                </div>
              )}
              {notesTotal > 0 && (
                <div className="drive-pagination">
                  <span className="small text-muted">Showing {from}–{to} of {notesTotal}</span>
                  <div className="d-flex align-items-center gap-2">
                    <label htmlFor="myfiles-page-size" className="visually-hidden">Files per page</label>
                    <select id="myfiles-page-size" className="form-select form-select-sm" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}>
                      {PAGE_SIZES.map((size) => <option key={size} value={size}>{size} per page</option>)}
                    </select>
                    <button type="button" className="btn btn-sm btn-outline-secondary" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button>
                    <span className="small text-nowrap">{page} / {totalPages}</span>
                    <button type="button" className="btn btn-sm btn-outline-secondary" disabled={page >= totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}>Next</button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="drive-empty-state">
              {searchQuery.trim() ? (
                <><p>No files or folders match “{searchQuery.trim()}”.</p><span>Try another search or clear the search box.</span></>
              ) : currentView === 'recent' ? (
                <><p>No recent files yet.</p><span>Uploaded notes will appear here, newest first.</span></>
              ) : currentView === 'bookmarks' ? (
                <><p>No bookmarked notes yet.</p><span>Use the star on a note to save it here.</span></>
              ) : currentView === 'trash' ? (
                <><p>Trash is empty.</p><span>Deleted notes stay here for up to 30 days.</span></>
              ) : currentFolderId ? (
                <><p>This folder is empty.</p><span>Create a folder, upload a note, or drag a file here.</span><button type="button" className="btn btn-edura btn-sm mt-3" onClick={() => openUpload()}>Upload</button></>
              ) : (
                <><p>No files yet.</p><span>Upload a note or create a folder to get started.</span><button type="button" className="btn btn-edura btn-sm mt-3" onClick={() => openUpload()}>Upload</button></>
              )}
            </div>
          )}
        </main>
      </div>

      <UploadNoteModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        folders={folders}
        initialFolderId={currentView === 'files' && currentFolderId ? currentFolderId : ''}
        initialFiles={uploadFiles}
        atStorageLimit={usedBytes != null && limitBytes != null && usedBytes >= limitBytes}
        storageLeftBytes={usedBytes != null && limitBytes != null ? Math.max(0, limitBytes - usedBytes) : null}
        onUploaded={() => { setPage(1); refreshData(); }}
        onFoldersChanged={refreshData}
      />
      <NewFolderModal open={newFolderOpen} onClose={() => setNewFolderOpen(false)} onCreate={folderActions.createFolder} />
      <FolderMoveModal
        folders={folders}
        folder={movingFolder}
        onClose={() => setMovingFolder(null)}
        onMove={folderActions.moveFolder}
        rootFolderId={folderActions.rootFolderId}
        uncategorizedFolderId={folderActions.uncategorizedFolderId}
      />
      <NotesMoveModal
        open={moveNotesOpen}
        count={selectedIds.size}
        folders={folders}
        uncategorizedFolderId={folderActions.uncategorizedFolderId}
        onClose={() => setMoveNotesOpen(false)}
        onMove={handleBulkMove}
      />
    </Layout>
  );
}
