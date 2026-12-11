// Folder uploads: plan the folders to create and read files out of dropped folders.

// "Notes/OS/ch1.pdf" -> "Notes/OS"; a bare file name -> "".
export function dirOf(path = '') {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash);
}

// Every folder a set of relative file paths needs, parents before children.
export function planFolderTree(relativePaths) {
  const dirs = new Set();
  for (const path of relativePaths) {
    const parts = dirOf(path).split('/').filter(Boolean);
    parts.forEach((_, index) => dirs.add(parts.slice(0, index + 1).join('/')));
  }
  return [...dirs].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
}

// Files from a drop, including files inside dropped folders, as { file, path }.
// The entries must be read before the first await: the browser empties a
// DataTransfer once the drop event returns.
export async function readDroppedFiles(dataTransfer) {
  const entries = Array.from(dataTransfer?.items || [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry?.());
  const plainFiles = Array.from(dataTransfer?.files || []);
  if (!entries.length || entries.some((entry) => !entry)) {
    return plainFiles.map((file) => ({ file, path: file.name }));
  }
  const found = [];
  const walk = async (entry, prefix) => {
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      found.push({ file, path: prefix + file.name });
      return;
    }
    const reader = entry.createReader();
    // readEntries returns folders in batches; an empty batch means done.
    for (;;) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
    }
  };
  for (const entry of entries) await walk(entry, '');
  return found;
}

// Files from a GET /notes/drive-info folder reply -> upload dialog entries.
// Files that can't be imported keep the server's reason as their error.
export function driveEntries(files = []) {
  return files.map((item, index) => ({
    key: `drive-${index}-${item.id}`,
    name: item.name,
    size: item.size,
    path: item.path,
    driveLink: item.link,
    error: item.supported ? null : item.reason,
  }));
}
