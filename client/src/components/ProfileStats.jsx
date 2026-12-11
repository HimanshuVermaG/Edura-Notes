import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';

const dayLabel = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const plural = (count, word) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;

const statsPath = (userId) => `/public/profile/${encodeURIComponent(userId)}/stats`;

// Stats requests started together with the profile (by PublicProfile), so they don't
// wait for it; the next ProfileStats for that user takes its request once.
const prefetched = new Map();
export function prefetchProfileStats(userId) {
  const request = api(statsPath(userId));
  request.catch(() => {});
  prefetched.set(userId, request);
}

// Contribution and view numbers on a public profile; loads separately so it never delays the files.
export default function ProfileStats({ userId }) {
  const [stats, setStats] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setStats(null);
    setFailed(false);
    const request = prefetched.get(userId) || api(statsPath(userId), { signal: controller.signal });
    prefetched.delete(userId);
    request
      .then((result) => { if (!controller.signal.aborted) setStats(result); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [userId]);

  if (failed) return null;
  if (!stats) {
    return <div className="public-profile-stats edura-card" aria-hidden="true"><div className="edura-skeleton public-profile-stats-skeleton" /></div>;
  }

  const recent = stats.last30.reduce((sum, item) => sum + item.views, 0);
  const peak = stats.last30.reduce((best, item) => (item.views > best.views ? item : best), stats.last30[0]);
  const chartLabel = recent
    ? `Views per day over the last 30 days: ${plural(recent, 'view')} in total, most on ${dayLabel(peak.day)} (${peak.views}).`
    : 'No views in the last 30 days.';

  return (
    <section className="public-profile-stats edura-card" aria-labelledby="profile-stats-heading">
      <h2 id="profile-stats-heading" className="visually-hidden">Contribution stats</h2>
      <dl className="public-profile-stats-numbers">
        <div><dt>In Community</dt><dd>{stats.communityNotes.toLocaleString()}</dd></div>
        <div><dt>Total views</dt><dd>{stats.totalViews.toLocaleString()}</dd></div>
        <div><dt>Views, last 30 days</dt><dd>{recent.toLocaleString()}</dd></div>
      </dl>
      <div className="public-profile-chart" role="img" aria-label={chartLabel}>
        {stats.last30.map((item) => (
          <span
            key={item.day}
            className={item.views ? '' : 'is-empty'}
            style={{ height: `${peak.views ? Math.max(6, (item.views / peak.views) * 100) : 6}%` }}
            title={`${dayLabel(item.day)}: ${plural(item.views, 'view')}`}
          />
        ))}
      </div>
      {stats.spaces.length > 0 && (
        <p className="public-profile-stats-spaces">
          Contributes to {stats.spaces.map((space) => `${space.name} (${space.count})`).join(', ')}
        </p>
      )}
      {stats.topNotes.length > 0 && (
        <div className="public-profile-top">
          <h3>Most viewed</h3>
          <ol>
            {stats.topNotes.map((note) => (
              <li key={note._id}>
                <Link to={`/view/note/${note._id}`}>{note.title}</Link>
                <span>{plural(note.viewCount, 'view')}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
