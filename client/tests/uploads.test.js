import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextToStart, patchItem, queueSummary } from '../src/utils/uploadQueue.js';
import { dirOf, planFolderTree } from '../src/utils/folderUpload.js';

const item = (id, status) => ({ id, status });

test('upload queue starts queued items only up to the parallel limit', () => {
  const items = [item('a', 'done'), item('b', 'uploading'), item('c', 'queued'), item('d', 'queued'), item('e', 'failed')];
  assert.deepEqual(nextToStart(items, 2).map((entry) => entry.id), ['c']);
  assert.deepEqual(nextToStart(items, 3).map((entry) => entry.id), ['c', 'd']);
  assert.deepEqual(nextToStart([item('x', 'uploading'), item('y', 'uploading'), item('z', 'queued')], 2), []);
  assert.deepEqual(queueSummary(items), { total: 5, queued: 2, uploading: 1, active: 3, done: 1, failed: 1, cancelled: 0 });
  assert.equal(patchItem(items, 'c', { status: 'uploading' })[2].status, 'uploading');
});

test('folder uploads create each folder once, parents before children', () => {
  assert.equal(dirOf('Notes/OS/ch1.pdf'), 'Notes/OS');
  assert.equal(dirOf('ch1.pdf'), '');
  assert.deepEqual(planFolderTree(['Notes/OS/ch1.pdf', 'Notes/OS/ch2.pdf', 'Notes/DBMS/er.png', 'Notes/intro.pdf', 'loose.pdf']), [
    'Notes',
    'Notes/DBMS',
    'Notes/OS',
  ]);
  assert.deepEqual(planFolderTree(['a.pdf']), []);
});
