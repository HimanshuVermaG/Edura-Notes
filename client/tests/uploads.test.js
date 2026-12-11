import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextToStart, patchItem, queueSummary } from '../src/utils/uploadQueue.js';
import { dirOf, driveEntries, planFolderTree } from '../src/utils/folderUpload.js';
import { isDriveFolderLink } from '../src/utils/driveLink.js';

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

test('Drive folder files become dialog entries; unsupported ones carry the reason', () => {
  const entries = driveEntries([
    { id: 'a1', name: 'Guide.pdf', size: 2048, path: 'Test Folder/Guide.pdf', link: 'https://drive.google.com/file/d/a1/view', supported: true, reason: null },
    { id: 'd1', name: 'Plan', size: null, path: 'Test Folder/RAG/Plan', link: 'https://drive.google.com/file/d/d1/view', supported: false, reason: "Google Docs files can't be imported; export them as PDF" },
  ]);
  assert.deepEqual(entries.map(({ name, path, driveLink, error }) => ({ name, path, driveLink, error })), [
    { name: 'Guide.pdf', path: 'Test Folder/Guide.pdf', driveLink: 'https://drive.google.com/file/d/a1/view', error: null },
    { name: 'Plan', path: 'Test Folder/RAG/Plan', driveLink: 'https://drive.google.com/file/d/d1/view', error: "Google Docs files can't be imported; export them as PDF" },
  ]);
  assert.equal(new Set(entries.map((entry) => entry.key)).size, 2);
  assert.deepEqual(planFolderTree(entries.map((entry) => entry.path)), ['Test Folder', 'Test Folder/RAG']);
});

test('folder links are told apart from file links', () => {
  const id = '1OY2c6LG3oJDyod_xHmUUUCi1N6NzompR';
  assert.equal(isDriveFolderLink(`https://drive.google.com/drive/folders/${id}?usp=share_link`), true);
  assert.equal(isDriveFolderLink(`https://drive.google.com/folderview?id=${id}`), true);
  assert.equal(isDriveFolderLink(`https://drive.google.com/file/d/${id}/view`), false);
  assert.equal(isDriveFolderLink(`https://example.com/drive/folders/${id}`), false);
});
