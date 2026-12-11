import { buildFolderTree, getFolderPath, normalizeFolderId } from './folderTree.js';
import { sortNotes } from './sortNotes.js';

// Work with a normalized display tree, so breadcrumbs and child selection use
// the same repaired parent links for orphaned folders and historical cycles.
// Root and Uncategorized are the profile's top level itself: their folders sit at
// the top, and their notes (or notes in a folder that isn't listed) show there as files.
export function buildPublicProfileFiles(records = [], notes = []) {
  const systemIds = new Set(records.filter((folder) => folder.systemType).map((folder) => normalizeFolderId(folder._id)));
  const folders = [];
  const pending = buildFolderTree(records.filter((folder) => !folder.systemType).map((folder) => ({
    ...folder,
    parentId: systemIds.has(normalizeFolderId(folder.parentId)) ? null : folder.parentId,
  }))).slice().reverse().map((node) => ({ node, parentId: null }));
  while (pending.length) {
    const { node, parentId } = pending.pop();
    folders.push({ ...node.folder, _id: node.id, parentId });
    node.children.slice().reverse().forEach((child) => pending.push({ node: child, parentId: node.id }));
  }
  const byId = new Map(folders.map((folder) => [folder._id, folder]));
  const displayNotes = notes.map((note) => ({
    ...note,
    folderId: byId.has(normalizeFolderId(note.folderId)) ? normalizeFolderId(note.folderId) : null,
  }));
  const retained = new Set();
  const keepAncestors = (id) => {
    while (id && byId.has(id) && !retained.has(id)) {
      retained.add(id);
      id = byId.get(id).parentId;
    }
  };
  displayNotes.forEach((note) => keepAncestors(note.folderId));
  const visibleFolders = folders.filter((folder) => retained.has(folder._id));
  visibleFolders.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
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
