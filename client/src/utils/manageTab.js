// On phones Manage shows one pane at a time. Links that point at a folder or
// the all-notes view open on the notes pane; everything else opens on upload.
export function manageInitialTab(searchParams) {
  return searchParams.get('folderId') || searchParams.get('view') === 'all' ? 'notes' : 'upload';
}
