import assert from 'node:assert/strict';
import { test } from 'node:test';
import { offlineFileUrl, staleOfflineIds } from '../src/utils/offlineNotes.js';

test('offline copies use the file URL the viewer will request', () => {
  assert.equal(offlineFileUrl({ _id: 'n1', userId: { _id: 'me', name: 'Me' } }, 'me'), '/notes/n1/file');
  assert.equal(offlineFileUrl({ _id: 'n2', userId: 'me' }, 'me'), '/notes/n2/file');
  assert.equal(offlineFileUrl({ _id: 'n3', userId: { _id: 'other', name: 'Other' } }, 'me'), '/public/notes/n3/file');
});

test('stale offline copies are the saved ids the user can no longer open', () => {
  assert.deepEqual(staleOfflineIds(['a', 'b', 'c'], new Map([['a', {}], ['c', {}]]).keys()), ['b']);
  assert.deepEqual(staleOfflineIds(['a'], []), ['a']);
  assert.deepEqual(staleOfflineIds([], ['a']), []);
});
