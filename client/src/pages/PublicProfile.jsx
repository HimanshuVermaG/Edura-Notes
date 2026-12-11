import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Award, ChevronRight, FileText, Folder, FolderOpen, Globe, Search, Star } from 'lucide-react';
import Layout from '../components/Layout';
import WorkspaceSidebar from '../components/WorkspaceSidebar';
import SortBySelect from '../components/SortBySelect';
import ProfileStats, { prefetchProfileStats } from '../components/ProfileStats';
import { useAuth } from '../context/AuthContext';
import useBookmarks from '../hooks/useBookmarks';
import { api } from '../api/client';
import { useSeo } from '../utils/seo';
import { formatBytes } from '../utils/storage';
import { getFolderPath } from '../utils/folderTree';
import { openIntentProps, shouldPrefetch } from '../utils/notePrefetch';
import { buildPublicProfileFiles, selectPublicProfileFiles } from '../utils/publicProfileFiles';

function dateLabel(value) {
  const date = value && new Date(value);
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
}

// Key the workspace by owner to reset local filters before another profile renders.
export default function PublicProfile() {
  const { userId } = useParams();
  return <ProfileWorkspace key={userId} userId={userId} />;
}

function ProfileWorkspace({ userId }) {
  const { user: visitor } = useAuth();
  const { bookmarkedIds, toggleBookmark } = useBookmarks(visitor?._id);
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState('name');
  const all = params.get('view') === 'all';
  const folderId = all ? null : params.get('folderId');
  const owner = data?.user;
  const model = useMemo(() => buildPublicProfileFiles(data?.folders || [], data?.notes || []), [data]);
  const files = useMemo(() => selectPublicProfileFiles(model, { folderId, all, query, sortBy }), [model, folderId, all, query, sortBy]);
  useSeo({ title: owner ? `${owner.name}'s Public Profile` : 'Public Profile', description: owner?.bio || 'Browse shared public notes.', canonicalPath: `/profile/${userId}`, image: owner?.picture, noindex: !owner });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    prefetchProfileStats(userId);
    api(`/public/profile/${encodeURIComponent(userId)}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message || 'Unable to load this profile.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [userId, attempt]);

  useEffect(() => { setQuery(''); }, [folderId, all]);
  useEffect(() => {
    if (!loading && data && folderId && !model.folders.some((folder) => folder._id === folderId)) {
      const next = new URLSearchParams(params);
      next.delete('folderId');
      next.delete('view');
      setParams(next, { replace: true });
    }
  }, [loading, data, folderId, model, params, setParams]);

  function navigate(id = null, viewAll = false) {
    const next = new URLSearchParams(params);
    next.delete('folderId');
    next.delete('view');
    if (id) next.set('folderId', id);
    if (viewAll) next.set('view', 'all');
    setQuery('');
    setParams(next);
  }

  const socialLinks = Object.entries(owner?.socialLinks || {}).filter(([, url]) => typeof url === 'string' && /^https?:\/\//i.test(url));
  const initials = (owner?.name || '?').trim().split(/\s+/).slice(0, 2).map((name) => name[0]).join('').toUpperCase();
  return (
    <Layout>
      <div className="app-with-sidebar myfiles-layout public-profile-workspace">
        <WorkspaceSidebar ariaLabel="Public profile workspace navigation">
          <p className="public-profile-section-label">{owner?.name || 'Public profile'}</p>
          <nav className="workspace-sidebar-nav workspace-sidebar-feature-nav" aria-label="Public profile views">
            <button type="button" className={`workspace-sidebar-link ${!all ? 'selected' : ''}`} aria-current={!all ? 'page' : undefined} onClick={() => navigate()}><FolderOpen size={19} aria-hidden="true" /><span>Public Files</span></button>
            <button type="button" className={`workspace-sidebar-link ${all ? 'selected' : ''}`} aria-current={all ? 'page' : undefined} onClick={() => navigate(null, true)}><FileText size={19} aria-hidden="true" /><span>All Notes</span></button>
          </nav>
        </WorkspaceSidebar>
        <section className="categories-main myfiles-main public-profile-main" aria-label="Public profile files">
          {loading ? <div className="drive-empty-state" role="status">Loading public profile…</div> : error ? (
            <div className="drive-empty-state" role="alert"><h1>Profile unavailable</h1><p>{error}</p><button type="button" className="btn btn-primary" onClick={() => setAttempt((value) => value + 1)}>Retry</button></div>
          ) : !owner ? <div className="drive-empty-state"><h1>Profile not found</h1><p>This public profile is unavailable.</p></div> : <>
            <header className="public-profile-header">
              {owner.picture ? <img className="public-profile-avatar" src={owner.picture} alt="" referrerPolicy="no-referrer" /> : <span className="public-profile-avatar" aria-hidden="true">{initials}</span>}
              <div className="public-profile-identity">
                <h1>{owner.name}</h1>
                <p className="public-profile-count">{model.notes.length} public {model.notes.length === 1 ? 'note' : 'notes'}</p>
                {owner.bio && <p className="public-profile-bio">{owner.bio}</p>}
                {!!owner.badges?.length && <ul className="public-profile-badges" aria-label="Earned badges">{owner.badges.map((badge) => <li key={badge.id}><Award size={15} aria-hidden="true" />{badge.name}</li>)}</ul>}
                {!!socialLinks.length && <nav className="public-profile-social" aria-label="Profile social links">{socialLinks.map(([label, url]) => <a key={label} href={url} target="_blank" rel="noopener noreferrer"><Globe size={14} aria-hidden="true" />{label === 'twitter' ? 'X / Twitter' : label === 'linkedin' ? 'LinkedIn' : label === 'github' ? 'GitHub' : label === 'website' ? 'Website' : label}</a>)}</nav>}
              </div>
            </header>
            <ProfileStats userId={userId} />
            <nav className="drive-breadcrumbs public-profile-breadcrumbs" aria-label="Folder breadcrumb">
              <button type="button" className="drive-breadcrumb-link" onClick={() => navigate()} aria-current={!all && !folderId ? 'page' : undefined}>Public Files</button>
              {all ? <><ChevronRight size={17} aria-hidden="true" /><span aria-current="page">All Notes</span></> : files.path.map((folder, index) => <span className="drive-breadcrumb-part" key={folder._id}><ChevronRight size={17} aria-hidden="true" /><button type="button" className="drive-breadcrumb-link" aria-current={index === files.path.length - 1 ? 'page' : undefined} onClick={() => navigate(folder._id)}>{folder.name}</button></span>)}
            </nav>
            <div className="drive-files-toolbar">
              <div className="input-group drive-search"><span className="input-group-text"><Search size={18} aria-hidden="true" /></span><input className="form-control" type="search" aria-label="Search all public notes" placeholder="Search all public notes" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
              <SortBySelect sortBy={sortBy} onSortByChange={setSortBy} />
            </div>
            {query.trim() && <p className="public-profile-count" role="status">{files.notes.length} results across all public folders</p>}
            <div className="drive-file-table-wrap" tabIndex={0} role="region" aria-label="Public files table">
              <table className="drive-file-table public-profile-table">
                <thead><tr><th scope="col">Name</th><th scope="col">Owner</th><th scope="col">Date modified</th><th scope="col">Size</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
                <tbody>
                  {files.folders.map((folder) => <tr key={`folder-${folder._id}`} className="drive-file-row drive-folder-row"><td><button type="button" className="drive-file-name-button" onClick={() => navigate(folder._id)}><Folder size={20} aria-hidden="true" /><span className="drive-file-name-copy"><span className="drive-file-name">{folder.name}</span></span></button></td><td>{owner.name}</td><td>{dateLabel(folder.updatedAt || folder.createdAt)}</td><td>—</td><td /></tr>)}
                  {files.notes.map((note) => {
                    const title = note.title || note.originalName || 'Untitled note';
                    const saved = bookmarkedIds.has(String(note._id));
                    const target = `/view/note/${note._id}`;
                    const openIntent = shouldPrefetch(note) ? openIntentProps(`/public/notes/${note._id}/file`) : {};
                    const location = getFolderPath(model.folders, note.folderId).map((folder) => folder.name).join(' / ');
                    const community = [note.communitySpaceId?.name, note.communityTopic].filter(Boolean).join(' / ');
                    return <tr key={`note-${note._id}`} className="drive-file-row"><td><Link className="drive-file-name-button" to={target} {...openIntent}><FileText size={20} aria-hidden="true" /><span className="drive-file-name-copy"><span className="drive-file-name">{title}</span>{note.description && <small title={note.description}>{note.description}</small>}{community && <small>{community}</small>}{files.showPaths && <small className="drive-file-location">{location}</small>}</span></Link></td><td>{owner.name}</td><td>{dateLabel(note.updatedAt || note.createdAt)}</td><td>{Number.isFinite(note.size) ? formatBytes(note.size) : '—'}</td><td><div className="drive-file-actions"><button type="button" className={`drive-file-action ${saved ? 'bookmarked' : ''}`} aria-label={`${saved ? 'Remove bookmark from' : 'Bookmark'} ${title}`} aria-pressed={saved} onClick={() => toggleBookmark(String(note._id))}><Star size={18} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" /></button><Link className="public-profile-open" to={target} aria-label={`Open ${title}`} {...openIntent}>Open</Link></div></td></tr>;
                  })}
                </tbody>
              </table>
              {!files.folders.length && !files.notes.length && <div className="drive-empty-state"><h2>{query.trim() ? 'No matching notes' : 'No public notes here yet'}</h2><p>{query.trim() ? 'Try another title, description, or filename.' : 'Only publicly available notes appear in this workspace.'}</p>{query && <button type="button" className="btn btn-outline-primary" onClick={() => setQuery('')}>Clear search</button>}</div>}
            </div>
          </>}
        </section>
      </div>
    </Layout>
  );
}
