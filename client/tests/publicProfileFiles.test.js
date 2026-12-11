import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPublicProfileFiles, selectPublicProfileFiles } from '../src/utils/publicProfileFiles.js';

test('deep public folders retain ancestors, hide unrelated folders, and show Root and Uncategorized as the top level', () => {
  const records = [
    { _id: 'root', name: 'Root', systemType: 'root' },
    { _id: 'uncat', name: 'Uncategorized', systemType: 'uncategorized' },
    { _id: 'a', name: 'Research', parentId: 'root' },
    { _id: 'b', name: 'Research', parentId: 'a' },
    { _id: 'c', name: 'Deep', parentId: 'b' },
    { _id: 'hidden', name: 'Empty private folder', parentId: 'a' },
  ];
  const model = buildPublicProfileFiles(records, [
    { _id: 'n', title: 'Note', folderId: { _id: 'c' } },
    { _id: 'inRoot', title: 'In Root', folderId: 'root' },
    { _id: 'loose', title: 'Loose', folderId: 'uncat' },
  ]);
  const top = selectPublicProfileFiles(model);
  assert.deepEqual(top.folders.map((f) => f._id), ['a']);
  assert.deepEqual(top.notes.map((n) => n._id), ['inRoot', 'loose']);
  assert.equal(model.folders.some((f) => f._id === 'hidden' || f.systemType), false);
  const nested = selectPublicProfileFiles(model, { folderId: 'c' });
  assert.deepEqual(nested.path.map((f) => f.name), ['Research', 'Research', 'Deep']);
  assert.equal(nested.notes[0]._id, 'n');
  assert.deepEqual(selectPublicProfileFiles(model, { folderId: 'a' }).folders.map((f) => f._id), ['b']);
});

test('every note stays reachable with orphaned parents, cycles, and missing folder references', () => {
  const records = [{ _id: 'a', name: 'A', parentId: 'b' }, { _id: 'b', name: 'B', parentId: 'a' }, { _id: 'orphan', name: 'Orphan', parentId: 'gone' }];
  const notes = ['a', 'b', 'orphan', 'gone', null].map((folderId, i) => ({ _id: String(i), folderId }));
  const model = buildPublicProfileFiles(records, notes);
  const queue = [null];
  const seen = new Set();
  const reachable = [];
  while (queue.length) {
    const folderId = queue.shift();
    assert.equal(seen.has(folderId), false);
    seen.add(folderId);
    const files = selectPublicProfileFiles(model, { folderId });
    queue.push(...files.folders.map((f) => f._id));
    reachable.push(...files.notes.map((n) => n._id));
    if (folderId) assert.equal(files.path.at(-1)._id, folderId);
  }
  assert.deepEqual(reachable.sort(), notes.map((n) => n._id));
  assert.equal(selectPublicProfileFiles(model).notes.length, 2);
  assert.equal(records[0].parentId, 'b');
});

test('global search spans title, description and filename; sorting leaves folders alphabetical', () => {
  const model = buildPublicProfileFiles([{ _id: 'f', name: 'Folder' }], [
    { _id: 'z', title: 'Zebra', description: 'Physics', folderId: 'f', size: 5, updatedAt: '2024-01-01' },
    { _id: 'a', title: 'Alpha', originalName: 'physics.pdf', size: 10, updatedAt: '2025-01-01' },
  ]);
  assert.deepEqual(selectPublicProfileFiles(model, { all: true }).notes.map((n) => n._id), ['a', 'z']);
  const results = selectPublicProfileFiles(model, { folderId: 'f', query: ' PHYSICS ', sortBy: 'size' });
  assert.deepEqual(results.notes.map((n) => n._id), ['z', 'a']);
  assert.equal(results.showPaths, true);
  assert.deepEqual(results.folders, []);
  assert.deepEqual(selectPublicProfileFiles(model, { all: true, sortBy: 'time' }).notes.map((n) => n._id), ['a', 'z']);
  assert.equal(selectPublicProfileFiles(model, { query: 'zebra' }).notes.length, 1);
  assert.equal(selectPublicProfileFiles(model, { query: 'absent' }).notes.length, 0);
});
