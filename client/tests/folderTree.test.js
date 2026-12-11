import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildFolderTree,
  getFolderIdAndDescendantIds,
  getFolderPath,
} from '../src/utils/folderTree.js';

// Every folder id in a built tree, depth-first.
function treeIds(nodes) {
  return nodes.flatMap((node) => [node.folder._id, ...treeIds(node.children || [])]);
}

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

  assert.equal(treeIds(tree).length, folders.length);
  assert.deepEqual(getFolderPath(folders, 'deepest').map((folder) => folder.name), ['Projects', '2026', 'Research', 'Sources', 'Papers']);
  assert.deepEqual(getFolderIdAndDescendantIds(tree, 'child'), [
    'child', 'grandchild', 'great-grandchild', 'deepest',
  ]);
});

test('malformed parent cycles and missing parents do not hide folders or hang tree traversal', () => {
  const malformed = [
    { _id: 'cycle-a', name: 'Cycle A', parentId: 'cycle-b' },
    { _id: 'cycle-b', name: 'Cycle B', parentId: 'cycle-a' },
    { _id: 'orphan', name: 'Orphan', parentId: 'missing-parent' },
  ];
  const ids = treeIds(buildFolderTree(malformed));

  assert.equal(ids.length, malformed.length);
  assert.equal(new Set(ids).size, malformed.length);
});
