/** Normalize ObjectIds, populated refs, and already-serialized ids for lookup. */
export function normalizeFolderId(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'object') {
    return normalizeFolderId(value._id ?? value.id ?? null);
  }
  return String(value);
}

function compareFolderByName(a, b) {
  const systemOrder = { root: 0, uncategorized: 1 };
  const systemDifference = (systemOrder[a.folder?.systemType] ?? 2) - (systemOrder[b.folder?.systemType] ?? 2);
  if (systemDifference) return systemDifference;
  const nameA = (a.folder?.name ?? '').toString().toLowerCase();
  const nameB = (b.folder?.name ?? '').toString().toLowerCase();
  return nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
}

/**
 * Build a sorted tree from flat folder records. Orphaned parents become roots;
 * malformed cycles are broken deterministically so every folder remains usable.
 */
export function buildFolderTree(folders) {
  const list = Array.isArray(folders) ? folders : [];
  const nodes = list
    .filter((folder) => normalizeFolderId(folder?._id ?? folder?.id))
    .map((folder) => ({ folder, id: normalizeFolderId(folder._id ?? folder.id), children: [] }));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const parentById = new Map();

  for (const node of nodes) {
    const parentId = normalizeFolderId(node.folder.parentId);
    parentById.set(node.id, parentId && byId.has(parentId) && parentId !== node.id ? parentId : null);
  }

  const state = new Map();
  for (const start of nodes) {
    if (state.get(start.id) === 2) continue;
    const path = [];
    let current = start;
    while (current && state.get(current.id) !== 2 && state.get(current.id) !== 1) {
      state.set(current.id, 1);
      path.push(current);
      current = byId.get(parentById.get(current.id)) || null;
    }

    if (current && state.get(current.id) === 1) {
      const cycleStart = path.findIndex((node) => node.id === current.id);
      const cycleRoot = path
        .slice(cycleStart)
        .sort((a, b) => a.id.localeCompare(b.id))[0];
      if (cycleRoot) parentById.set(cycleRoot.id, null);
    }
    path.forEach((node) => state.set(node.id, 2));
  }

  const roots = [];
  for (const node of nodes) {
    const parentId = parentById.get(node.id);
    const parent = parentId ? byId.get(parentId) : null;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  const levels = [roots];
  while (levels.length) {
    const level = levels.pop();
    level.sort(compareFolderByName);
    for (const node of level) {
      if (node.children.length) levels.push(node.children);
    }
  }
  return roots;
}

/** Return all folder options, including full paths and depth for indentation. */
export function flattenFolderTreeForSelect(tree) {
  const result = [];
  const stack = (Array.isArray(tree) ? tree : [])
    .slice()
    .reverse()
    .map((node) => ({ node, depth: 0, path: [] }));

  while (stack.length) {
    const { node, depth, path } = stack.pop();
    const id = normalizeFolderId(node.folder?._id ?? node.folder?.id);
    const name = node.folder?.name ?? '';
    const nextPath = [...path, name];
    result.push({ id, name, depth, path: nextPath });
    (node.children || []).slice().reverse().forEach((child) => {
      stack.push({ node: child, depth: depth + 1, path: nextPath });
    });
  }
  return result;
}

/** Flatten a tree to folder records in stable depth-first display order. */
export function getFoldersInTreeOrder(folders) {
  const tree = buildFolderTree(folders);
  const result = [];
  const stack = tree.slice().reverse();
  while (stack.length) {
    const node = stack.pop();
    result.push(node.folder);
    (node.children || []).slice().reverse().forEach((child) => stack.push(child));
  }
  return result;
}

/** Return the root-to-folder path for a folder id. */
export function getFolderPath(folders, folderId) {
  const byId = new Map(
    (Array.isArray(folders) ? folders : []).map((folder) => [
      normalizeFolderId(folder?._id ?? folder?.id),
      folder,
    ]),
  );
  const path = [];
  const seen = new Set();
  let currentId = normalizeFolderId(folderId);

  while (currentId && byId.has(currentId) && !seen.has(currentId)) {
    seen.add(currentId);
    const folder = byId.get(currentId);
    path.push(folder);
    currentId = normalizeFolderId(folder.parentId);
  }
  return path.reverse();
}

/** Collect a folder id and every descendant id without recursion. */
export function getFolderIdAndDescendantIds(tree, folderId) {
  const targetId = normalizeFolderId(folderId);
  const stack = (Array.isArray(tree) ? tree : []).slice().reverse();
  const visited = new Set();

  while (stack.length) {
    const node = stack.pop();
    const id = normalizeFolderId(node.folder?._id ?? node.folder?.id);
    if (id === targetId) {
      const descendants = [];
      const pending = [node];
      while (pending.length) {
        const current = pending.pop();
        const currentId = normalizeFolderId(current.folder?._id ?? current.folder?.id);
        if (!currentId || visited.has(currentId)) continue;
        visited.add(currentId);
        descendants.push(currentId);
        (current.children || []).slice().reverse().forEach((child) => pending.push(child));
      }
      return descendants;
    }
    (node.children || []).slice().reverse().forEach((child) => stack.push(child));
  }
  return targetId ? [targetId] : [];
}
