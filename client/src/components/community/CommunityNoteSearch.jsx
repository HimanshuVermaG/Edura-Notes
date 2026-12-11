import { useEffect, useId, useState } from 'react';
import { api } from '../../api/client';
import { communitySearchUrl } from '../../utils/communityFeed';
import GateNoteList from './GateNoteList';

const EMPTY = { notes: [], total: 0, totalPages: 0 };

// Community note search results (title or description). Waits 300 ms after typing stops.
export default function CommunityNoteSearch({ query, spaceId = '', showSpace = false, bookmarks, toggleBookmark, handleSelectNote, currentUser }) {
  const q = query.trim();
  const headingId = useId();
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    setPage(1);
  }, [q, spaceId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const timer = setTimeout(() => {
      api(communitySearchUrl(q, spaceId, page))
        .then((data) => { if (active) setResult(data); })
        .catch((err) => {
          if (!active) return;
          setError(err.message || 'Search failed. Try again.');
          setResult(EMPTY);
        })
        .finally(() => { if (active) setLoading(false); });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q, spaceId, page, refreshKey]);

  return (
    <section className="community-search-results" aria-labelledby={headingId}>
      <div className="community-section-heading community-spaces-heading">
        <div>
          <h2 id={headingId}>Notes matching “{q}”</h2>
          <p role="status">{loading ? 'Searching…' : `${result.total} ${result.total === 1 ? 'note' : 'notes'}`}</p>
        </div>
      </div>
      <GateNoteList
        notes={result.notes || []}
        bookmarks={bookmarks}
        toggleBookmark={toggleBookmark}
        handleSelectNote={handleSelectNote}
        currentUser={currentUser}
        onRefresh={() => setRefreshKey((value) => value + 1)}
        page={page}
        totalPages={result.totalPages || 0}
        onPageChange={setPage}
        loading={loading}
        error={error}
        showSpace={showSpace}
        emptyTitle={`No notes match “${q}”`}
        emptyText="Try different words, or check the spelling."
      />
    </section>
  );
}
