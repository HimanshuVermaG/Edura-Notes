import { buildFolderTree, getFolderPath, normalizeFolderId } from './folderTree.js';
import { sortNotes } from './sortNotes.js';

export const PROFILE_UNCATEGORIZED = 'profile-uncategorized';

// Work with a normalized display tree, so breadcrumbs and child selection use
// the same repaired parent links for orphaned folders and historical cycles.
export function buildPublicProfileFiles(records = [], notes = []) {
  const folders = [];
  const pending = buildFolderTree(records.map((folder) => ({
    ...folder,
    parentId: folder.systemType ? null : folder.parentId,
  }))).slice().reverse().map((node) => ({ node, parentId: null }));
  while (pending.length) {
    const { node, parentId } = pending.pop();
    folders.push({ ...node.folder, _id: node.id, parentId });
    node.children.slice().reverse().forEach((child) => pending.push({ node: child, parentId: node.id }));
  }
  const byId = new Map(folders.map((folder) => [folder._id, folder]));
  const uncategorizedId = folders.find((folder) => folder.systemType === 'uncategorized')?._id || PROFILE_UNCATEGORIZED;
  const displayNotes = notes.map((note) => ({
    ...note,
    folderId: byId.has(normalizeFolderId(note.folderId)) ? normalizeFolderId(note.folderId) : uncategorizedId,
  }));
  if (!byId.has(uncategorizedId) && displayNotes.some((note) => note.folderId === uncategorizedId)) {
    const folder = { _id: uncategorizedId, name: 'Uncategorized', parentId: null, systemType: 'uncategorized' };
    folders.push(folder);
    byId.set(uncategorizedId, folder);
  }
  const retained = new Set();
  const keepAncestors = (id) => {
    while (id && byId.has(id) && !retained.has(id)) {
      retained.add(id);
      id = byId.get(id).parentId;
    }
  };
  displayNotes.forEach((note) => keepAncestors(note.folderId));
  folders.filter((folder) => folder.systemType).forEach((folder) => keepAncestors(folder._id));
  const visibleFolders = folders.filter((folder) => retained.has(folder._id));
  const order = { root: 0, uncategorized: 1 };
  visibleFolders.sort((a, b) => (order[a.systemType] ?? 2) - (order[b.systemType] ?? 2)
    || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return { folders: visibleFolders, notes: displayNotes };
}

export function selectPublicProfileFiles(model, { folderId = null, all = false, query = '', sortBy = 'name' } = {}) {
  const search = query.trim().toLocaleLowerCase();
  const crossFolder = all || Boolean(search);
  const notes = model.notes.filter((note) => {
    if (!crossFolder && note.folderId !== folderId) return false;
    return !search || [note.title, note.description, note.originalName].filter(Boolean)
      .join(' ').toLocaleLowerCase().includes(search);
  });
  return {
    folders: crossFolder ? [] : model.folders.filter((folder) => folder.parentId === folderId),
    notes: sortNotes(notes, model.folders, sortBy),
    path: getFolderPath(model.folders, folderId),
    showPaths: crossFolder,
  };
}
