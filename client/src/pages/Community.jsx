import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

import GateHomepageGrid from '../components/community/GateHomepageGrid';
import GateCommunityDetail from '../components/community/GateCommunityDetail';
import CommunitySidebar from '../components/community/CommunitySidebar';
import ContributeModal from '../components/community/ContributeModal';
import SecureNoteModal from '../components/community/SecureNoteModal';
import GateHomepageSkeleton from '../components/community/GateHomepageSkeleton';
import Layout from '../components/Layout';
import useBookmarks from '../hooks/useBookmarks';
import { useSeo } from '../utils/seo';
import { COMMUNITY_PAGE_SIZE, COMMUNITY_SEARCH_MIN_LENGTH, communityFeedUrl, updateCommunitySearchParams } from '../utils/communityFeed';
import CommunityNoteSearch from '../components/community/CommunityNoteSearch';

export default function Community() {
  useSeo({
    title: 'Community',
    description: 'Browse subject-based community spaces, discover shared notes, and connect with contributors.',
    canonicalPath: '/community',
  });

  const { user } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [spaces, setSpaces] = useState([]);
  const [topContributors, setTopContributors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [summaryError, setSummaryError] = useState('');
  const [feed, setFeed] = useState({ notes: [], page: 1, total: 0, totalPages: 0 });
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState('');
  const [feedRefreshKey, setFeedRefreshKey] = useState(0);
  // Topic list order; kept while switching topics, like the sort in My Files.
  const [sort, setSort] = useState('newest');
  const [selectedNote, setSelectedNote] = useState(null);

  const spaceId = searchParams.get('space');
  const noteId = searchParams.get('note');
  const requestedPage = Number.parseInt(searchParams.get('page') || '1', 10);
  const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const selectedSubject = useMemo(
    () => spaces.find((space) => space.id === spaceId) || null,
    [spaces, spaceId],
  );
  const defaultTopic = selectedSubject?.topics?.find((topic) => topic.count > 0)?.title
    || selectedSubject?.topics?.[0]?.title
    || 'Other';
  const activeTopic = searchParams.get('topic') || defaultTopic;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [collection, setCollection] = useState('all');
  const [contributeModalOpen, setContributeModalOpen] = useState(false);
  const [joinedSpaces, setJoinedSpaces] = useState([]);
  const { bookmarkIds: bookmarks, toggleBookmark } = useBookmarks(user?._id);
  const joinedSpacesKey = user ? `cp_joined_spaces_${user._id}` : 'cp_joined_spaces';

  useEffect(() => {
    try {
      const storedJoined = localStorage.getItem(joinedSpacesKey);
      setJoinedSpaces(storedJoined ? JSON.parse(storedJoined) : []);
    } catch (error) {
      console.error('Could not read joined Community spaces:', error);
      setJoinedSpaces([]);
    }
  }, [joinedSpacesKey]);

  const fetchSpaces = useCallback(async ({ showLoading = true } = {}) => {
    if (showLoading) setLoading(true);
    setSummaryError('');
    try {
      const [spacesData, contributorsData] = await Promise.all([
        api('/community-spaces'),
        api('/community-spaces/top-contributors').catch(() => []),
      ]);
      const safeSpaces = Array.isArray(spacesData) ? spacesData : [];
      setSpaces(safeSpaces);
      setTopContributors(Array.isArray(contributorsData) ? contributorsData : []);
      const actualJoined = safeSpaces.filter((space) => space.isJoined).map((space) => space.id);
      setJoinedSpaces(actualJoined);
      localStorage.setItem(joinedSpacesKey, JSON.stringify(actualJoined));
    } catch (error) {
      console.error(error);
      setSummaryError(error.message || 'Failed to load Community spaces.');
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [joinedSpacesKey]);

  useEffect(() => {
    fetchSpaces();
  }, [fetchSpaces]);

  useEffect(() => {
    if (!selectedSubject) {
      setFeed({ notes: [], page: 1, total: 0, totalPages: 0 });
      return undefined;
    }
    let active = true;
    setFeedLoading(true);
    setFeedError('');
    api(communityFeedUrl(selectedSubject.id, activeTopic, page, COMMUNITY_PAGE_SIZE, sort))
      .then((data) => {
        if (!active) return;
        setFeed(data);
        // If the count changed while the user was browsing, normalize stale URLs.
        const lastPage = data.totalPages || 1;
        if (page > lastPage) {
          setSearchParams((current) => updateCommunitySearchParams(current, { page: lastPage }), { replace: true });
        }
      })
      .catch((error) => {
        if (!active) return;
        setFeedError(error.message || 'Failed to load notes for this topic.');
        setFeed({ notes: [], page, total: 0, totalPages: 0 });
      })
      .finally(() => {
        if (active) setFeedLoading(false);
      });
    return () => { active = false; };
  }, [selectedSubject?.id, activeTopic, page, sort, feedRefreshKey]);

  useEffect(() => {
    if (!noteId) {
      setSelectedNote(null);
      return undefined;
    }
    let active = true;
    api(`/community-spaces/notes/${noteId}`)
      .then((note) => { if (active) setSelectedNote(note); })
      .catch((error) => {
        if (!active) return;
        console.error('Could not open Community note:', error);
        addToast(error.status === 404 ? 'This note is no longer available.' : (error.message || "This note couldn't be opened."), 'error');
        setSelectedNote(null);
        setSearchParams((current) => updateCommunitySearchParams(current, { clearNote: true }), { replace: true });
      });
    return () => { active = false; };
  }, [noteId, setSearchParams, addToast]);

  const refreshCommunity = useCallback(async () => {
    await fetchSpaces({ showLoading: false });
    setFeedRefreshKey((key) => key + 1);
  }, [fetchSpaces]);

  const toggleJoinSpace = useCallback(async (targetSpaceId) => {
    if (!user) {
      // Joining needs an account: send guests to sign in, then back here.
      navigate('/signin', { state: { from: { pathname: `${location.pathname}${location.search}` } } });
      return;
    }
    const currentlyJoined = joinedSpaces.includes(targetSpaceId);
    const nextJoined = currentlyJoined
      ? joinedSpaces.filter((id) => id !== targetSpaceId)
      : [...joinedSpaces, targetSpaceId];
    const previousSpaces = spaces;
    setJoinedSpaces(nextJoined);
    setSpaces((items) => items.map((space) => space.id === targetSpaceId
      ? { ...space, isJoined: !currentlyJoined, membersCount: Math.max(0, space.membersCount + (currentlyJoined ? -1 : 1)) }
      : space));
    localStorage.setItem(joinedSpacesKey, JSON.stringify(nextJoined));

    try {
      const result = await api(`/community-spaces/${targetSpaceId}/toggle-join`, { method: 'POST' });
      setSpaces((items) => items.map((space) => space.id === targetSpaceId
        ? { ...space, isJoined: result.isJoined, membersCount: result.membersCount }
        : space));
      setJoinedSpaces((items) => {
        const updated = result.isJoined
          ? [...new Set([...items, targetSpaceId])]
          : items.filter((id) => id !== targetSpaceId);
        localStorage.setItem(joinedSpacesKey, JSON.stringify(updated));
        return updated;
      });
    } catch (error) {
      console.error('Could not update Community membership:', error);
      addToast(error.message || "Couldn't update your membership. Try again.", 'error');
      setSpaces(previousSpaces);
      setJoinedSpaces(joinedSpaces);
      localStorage.setItem(joinedSpacesKey, JSON.stringify(joinedSpaces));
    }
  }, [joinedSpaces, joinedSpacesKey, spaces, user, navigate, location.pathname, location.search, addToast]);

  const updateUrl = useCallback((updates) => {
    setSearchParams((current) => updateCommunitySearchParams(current, updates));
  }, [setSearchParams]);

  const handleSelectSpace = (space) => {
    const firstTopic = space.topics?.find((topic) => topic.count > 0)?.title || space.topics?.[0]?.title || 'Other';
    updateUrl({ space: space.id, topic: firstTopic });
  };

  const handleSelectTopic = (topic) => updateUrl({ topic });

  const handlePageChange = useCallback((nextPage) => updateUrl({ page: nextPage }), [updateUrl]);
  const handleSortChange = useCallback((nextSort) => {
    setSort(nextSort);
    if (page !== 1) updateUrl({ page: 1 });
  }, [page, updateUrl]);

  const handleSelectNote = useCallback((note) => {
    setSelectedNote(note);
    updateUrl({ note: note._id || note.id });
  }, [updateUrl]);

  const handleCloseNote = () => {
    setSelectedNote(null);
    updateUrl({ clearNote: true });
  };

  const handleBackToGrid = () => {
    updateUrl({ back: true });
    setSearchQuery('');
  };

  const handleSelectCollection = useCallback((nextCollection) => {
    setCollection(nextCollection);
    setSelectedCategory('All');
  }, []);

  const handleSelectCategory = useCallback((category) => {
    setCollection('all');
    setSelectedCategory(category);
  }, []);

  const resetBrowseFilters = useCallback(() => {
    setSearchQuery('');
    setCollection('all');
    setSelectedCategory('All');
  }, []);

  const notesCountBySpace = useMemo(() => Object.fromEntries(spaces.map((space) => [
    space.id,
    (space.topics || []).reduce((sum, topic) => sum + (topic.count || 0), 0),
  ])), [spaces]);

  return (
    <Layout>
      <div className="app-with-sidebar myfiles-layout community-layout">
        <CommunitySidebar
          mode={selectedSubject ? 'space' : 'browse'}
          spaces={spaces}
          joinedSpaces={joinedSpaces}
          collection={collection}
          onSelectCollection={handleSelectCollection}
          selectedCategory={selectedCategory}
          onSelectCategory={handleSelectCategory}
          space={selectedSubject}
          topic={activeTopic}
          onSelectTopic={handleSelectTopic}
          onBack={handleBackToGrid}
        />
        <main className="categories-main myfiles-main community-main">
          {loading ? (
            <GateHomepageSkeleton />
          ) : !selectedSubject ? (
            <>
              {summaryError && (
                <div className="alert alert-danger d-flex align-items-center justify-content-between gap-3" role="alert">
                  <span>{summaryError}</span>
                  <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => fetchSpaces()}>Retry</button>
                </div>
              )}
              <GateHomepageGrid
                spaces={spaces}
                topContributors={topContributors}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                collection={collection}
                selectedCategory={selectedCategory}
                onResetFilters={resetBrowseFilters}
                onSelectSpace={handleSelectSpace}
                joinedSpaces={joinedSpaces}
                toggleJoinSpace={toggleJoinSpace}
                notesCountBySpace={notesCountBySpace}
                noteResults={searchQuery.trim().length >= COMMUNITY_SEARCH_MIN_LENGTH && (
                  <CommunityNoteSearch
                    query={searchQuery}
                    showSpace
                    bookmarks={bookmarks}
                    toggleBookmark={toggleBookmark}
                    handleSelectNote={handleSelectNote}
                    currentUser={user}
                  />
                )}
              />
            </>
          ) : (
            <GateCommunityDetail
              space={selectedSubject}
              spaces={spaces}
              onBack={handleBackToGrid}
              isJoined={joinedSpaces.includes(selectedSubject.id)}
              toggleJoinSpace={toggleJoinSpace}
              onContribute={() => user && setContributeModalOpen(true)}
              bookmarks={bookmarks}
              toggleBookmark={toggleBookmark}
              handleSelectNote={handleSelectNote}
              currentUser={user}
              topic={activeTopic}
              notes={feed.notes || []}
              page={page}
              totalPages={feed.totalPages || 0}
              totalNotes={feed.total || 0}
              loading={feedLoading}
              error={feedError}
              onPageChange={handlePageChange}
              onRefresh={refreshCommunity}
              sort={sort}
              onSortChange={handleSortChange}
            />
          )}
        </main>
      </div>

      <ContributeModal
        isOpen={contributeModalOpen}
        onClose={() => setContributeModalOpen(false)}
        selectedSubject={selectedSubject}
        onContributed={refreshCommunity}
      />

      <SecureNoteModal
        isOpen={Boolean(noteId && selectedNote)}
        onClose={handleCloseNote}
        note={selectedNote}
      />
    </Layout>
  );
}
