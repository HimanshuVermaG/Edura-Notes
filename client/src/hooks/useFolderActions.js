import { useCallback } from 'react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import { normalizeFolderId } from '../utils/folderTree';

// Folder create / rename / move / delete for My Files (moved from the old Manage page).
// onChanged reloads the page data; onNavigate(folderId) opens a folder.
export default function useFolderActions({ folders = [], currentFolderId = null, onChanged, onNavigate }) {
  const { addToast } = useToast();
  const rootFolderId = normalizeFolderId(folders.find((folder) => folder.systemType === 'root')?._id);
  const uncategorizedFolderId = normalizeFolderId(folders.find((folder) => folder.systemType === 'uncategorized')?._id);
  const normalizedCurrentId = normalizeFolderId(currentFolderId);
  // New folders go inside the open folder; at the top level or in Uncategorized they go in Root.
  const newFolderParentId = normalizedCurrentId && normalizedCurrentId !== uncategorizedFolderId
    ? normalizedCurrentId
    : rootFolderId;

  const createFolder = useCallback(async (name) => {
    try {
      await api('/folders', { method: 'POST', body: JSON.stringify({ name, parentId: newFolderParentId }) });
      addToast('Folder created', 'success');
      onChanged?.();
      // Top-level view only lists Root and Uncategorized, so open Root to show the new folder.
      if (newFolderParentId === rootFolderId && normalizedCurrentId !== rootFolderId) onNavigate?.(rootFolderId);
      return true;
    } catch (error) {
      addToast(error.message || 'Could not create folder', 'error');
      return false;
    }
  }, [newFolderParentId, rootFolderId, normalizedCurrentId, onChanged, onNavigate, addToast]);

  const renameFolder = useCallback(async (folder) => {
    const name = window.prompt('Rename folder', folder.name);
    if (name == null || !name.trim() || name.trim() === folder.name) return;
    try {
      await api(`/folders/${folder._id}`, { method: 'PUT', body: JSON.stringify({ name: name.trim() }) });
      addToast('Folder renamed', 'success');
      onChanged?.();
    } catch (error) {
      addToast(error.message || 'Could not rename folder', 'error');
    }
  }, [onChanged, addToast]);

  const moveFolder = useCallback(async (folder, parentId) => {
    try {
      await api(`/folders/${folder._id}`, { method: 'PUT', body: JSON.stringify({ parentId: parentId || rootFolderId }) });
      addToast('Folder moved', 'success');
      onChanged?.();
      return true;
    } catch (error) {
      addToast(error.message || 'Could not move folder', 'error');
      return false;
    }
  }, [rootFolderId, onChanged, addToast]);

  const deleteFolder = useCallback(async (folder) => {
    const confirmed = window.confirm(
      `Delete “${folder.name}”? Its direct notes will move to Uncategorized, and its direct child folders will move to this folder’s parent. Their contents will stay attached.`,
    );
    if (!confirmed) return;
    try {
      await api(`/folders/${folder._id}`, { method: 'DELETE' });
      addToast('Folder deleted', 'success');
      if (normalizedCurrentId === String(folder._id)) onNavigate?.(normalizeFolderId(folder.parentId));
      onChanged?.();
    } catch (error) {
      addToast(error.message || 'Could not delete folder', 'error');
    }
  }, [normalizedCurrentId, onChanged, onNavigate, addToast]);

  return { rootFolderId, uncategorizedFolderId, createFolder, renameFolder, moveFolder, deleteFolder };
}
