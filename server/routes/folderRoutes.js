import express from 'express';
import mongoose from 'mongoose';
import Folder from '../models/Folder.js';
import Note from '../models/Note.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { ensureUserFolderStructure } from '../lib/userFolderStructure.js';
import { rejectInvalidObjectId } from '../lib/objectIdParam.js';

const router = express.Router();
router.param('id', rejectInvalidObjectId);
router.use(authMiddleware);

router.get('/', async (req, res) => {
  try {
    await ensureUserFolderStructure(req.user._id);
    const filter = { userId: req.user._id };
    const search = (req.query.search || '').trim();
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Case-insensitive search (i flag) on folder name
      filter.name = { $regex: escaped, $options: 'i' };
    }
    const folders = await Folder.find(filter).sort({ order: 1, createdAt: 1 });
    res.json(folders);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to list folders' });
  }
});

/** Check if a folder with the same name already exists among siblings (same parent). Case-insensitive. */
async function hasSiblingWithSameName(userId, parentId, name, excludeFolderId = null) {
  const escaped = (name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const filter = {
    userId,
    name: { $regex: new RegExp(`^${escaped}$`, 'i') },
    parentId: parentId == null || parentId === '' ? null : parentId,
  };
  if (excludeFolderId) filter._id = { $ne: excludeFolderId };
  const existing = await Folder.findOne(filter);
  return !!existing;
}

router.post('/', async (req, res) => {
  try {
    const { name, parentId } = req.body;
    if (typeof name !== 'string' || !name.trim()) return res.status(400).json({ message: 'Folder name is required' });
    const { rootFolder } = await ensureUserFolderStructure(req.user._id);
    const hasParentId = parentId !== undefined && parentId !== null && parentId !== '';
    if (hasParentId && !mongoose.Types.ObjectId.isValid(String(parentId))) {
      return res.status(400).json({ message: 'Parent folder not found' });
    }
    const parent = hasParentId
      ? await Folder.findOne({ _id: String(parentId), userId: req.user._id })
      : rootFolder;
    if (hasParentId && !parent) return res.status(400).json({ message: 'Parent folder not found' });
    if (parent?.systemType === 'uncategorized') {
      return res.status(400).json({ message: 'Uncategorized cannot contain folders' });
    }
    const effectiveParentId = parent?._id || rootFolder._id;
    if (await hasSiblingWithSameName(req.user._id, effectiveParentId, name.trim())) {
      return res.status(400).json({ message: 'A folder with this name already exists in this location. Please choose a different name.' });
    }
    const folder = await Folder.create({
      name: name.trim(),
      userId: req.user._id,
      parentId: effectiveParentId,
    });
    res.status(201).json(folder);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to create folder' });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const { rootFolder } = await ensureUserFolderStructure(req.user._id);
    const folder = await Folder.findOne({ _id: req.params.id, userId: req.user._id });
    if (!folder) return res.status(404).json({ message: 'Folder not found' });
    if (folder.systemType) return res.status(400).json({ message: 'System folders cannot be renamed or moved' });
    const { name, parentId } = req.body;
    if (name !== undefined) {
      if (typeof name !== 'string') return res.status(400).json({ message: 'Folder name must be text' });
      folder.name = name.trim() || folder.name;
    }
    if (parentId !== undefined) {
      if (parentId === null || parentId === '') {
        folder.parentId = rootFolder._id;
      } else {
        if (!mongoose.Types.ObjectId.isValid(String(parentId))) {
          return res.status(400).json({ message: 'Parent folder not found' });
        }
        const parent = await Folder.findOne({ _id: String(parentId), userId: req.user._id });
        if (!parent) return res.status(400).json({ message: 'Parent folder not found' });
        if (parent.systemType === 'uncategorized') {
          return res.status(400).json({ message: 'Uncategorized cannot contain folders' });
        }
        if (String(parent._id) === String(folder._id)) return res.status(400).json({ message: 'Folder cannot be its own parent' });
        const wouldBeCycle = await isDescendantOf(parent._id, folder._id, req.user._id);
        if (wouldBeCycle) return res.status(400).json({ message: 'Cannot move folder inside its own descendant' });
        folder.parentId = parent._id;
      }
    }
    const effectiveParentId = folder.parentId && folder.parentId.toString ? folder.parentId : folder.parentId;
    if (await hasSiblingWithSameName(req.user._id, effectiveParentId, folder.name, folder._id)) {
      return res.status(400).json({ message: 'A folder with this name already exists in this location. Please choose a different name.' });
    }
    await folder.save();
    res.json(folder);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to update folder' });
  }
});

async function isDescendantOf(descendantId, ancestorId, userId) {
  let currentId = descendantId;
  const visited = new Set();
  while (currentId) {
    const id = String(currentId);
    if (id === String(ancestorId)) return true;
    if (visited.has(id)) return true;
    visited.add(id);
    const current = await Folder.findOne({ _id: currentId, userId }).select('parentId').lean();
    if (!current) return false;
    currentId = current.parentId;
  }
  return false;
}

router.delete('/:id', async (req, res) => {
  try {
    const { uncategorizedFolder } = await ensureUserFolderStructure(req.user._id);
    const folder = await Folder.findOne({ _id: req.params.id, userId: req.user._id });
    if (!folder) return res.status(404).json({ message: 'Folder not found' });
    if (folder.systemType) return res.status(400).json({ message: 'System folders cannot be deleted' });

    const destinationParentId = folder.parentId || null;
    const [children, siblings] = await Promise.all([
      Folder.find({ userId: req.user._id, parentId: folder._id }).select('_id name').lean(),
      Folder.find({ userId: req.user._id, parentId: destinationParentId, _id: { $ne: folder._id } }).select('name').lean(),
    ]);
    const siblingNames = new Set(siblings.map((sibling) => sibling.name.toLowerCase()));
    if (children.some((child) => siblingNames.has(child.name.toLowerCase()))) {
      return res.status(409).json({
        message: 'Cannot delete this folder because promoting a child would duplicate a sibling folder name.',
      });
    }

    await Folder.updateMany(
      { userId: req.user._id, parentId: folder._id },
      { $set: { parentId: destinationParentId } },
    );
    await Note.updateMany(
      { userId: req.user._id, folderId: folder._id },
      { $set: { folderId: uncategorizedFolder._id } },
    );
    await Folder.deleteOne({ _id: folder._id });
    res.json({ message: 'Folder deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to delete folder' });
  }
});

export default router;
