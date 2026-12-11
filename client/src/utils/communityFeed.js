export const COMMUNITY_PAGE_SIZE = 20;

// Topic list order; "newest" is the server default, so it is left out of the URL.
export const COMMUNITY_SORT_OPTIONS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'views', label: 'Most viewed' },
];

export function communityFeedUrl(spaceId, topic, page, limit = COMMUNITY_PAGE_SIZE, sort = 'newest') {
  const params = new URLSearchParams({ topic, page: String(page), limit: String(limit) });
  if (sort && sort !== 'newest') params.set('sort', sort);
  return `/community-spaces/${encodeURIComponent(spaceId)}/notes?${params}`;
}

export const COMMUNITY_SEARCH_MIN_LENGTH = 2;

export function communitySearchUrl(query, spaceId, page = 1, limit = COMMUNITY_PAGE_SIZE) {
  const params = new URLSearchParams({ q: query.trim(), page: String(page), limit: String(limit) });
  if (spaceId) params.set('spaceId', spaceId);
  return `/community-spaces/search?${params}`;
}

export function updateCommunitySearchParams(current, updates = {}) {
  const params = new URLSearchParams(current);
  if (updates.back) {
    ['space', 'topic', 'page', 'note'].forEach((key) => params.delete(key));
    return params;
  }
  if (Object.hasOwn(updates, 'space')) params.set('space', updates.space);
  if (Object.hasOwn(updates, 'topic')) {
    params.set('topic', updates.topic);
    params.set('page', '1');
    params.delete('note');
  }
  if (Object.hasOwn(updates, 'page')) {
    params.set('page', String(updates.page));
    params.delete('note');
  }
  if (Object.hasOwn(updates, 'note')) params.set('note', updates.note);
  if (updates.clearNote) params.delete('note');
  return params;
}

export function communityPageNumbers(page, totalPages) {
  if (!Number.isInteger(totalPages) || totalPages < 1) return [];
  const currentPage = Number.isInteger(page) && page > 0 ? page : 1;
  const nearby = Array.from({ length: 5 }, (_, index) => currentPage - 2 + index)
    .filter((pageNumber) => pageNumber > 1 && pageNumber < totalPages);
  return [...new Set([1, totalPages, ...nearby])].sort((left, right) => left - right);
}
