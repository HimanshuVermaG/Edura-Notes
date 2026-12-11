import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Layout from '../components/Layout';
import MyFilesSidebar from '../components/MyFilesSidebar';
import DriveFileTable from '../components/DriveFileTable';
import TableSkeleton from '../components/TableSkeleton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { loadErrorMessage } from '../utils/loadError';
import { api } from '../api/client';
import useBookmarks from '../hooks/useBookmarks';
import { getFolderPath, normalizeFolderId } from '../utils/folderTree';
import { useSeo } from '../utils/seo';

const PAGE_SIZES = [10, 20, 50, 100];
const BOOKMARK_BATCH_SIZE = 100;
const VALID_VIEWS = new Set(['all', 'recent', 'bookmarks', 'trash']);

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
  const loadSequence = useRef(0);
  const { bookmarkIds, bookmarkedIds, toggleBookmark } = useBookmarks(user?._id);
  const bookmarkKey = currentView === 'bookmarks' ? bookmarkIds.join(',') : '';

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
    if (search && !['bookmarks', 'trash'].includes(currentView)) params.set('search', search);
    else if (currentView === 'files' && currentFolderId) params.set('folderId', currentFolderId);
    else if (!['all', 'recent'].includes(currentView) && !(currentView === 'files' && search)) return null;
    if (currentView === 'bookmarks' || currentView === 'trash') return null;
    return `/notes?${params.toString()}`;
  }, [currentView, currentFolderId, searchQuery, page, pageSize]);

  const refreshData = useCallback(() => setRefreshVersion((value) => value + 1), []);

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
            const notesResponse = await api(notesUrl);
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
  }, [currentView, currentFolderId, notesUrl, bookmarkKey, bookmarkIds, searchQuery, page, pageSize, refreshVersion]);

  useEffect(() => {
    if (loading || !currentFolderId || folders.some((folder) => String(folder._id) === currentFolderId)) return;
    navigateView('files');
  }, [folders, currentFolderId, loading, navigateView]);

  const handleSearch = () => {
    setPage(1);
    setSearchQuery(searchInput.trim());
  };

  const currentFolderPath = getFolderPath(folders, currentFolderId);
  const matchingFolders = useMemo(() => {
    if (!['files', 'all'].includes(currentView)) return [];
    const search = searchQuery.trim().toLocaleLowerCase();
    let visibleFolders;
    if (search) {
      visibleFolders = folders.filter((folder) => folder.name?.toLocaleLowerCase().includes(search));
    } else if (currentView === 'files' && currentFolderId) {
      visibleFolders = folders.filter((folder) => normalizeFolderId(folder.parentId) === currentFolderId);
    } else {
      visibleFolders = folders.filter((folder) => !normalizeFolderId(folder.parentId));
    }
    const systemOrder = { root: 0, uncategorized: 1 };
    return visibleFolders.sort((left, right) => (
      (systemOrder[left.systemType] ?? 2) - (systemOrder[right.systemType] ?? 2)
      || (left.name || '').localeCompare(right.name || '', undefined, { sensitivity: 'base' })
    ));
  }, [folders, currentView, currentFolderId, searchQuery]);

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

  const managePath = currentView === 'files' && currentFolderId
    ? `/manage?folderId=${encodeURIComponent(currentFolderId)}`
    : currentView === 'all'
      ? '/manage?view=all'
      : '/manage';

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
          currentFolderId={currentFolderId}
          managePath={managePath}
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

        <main className="categories-main myfiles-main">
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
          </div>

          {isRootView && !welcomeDone && !hasNotes && !loading && !loadError && (
            <section className="welcome-card" aria-labelledby="welcome-card-title">
              <div className="welcome-card-head">
                <h2 id="welcome-card-title" className="welcome-card-title">Get started</h2>
                <button type="button" className="btn btn-sm btn-link welcome-card-dismiss" onClick={dismissWelcome}>Dismiss</button>
              </div>
              <ol className="welcome-steps">
                <li><Link to={managePath}>Upload your first note</Link><span>A PDF, an image or a Google Drive link.</span></li>
                <li><Link to={managePath}>Make a folder</Link><span>Group notes by subject or semester.</span></li>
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
                dateMode={currentView === 'recent' ? 'uploaded' : currentView === 'trash' ? 'deleted' : 'modified'}
                showLocations={showLocations}
                bookmarkedIds={bookmarkedIds}
                onToggleBookmark={currentView === 'trash' ? undefined : toggleBookmark}
                onOpenFolder={(folderId) => navigateView('files', folderId)}
                onSoftDelete={currentView === 'trash' ? undefined : handleSoftDelete}
                trashMode={currentView === 'trash'}
                onRestore={handleRestore}
                onPurge={handlePurge}
              />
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
                <><p>This folder is empty.</p><span>Create a folder or upload a note.</span><Link to={managePath} className="btn btn-edura btn-sm mt-3">Upload</Link></>
              ) : (
                <><p>Your Root and Uncategorized folders are ready.</p><span>Open either folder to browse its contents, or upload a note.</span><Link to={managePath} className="btn btn-edura btn-sm mt-3">Upload</Link></>
              )}
            </div>
          )}
        </main>
      </div>
    </Layout>
  );
}
