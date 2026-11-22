import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  communityFeedUrl,
  communityPageNumbers,
  optimisticCommunityVote,
  updateCommunitySearchParams,
} from '../src/utils/communityFeed.js';

test('Community URLs preserve space and use topic, page, and limit query values', () => {
  assert.equal(
    communityFeedUrl('space id', 'Topic & Research', 3),
    '/community-spaces/space%20id/notes?topic=Topic+%26+Research&page=3&limit=20',
  );
});

test('topic and page navigation reset or preserve URL state intentionally', () => {
  const current = new URLSearchParams('space=alpha&topic=Old&page=4&note=note-1&filter=x');
  const topicChange = updateCommunitySearchParams(current, { topic: 'New Topic' });
  assert.equal(topicChange.get('space'), 'alpha');
  assert.equal(topicChange.get('topic'), 'New Topic');
  assert.equal(topicChange.get('page'), '1');
  assert.equal(topicChange.has('note'), false);
  assert.equal(topicChange.get('filter'), 'x');

  const pageChange = updateCommunitySearchParams(topicChange, { page: 3 });
  assert.equal(pageChange.get('page'), '3');
  assert.equal(pageChange.get('topic'), 'New Topic');
});

test('Community pagination renders a bounded page window for large feeds', () => {
  assert.deepEqual(communityPageNumbers(1, 1), [1]);
  assert.deepEqual(communityPageNumbers(50, 1000000), [1, 48, 49, 50, 51, 52, 1000000]);
});

test('optimistic vote changes use only the difference from the previous vote', () => {
  assert.deepEqual(optimisticCommunityVote(8, 1, -1), { score: 6, userVote: -1 });
  assert.deepEqual(optimisticCommunityVote(-2, -1, 0), { score: -1, userVote: 0 });
});
