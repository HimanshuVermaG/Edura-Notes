import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildFolderTree,
  flattenFolderTreeForSelect,
  getFolderIdAndDescendantIds,
  getFolderPath,
  getFoldersInTreeOrder,
} from '../src/utils/folderTree.js';

const folders = [
  { _id: 'root', name: 'Projects', parentId: null },
  { _id: 'child', name: '2026', parentId: 'root' },
  { _id: 'grandchild', name: 'Research', parentId: 'child' },
  { _id: 'great-grandchild', name: 'Sources', parentId: 'grandchild' },
  { _id: 'deepest', name: 'Papers', parentId: 'great-grandchild' },
  { _id: 'same-name', name: 'Research', parentId: 'root' },
];

test('folder tree helpers include every nesting level and preserve full paths', () => {
  const tree = buildFolderTree(folders);
  const options = flattenFolderTreeForSelect(tree);
  const deepestOption = options.find((option) => option.id === 'deepest');

  assert.equal(options.length, folders.length);
  assert.equal(deepestOption.depth, 4);
  assert.deepEqual(deepestOption.path, ['Projects', '2026', 'Research', 'Sources', 'Papers']);
  assert.deepEqual(getFolderPath(folders, 'deepest').map((folder) => folder.name), deepestOption.path);
  assert.deepEqual(getFolderIdAndDescendantIds(tree, 'child'), [
    'child', 'grandchild', 'great-grandchild', 'deepest',
  ]);
  assert.equal(getFoldersInTreeOrder(folders).length, folders.length);
});

test('malformed parent cycles and missing parents do not hide folders or hang tree traversal', () => {
  const malformed = [
    { _id: 'cycle-a', name: 'Cycle A', parentId: 'cycle-b' },
    { _id: 'cycle-b', name: 'Cycle B', parentId: 'cycle-a' },
    { _id: 'orphan', name: 'Orphan', parentId: 'missing-parent' },
  ];
  const tree = buildFolderTree(malformed);
  const options = flattenFolderTreeForSelect(tree);

  assert.equal(options.length, malformed.length);
  assert.equal(new Set(options.map((option) => option.id)).size, malformed.length);
  assert.deepEqual(getFoldersInTreeOrder(malformed).map((folder) => folder._id).sort(), ['cycle-a', 'cycle-b', 'orphan']);
});
