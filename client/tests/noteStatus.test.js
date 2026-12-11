import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contributionStatus } from '../src/utils/noteStatus.js';

test('contribution badge names the review state and the space when known', () => {
  assert.equal(contributionStatus({ status: 'approved' }), null);
  assert.equal(contributionStatus({ communitySpaceId: { name: 'GATE CSE' }, status: 'pending' }).text, 'In review · GATE CSE');
  assert.equal(contributionStatus({ communitySpaceId: { name: 'GATE CSE' }, status: 'approved' }).tone, 'approved');
  assert.equal(contributionStatus({ communitySpaceId: 'abc123', status: 'rejected' }).text, 'Not accepted');
});
