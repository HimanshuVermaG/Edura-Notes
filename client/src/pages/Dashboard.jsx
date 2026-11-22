import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import FolderNavigatorSidebar from '../components/FolderNavigatorSidebar';
import NoteCard from '../components/NoteCard';
import { getFolderPath, normalizeFolderId } from '../utils/folderTree';
import { useSeo } from '../utils/seo';

const NOTES_PER_PAGE = 100;

export default function Dashboard() {
  useSeo({ title: 'My Files', canonicalPath: '/dashboard', noindex: true });
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentFolderId = searchParams.get('folderId');
  const allNotesView = searchParams.get('view') === 'all';
  const [folders, setFolders] = useState([]);
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const loadDataSeqRef = useRef(0);

  const navigateFolder = useCallback((folderId, options = {}) => {
    const next = new URLSearchParams(searchParams);
    next.delete('folderId');
    next.delete('view');
    if (options.viewAll) next.set('view', 'all');
    else if (folderId) next.set('folderId', String(folderId));
    setSearchParams(next);
    if (options.clearSearch) {
      setSearchQuery('');
      setSearchInput('');
    }
  }, [searchParams, setSearchParams]);

  const notesUrl = useMemo(() => {
    const params = new URLSearchParams({ page: '1', limit: String(NOTES_PER_PAGE) });
    const search = searchQuery.trim();
    if (search) params.set('search', search);
    else if (currentFolderId) params.set('folderId', currentFolderId);
    else if (!allNotesView) return null;
    return `/notes?${params.toString()}`;
  }, [currentFolderId, allNotesView, searchQuery]);

  const loadData = useCallback(async () => {
    const seq = ++loadDataSeqRef.current;
    setLoading(true);
    try {
      // GET /folders initializes the reserved Root and Uncategorized folders
      // and moves legacy data before the notes query is issued.
      const foldersRes = await api('/folders');
      if (loadDataSeqRef.current !== seq) return;
      setFolders(foldersRes);
      const notesRes = notesUrl ? await api(notesUrl) : { notes: [] };
      if (loadDataSeqRef.current !== seq) return;
      setNotes(Array.isArray(notesRes) ? notesRes : notesRes?.notes ?? []);
    } catch {
      if (loadDataSeqRef.current !== seq) return;
      setFolders([]);
      setNotes([]);
    } finally {
      if (loadDataSeqRef.current === seq) setLoading(false);
    }
  }, [notesUrl]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (loading || !currentFolderId || folders.some((folder) => String(folder._id) === currentFolderId)) return;
    navigateFolder(null);
  }, [folders, currentFolderId, loading, navigateFolder]);

  const handleSearch = () => setSearchQuery(searchInput.trim());
  const currentFolder = folders.find((folder) => String(folder._id) === currentFolderId);
  const currentFolderPath = getFolderPath(folders, currentFolderId);
  const heading = searchQuery.trim()
    ? 'Search results'
    : allNotesView
      ? 'All Notes'
      : currentFolder?.name || 'My Files';
  const managePath = currentFolderId
    ? `/manage?folderId=${encodeURIComponent(currentFolderId)}`
    : allNotesView
      ? '/manage?view=all'
      : '/manage';
  const noteFolderLabel = (note) => {
    const folderId = normalizeFolderId(note.folderId);
    return folderId
      ? getFolderPath(folders, folderId).map((folder) => folder.name).join(' / ')
      : 'Uncategorized';
  };

  return (
    <Layout>
      <h1 className="edura-section-title">Welcome, {user?.name}</h1>
      <p className="edura-section-subtitle mb-4">Browse your folders and notes. New folders live inside Root; unfiled uploads go to Uncategorized.</p>

      <div className="mb-4 search-bar-wrap">
        <label htmlFor="dashboard-search" className="form-label visually-hidden">Search folders and notes</label>
        <div className="search-bar input-group" style={{ maxWidth: 400 }}>
          <input
            id="dashboard-search"
            type="search"
            className="form-control edura-form search-bar-input"
            placeholder="Search folders and notes..."
            value={searchInput}
            onChange={(event) => {
              setSearchInput(event.target.value);
              if (!event.target.value) setSearchQuery('');
            }}
            onKeyDown={(event) => event.key === 'Enter' && (event.preventDefault(), handleSearch())}
            aria-label="Search folders and notes"
          />
          <button type="button" className="btn btn-edura search-bar-btn" onClick={handleSearch} aria-label="Search">Search</button>
        </div>
      </div>

      <div className="app-with-sidebar">
        <FolderNavigatorSidebar
          folders={folders}
          currentFolderId={currentFolderId}
          allNotesView={allNotesView}
          searchQuery={searchQuery}
          onNavigate={navigateFolder}
        />

        <main className="categories-main">
          <div className="d-flex justify-content-between align-items-center mb-4">
            <div>
              <h2 className="h5 mb-0">{heading}</h2>
              {currentFolderPath.length > 1 && !searchQuery.trim() && !allNotesView && (
                <p className="small text-muted mb-0">{currentFolderPath.map((folder) => folder.name).join(' / ')}</p>
              )}
            </div>
            <Link to={managePath} className="btn btn-edura btn-sm">Manage &amp; Upload</Link>
          </div>

          {loading ? (
            <div className="text-center py-5">
              <div className="spinner-border text-primary" role="status"><span className="visually-hidden">Loading...</span></div>
            </div>
          ) : notes.length > 0 ? (
            <div className="row g-3">
              {notes.map((note) => (
                <div key={note._id} className="col-md-6 col-lg-4">
                  <NoteCard
                    note={note}
                    onDeleted={loadData}
                    folderName={searchQuery.trim() || allNotesView ? noteFolderLabel(note) : null}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="edura-card p-5 text-center text-muted">
              {searchQuery.trim() ? (
                <>
                  <p className="mb-2">No notes match “{searchQuery.trim()}”</p>
                  <p className="small mb-0">Check the folder list for matching folder names, or try another search.</p>
                </>
              ) : (
                <>
                  <p className="mb-2">{currentFolderId ? 'This folder has no notes yet.' : 'Choose Root or Uncategorized to browse your files.'}</p>
                  <p className="small mb-0">Create folders and upload files from Manage &amp; Upload.</p>
                  <Link to={managePath} className="btn btn-edura mt-3">Open Manage &amp; Upload</Link>
                </>
              )}
            </div>
          )}
        </main>
      </div>
    </Layout>
  );
}
