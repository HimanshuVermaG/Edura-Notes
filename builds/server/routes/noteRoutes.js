import express from 'express';
import fs from 'fs';
import { Readable } from 'stream';
import mongoose from 'mongoose';
import Note from '../models/Note.js';
import CommunityVote from '../models/CommunityVote.js';
import Folder from '../models/Folder.js';
import CommunitySpace from '../models/CommunitySpace.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { uploadPdf, getUploadPath } from '../middleware/uploadMiddleware.js';
import cloudinary, { isCloudinaryConfigured } from '../lib/cloudinary.js';
import { getResourceType, destroyCloudinaryAsset } from '../lib/cloudinaryNotes.js';
import { getUnmeasuredStoredFileCount, getUsedStorageBytes } from '../lib/storageHelper.js';
import { fetchDriveStream, extractDriveFileId } from '../lib/driveHelper.js';
import { sanitizeFilenameForHeader } from '../lib/http.js';
import { ensureUserFolderStructure } from '../lib/userFolderStructure.js';
import {
  activeNoteFilter,
  ownerOrPublicNoteFilter,
} from '../lib/noteVisibility.js';
import { rejectInvalidObjectId } from '../lib/objectIdParam.js';

const CLOUDINARY_FOLDER = 'notes-app';
const DEFAULT_STORAGE_LIMIT_BYTES = 50 * 1024 * 1024; // 50 MB

function formatStorageMessage(usedBytes, limitBytes) {
  const usedMB = (usedBytes / (1024 * 1024)).toFixed(1);
  const limitMB = (limitBytes / (1024 * 1024)).toFixed(1);
  return `Storage limit exceeded (${usedMB} MB / ${limitMB} MB). Delete some files or ask an admin to increase your limit.`;
}

function uploadBufferToCloudinary(buffer, mimeType) {
  const resourceType = getResourceType(mimeType);
  const dataUri = `data:${mimeType || 'application/octet-stream'};base64,${buffer.toString('base64')}`;
  return cloudinary.uploader.upload(dataUri, {
    resource_type: resourceType,
    folder: CLOUDINARY_FOLDER,
  });
}

async function communitySpaceExists(spaceId) {
  return mongoose.Types.ObjectId.isValid(String(spaceId))
    && !!(await CommunitySpace.exists({ _id: String(spaceId) }));
}

const router = express.Router();
router.param('id', rejectInvalidObjectId);
router.use(authMiddleware);

const NOTES_LIST_MAX_LIMIT = 100;

router.get('/', async (req, res) => {
  try {
    const { uncategorizedFolder } = await ensureUserFolderStructure(req.user._id);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(NOTES_LIST_MAX_LIMIT, Math.max(1, parseInt(req.query.limit, 10) || 10));

    const filter = activeNoteFilter({ userId: req.user._id });
    // Multi-folder filter: folderIds=null,id1,id2 (comma-separated; "null" = uncategorized)
    const folderIdsRaw = req.query.folderIds;
    if (folderIdsRaw != null && String(folderIdsRaw).trim() !== '') {
      const mongoose = (await import('mongoose')).default;
      const parts = String(folderIdsRaw).split(',').map((s) => s.trim()).filter(Boolean);
      const folderIds = parts.map((p) => (
        p === 'null' || p === 'uncategorized' ? String(uncategorizedFolder._id) : p
      ));
      const validIds = folderIds.filter((id) => id === null || mongoose.Types.ObjectId.isValid(id));
      if (validIds.length > 0) {
        filter.folderId = { $in: validIds };
      }
    } else if (req.query.folderId != null) {
      // Legacy single folder
      const raw = req.query.folderId;
      if (raw === 'null') {
        filter.folderId = uncategorizedFolder._id;
      } else {
        const mongoose = (await import('mongoose')).default;
        if (mongoose.Types.ObjectId.isValid(raw)) filter.folderId = raw;
      }
    }
    const search = (req.query.search || '').trim();
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Case-insensitive search (i flag) on title, description, originalName
      filter.$or = [
        { title: { $regex: escaped, $options: 'i' } },
        { description: { $regex: escaped, $options: 'i' } },
        { originalName: { $regex: escaped, $options: 'i' } },
      ];
    }
    const noteSort = req.query.sort === 'uploaded'
      ? { createdAt: -1, _id: -1 }
      : { updatedAt: -1 };
    const [total, notes] = await Promise.all([
      Note.countDocuments(filter),
      Note.find(filter)
        .populate('userId', 'name')
        .sort(noteSort)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);
    res.json({ notes, total, page, limit });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to list notes' });
  }
});

router.get('/storage', async (req, res) => {
  try {
    const limitBytes = req.user.storageLimitBytes ?? DEFAULT_STORAGE_LIMIT_BYTES;
    const [usedBytes, unmeasuredCount] = await Promise.all([
      getUsedStorageBytes(req.user._id),
      getUnmeasuredStoredFileCount(req.user._id),
    ]);
    res.json({ usedBytes, limitBytes, unmeasuredCount });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to get storage' });
  }
});

const BOOKMARKS_MAX_IDS = 100;

router.get('/bookmarks', async (req, res) => {
  try {
    const mongoose = (await import('mongoose')).default;
    const ids = (req.query.ids || '')
      .split(',')
      .filter(Boolean)
      .slice(0, BOOKMARKS_MAX_IDS)
      .filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (!ids.length) return res.json([]);
    // Only return notes the requesting user actually owns or can otherwise
    // see (public / explore-listed / approved-community) — bookmarking is
    // meant to work across other users' community notes, so this can't be
    // scoped to ownership alone, but it must never leak a private note.
    const notes = await Note.find(ownerOrPublicNoteFilter(req.user._id, { _id: { $in: ids } }))
      .populate('userId', 'name')
      .lean();
    res.json(notes);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to fetch bookmarks' });
  }
});

function getMimeType(note) {
  if (note.mimeType) return note.mimeType;
  const ext = (note.fileName || '').toLowerCase().replace(/.*\./, '');
  const mime = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };
  return mime[ext] || 'application/octet-stream';
}

router.get('/:id/file', async (req, res) => {
  try {
    const note = await Note.findOne(activeNoteFilter({ _id: req.params.id, userId: req.user._id }));
    if (!note) return res.status(404).json({ message: 'Note not found' });
    
    if (note.driveLink) {
      const fileId = extractDriveFileId(note.driveLink);
      if (!fileId) return res.status(400).json({ message: 'Invalid Google Drive link' });
      
      try {
        const fetchResponse = await fetchDriveStream(fileId);
        const contentType = fetchResponse.headers.get('content-type') || note.mimeType || 'application/pdf';
        const contentLength = fetchResponse.headers.get('content-length');
        const dispName = note.originalName || 'drive_file';
        
        res.setHeader('Content-Type', contentType);
        if (contentLength) res.setHeader('Content-Length', contentLength);
        res.setHeader('Content-Disposition', 'inline; filename="' + sanitizeFilenameForHeader(dispName) + '"');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Type, Content-Disposition');
        
        return Readable.fromWeb(fetchResponse.body).pipe(res);
      } catch (err) {
        return res.status(500).json({ message: err.message });
      }
    }
    
    if (!note.fileName) return res.status(404).json({ message: 'No file for this note' });
    if (note.fileUrl) {
      try {
        const fetchRes = await fetch(note.fileUrl);
        if (!fetchRes.ok) throw new Error('Failed to fetch from cloud storage');
        const contentType = fetchRes.headers.get('content-type') || note.mimeType || 'application/pdf';
        const contentLength = fetchRes.headers.get('content-length');
        const dispName = note.originalName || note.fileName || 'file';
        
        res.setHeader('Content-Type', contentType);
        if (contentLength) res.setHeader('Content-Length', contentLength);
        res.setHeader('Content-Disposition', 'inline; filename="' + sanitizeFilenameForHeader(dispName) + '"');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Type, Content-Disposition');
        
        return Readable.fromWeb(fetchRes.body).pipe(res);
      } catch (err) {
        return res.status(500).json({ message: err.message });
      }
    }
    const filePath = getUploadPath(note.fileName);
    if (!fs.existsSync(filePath)) return res.status(404).json({ message: 'File not found' });
    const stat = fs.statSync(filePath);
    const contentType = getMimeType(note);
    const dispName = note.originalName || note.fileName || 'file';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Content-Disposition', 'inline; filename="' + sanitizeFilenameForHeader(dispName) + '"');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Type, Content-Disposition');
    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  } catch (err) {
    console.error('File fetch error:', err);
    res.status(500).json({ message: err.message || 'Failed to get file' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    await ensureUserFolderStructure(req.user._id);
    const note = await Note.findOne(activeNoteFilter({ _id: req.params.id, userId: req.user._id })).populate('userId', 'name');
    if (!note) return res.status(404).json({ message: 'Note not found' });
    res.json(note);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to get note' });
  }
});

router.post('/', uploadPdf.single('file'), async (req, res) => {
  try {
    const hasFile = !!req.file;
    const driveLink = req.body.driveLink ? req.body.driveLink.trim() : null;
    const { uncategorizedFolder } = await ensureUserFolderStructure(req.user._id);
    const requestedFolderId = req.body.folderId && req.body.folderId !== 'null'
      ? String(req.body.folderId)
      : null;

    if (requestedFolderId && !mongoose.Types.ObjectId.isValid(requestedFolderId)) {
      return res.status(400).json({ message: 'Folder not found' });
    }
    if (requestedFolderId && !(await Folder.exists({ _id: requestedFolderId, userId: req.user._id }))) {
      return res.status(400).json({ message: 'Folder not found' });
    }
    const folderId = requestedFolderId || uncategorizedFolder._id;
    
    if (!hasFile && !driveLink) return res.status(400).json({ message: 'PDF/image file OR Google Drive link is required' });
    if (req.body.communitySpaceId && !(await communitySpaceExists(req.body.communitySpaceId))) {
      return res.status(400).json({ message: 'Community space not found' });
    }
    
    const limitBytes = req.user.storageLimitBytes ?? DEFAULT_STORAGE_LIMIT_BYTES;
    const usedBytes = await getUsedStorageBytes(req.user._id);
    
    let fileName = null;
    let fileUrl = null;
    let originalName = '';
    let mimeType = 'application/pdf';
    let size = null;
    
    if (hasFile) {
      const newTotal = usedBytes + (req.file.size ?? 0);
      if (newTotal > limitBytes) {
        return res.status(413).json({
          message: formatStorageMessage(newTotal, limitBytes),
        });
      }
      if (!isCloudinaryConfigured) {
        return res.status(503).json({
          message: 'File upload is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to server/.env.',
        });
      }
      const result = await uploadBufferToCloudinary(req.file.buffer, req.file.mimetype);
      const uploadedBytes = result.bytes || req.file.size || 0;
      // Re-check right after the (slow) Cloudinary upload, before writing the
      // note — shrinks the window where two concurrent uploads could both
      // pass the earlier check and put the user over quota. Not fully atomic
      // without a transaction/lock, but the DB write below is fast, so this
      // closes almost all of the race.
      const usedBytesNow = await getUsedStorageBytes(req.user._id);
      const actualNewTotal = usedBytesNow + uploadedBytes;
      if (actualNewTotal > limitBytes) {
        try { await destroyCloudinaryAsset(result.public_id, getResourceType(req.file.mimetype)); } catch {}
        return res.status(413).json({
          message: formatStorageMessage(actualNewTotal, limitBytes),
        });
      }
      fileName = result.public_id;
      fileUrl = result.secure_url;
      originalName = req.file.originalname || '';
      mimeType = req.file.mimetype || 'application/pdf';
      size = uploadedBytes || null;
    } else {
      if (!extractDriveFileId(driveLink)) return res.status(400).json({ message: 'Invalid Google Drive link format' });
      originalName = 'Drive File';
    }
    
    const title = (req.body.title || (hasFile ? req.file.originalname : 'Drive Note')).trim() || 'Untitled';
    const description = (req.body.description || '').trim();
    const isPublic = req.body.isPublic === 'true' || req.body.isPublic === true;
    
    const communitySpaceId = req.body.communitySpaceId || null;
    const communityTopic = req.body.communityTopic ? req.body.communityTopic.trim() : null;
    const status = communitySpaceId ? 'pending' : 'approved';
    
    const note = await Note.create({
      title,
      description: description || '',
      fileName,
      fileUrl,
      driveLink,
      originalName,
      mimeType,
      size,
      userId: req.user._id,
      folderId: folderId || null,
      isPublic,
      communitySpaceId,
      communityTopic,
      status
    });
    res.status(201).json(note);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to create note' });
  }
});

// PUT /api/notes/:id/contribute - Contribute an existing note to a community space
router.put('/:id/contribute', async (req, res) => {
  try {
    const { communitySpaceId, communityTopic, title, description } = req.body;
    if (!communitySpaceId || !communityTopic) {
      return res.status(400).json({ message: 'communitySpaceId and communityTopic are required' });
    }
    if (!(await communitySpaceExists(communitySpaceId))) {
      return res.status(400).json({ message: 'Community space not found' });
    }

    const note = await Note.findOne(activeNoteFilter({ _id: req.params.id, userId: req.user._id }));
    if (!note) return res.status(404).json({ message: 'Note not found' });

    // Mark as pending and link to community space
    note.communitySpaceId = communitySpaceId;
    note.communityTopic = communityTopic.trim();
    if (title !== undefined) note.title = title.trim();
    if (description !== undefined) note.description = description.trim();
    note.status = 'pending';
    await note.save();
    res.json(note);
  } catch (err) {
    console.error('[noteRoutes] PUT /:id/contribute error:', err);
    res.status(500).json({ message: err.message || 'Failed to contribute note' });
  }
});

// PUT /api/notes/:id/uncontribute - Remove an existing note from a community space
router.put('/:id/uncontribute', async (req, res) => {
  try {
    const note = await Note.findOne(activeNoteFilter({ _id: req.params.id, userId: req.user._id }));
    if (!note) return res.status(404).json({ message: 'Note not found' });

    // Unlink from community space
    note.communitySpaceId = undefined;
    note.communityTopic = undefined;

    // Status can optionally be reverted to 'approved' so it just sits in the user's manage page normally
    // but the default flow sets new personal notes to 'approved' anyway.
    note.status = 'approved';
    await note.save();
    res.json(note);
  } catch (err) {
    console.error('[noteRoutes] PUT /:id/uncontribute error:', err);
    res.status(500).json({ message: err.message || 'Failed to remove note from community' });
  }
});

// Keep fixed PUT endpoints before /:id so Express does not treat their names as note ids.
router.put('/bulk-move', async (req, res) => {
  try {
    const { noteIds, folderId } = req.body;
    if (!Array.isArray(noteIds) || noteIds.length === 0) {
      return res.status(400).json({ message: 'noteIds array is required' });
    }
    const { uncategorizedFolder } = await ensureUserFolderStructure(req.user._id);
    const targetFolderId = folderId && folderId !== 'null'
      ? String(folderId)
      : uncategorizedFolder._id;
    if (targetFolderId && !mongoose.Types.ObjectId.isValid(targetFolderId)) {
      return res.status(400).json({ message: 'Folder not found' });
    }
    if (targetFolderId && !(await Folder.exists({ _id: targetFolderId, userId: req.user._id }))) {
      return res.status(400).json({ message: 'Folder not found' });
    }
    const result = await Note.updateMany(
      activeNoteFilter({ _id: { $in: noteIds }, userId: req.user._id }),
      { $set: { folderId: targetFolderId } }
    );
    res.json({ message: `${result.modifiedCount} note(s) moved` });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to bulk move' });
  }
});

router.put('/bulk-visibility', async (req, res) => {
  try {
    const { noteIds, isPublic } = req.body;
    if (!Array.isArray(noteIds) || noteIds.length === 0) {
      return res.status(400).json({ message: 'noteIds array is required' });
    }
    const result = await Note.updateMany(
      activeNoteFilter({ _id: { $in: noteIds }, userId: req.user._id }),
      { $set: { isPublic: !!isPublic } }
    );
    res.json({ message: `${result.modifiedCount} note(s) updated` });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to bulk update visibility' });
  }
});

router.put('/:id', uploadPdf.single('file'), async (req, res) => {
  try {
    const { uncategorizedFolder } = await ensureUserFolderStructure(req.user._id);
    const note = await Note.findOne(activeNoteFilter({ _id: req.params.id, userId: req.user._id }));
    if (!note) return res.status(404).json({ message: 'Note not found' });

    const title = req.body.title !== undefined ? req.body.title.trim() : note.title;
    if (title) note.title = title;
    if (req.body.description !== undefined) note.description = (req.body.description || '').trim();
    if (req.body.folderId !== undefined) {
      const folderId = req.body.folderId && req.body.folderId !== 'null'
        ? String(req.body.folderId)
        : uncategorizedFolder._id;
      if (folderId && !mongoose.Types.ObjectId.isValid(folderId)) {
        return res.status(400).json({ message: 'Folder not found' });
      }
      if (folderId && !(await Folder.exists({ _id: folderId, userId: req.user._id }))) {
        return res.status(400).json({ message: 'Folder not found' });
      }
      note.folderId = folderId;
    }
    if (req.body.isPublic !== undefined) note.isPublic = req.body.isPublic === 'true' || req.body.isPublic === true;

    const driveLink = req.body.driveLink ? req.body.driveLink.trim() : null;

    if (req.file) {
      const limitBytes = req.user.storageLimitBytes ?? DEFAULT_STORAGE_LIMIT_BYTES;
      const usedBytes = await getUsedStorageBytes(req.user._id);
      const currentNoteSize = note.size ?? 0;
      const newTotal = usedBytes - currentNoteSize + (req.file.size ?? 0);
      if (newTotal > limitBytes) {
        return res.status(413).json({
          message: formatStorageMessage(newTotal, limitBytes),
        });
      }
      if (!isCloudinaryConfigured) {
        return res.status(503).json({
          message: 'File upload is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to server/.env.',
        });
      }
      const oldPublicId = note.fileName;
      const hadCloudinary = !!note.fileUrl;
      let result;
      try {
        result = await uploadBufferToCloudinary(req.file.buffer, req.file.mimetype);
      } catch (uploadErr) {
        return res.status(500).json({ message: uploadErr.message || 'Failed to upload file' });
      }
      const uploadedBytes = result.bytes || req.file.size || 0;
      // Re-check right after the (slow) upload, before touching the old
      // asset or saving — shrinks the storage-quota race window (see POST /).
      const usedBytesNow = await getUsedStorageBytes(req.user._id);
      const actualNewTotal = usedBytesNow - currentNoteSize + uploadedBytes;
      if (actualNewTotal > limitBytes) {
        try { await destroyCloudinaryAsset(result.public_id, getResourceType(req.file.mimetype)); } catch {}
        return res.status(413).json({
          message: formatStorageMessage(actualNewTotal, limitBytes),
        });
      }
      if (hadCloudinary && !note.driveLink) {
        try {
          await destroyCloudinaryAsset(oldPublicId, getResourceType(note.mimeType));
        } catch {}
      } else if (note.fileName && !note.driveLink) {
        const oldPath = getUploadPath(oldPublicId);
        if (fs.existsSync(oldPath)) {
          try { fs.unlinkSync(oldPath); } catch {}
        }
      }
      note.fileName = result.public_id;
      note.fileUrl = result.secure_url;
      note.driveLink = null;
      note.originalName = req.file.originalname || '';
      note.mimeType = req.file.mimetype || note.mimeType || 'application/pdf';
      note.size = result.bytes || req.file.size || note.size || null;
    } else if (driveLink) {
      if (!extractDriveFileId(driveLink)) return res.status(400).json({ message: 'Invalid Google Drive link format' });
      
      if (note.fileUrl && !note.driveLink) {
        try {
          await destroyCloudinaryAsset(note.fileName, getResourceType(note.mimeType));
        } catch {}
      } else if (note.fileName && !note.driveLink) {
        const oldPath = getUploadPath(note.fileName);
        if (fs.existsSync(oldPath)) {
          try { fs.unlinkSync(oldPath); } catch {}
        }
      }
      
      note.driveLink = driveLink;
      note.fileName = null;
      note.fileUrl = null;
      note.originalName = 'Drive File';
      note.mimeType = 'application/pdf';
      note.size = null;
    }

    await note.save();
    res.json(note);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to update note' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const note = await Note.findOne({ _id: req.params.id, userId: req.user._id, deletedAt: null });
    if (!note) return res.status(404).json({ message: 'Note not found' });
    // Soft-delete: move to trash
    note.deletedAt = new Date();
    await note.save();
    res.json({ message: 'Note moved to trash' });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to delete note' });
  }
});

// GET /api/notes/trash - List trashed notes (and auto-purge >30 days old)
router.get('/trash/list', async (req, res) => {
  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    // Auto-purge old trash
    const oldNotes = await Note.find({ userId: req.user._id, deletedAt: { $lt: thirtyDaysAgo } });
    for (const note of oldNotes) {
      if (note.fileUrl) {
        try { await destroyCloudinaryAsset(note.fileName, getResourceType(note.mimeType)); } catch {}
      } else if (note.fileName) {
        const filePath = getUploadPath(note.fileName);
        if (fs.existsSync(filePath)) { try { fs.unlinkSync(filePath); } catch {} }
      }
    }
    if (oldNotes.length > 0) {
      const oldNoteIds = oldNotes.map((note) => note._id);
      await Note.deleteMany({ _id: { $in: oldNoteIds }, userId: req.user._id, deletedAt: { $lt: thirtyDaysAgo } });
      const remaining = await Note.find({ _id: { $in: oldNoteIds } }).select('_id').lean();
      const remainingIds = new Set(remaining.map((note) => String(note._id)));
      const deletedIds = oldNoteIds.filter((id) => !remainingIds.has(String(id)));
      if (deletedIds.length) await CommunityVote.deleteMany({ noteId: { $in: deletedIds } });
    }

    const notes = await Note.find({ userId: req.user._id, deletedAt: { $ne: null } })
      .sort({ deletedAt: -1 })
      .lean();
    res.json(notes);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to list trash' });
  }
});

// PUT /api/notes/trash/restore/:id - Restore a trashed note
router.put('/trash/restore/:id', async (req, res) => {
  try {
    const { uncategorizedFolder } = await ensureUserFolderStructure(req.user._id);
    const note = await Note.findOne({ _id: req.params.id, userId: req.user._id, deletedAt: { $ne: null } });
    if (!note) return res.status(404).json({ message: 'Note not found in trash' });
    note.deletedAt = null;
    if (!note.folderId) note.folderId = uncategorizedFolder._id;
    await note.save();
    res.json({ message: 'Note restored' });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to restore note' });
  }
});

// DELETE /api/notes/trash/purge/:id - Permanently delete a trashed note
router.delete('/trash/purge/:id', async (req, res) => {
  try {
    const note = await Note.findOne({ _id: req.params.id, userId: req.user._id, deletedAt: { $ne: null } });
    if (!note) return res.status(404).json({ message: 'Note not found in trash' });
    if (note.driveLink) {
      // No external file to delete
    } else if (note.fileUrl) {
      try { await destroyCloudinaryAsset(note.fileName, getResourceType(note.mimeType)); } catch {}
    } else if (note.fileName) {
      const filePath = getUploadPath(note.fileName);
      if (fs.existsSync(filePath)) { try { fs.unlinkSync(filePath); } catch {} }
    }
    const deletion = await Note.deleteOne({ _id: note._id, userId: req.user._id, deletedAt: { $ne: null } });
    if (!deletion.deletedCount) return res.status(404).json({ message: 'Note not found in trash' });
    await CommunityVote.deleteMany({ noteId: note._id });
    res.json({ message: 'Note permanently deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to purge note' });
  }
});

// POST /api/notes/trash/empty - Empty entire trash
router.post('/trash/empty', async (req, res) => {
  try {
    const notes = await Note.find({ userId: req.user._id, deletedAt: { $ne: null } });
    for (const note of notes) {
      if (note.driveLink) {
        // No external file
      } else if (note.fileUrl) {
        try { await destroyCloudinaryAsset(note.fileName, getResourceType(note.mimeType)); } catch {}
      } else if (note.fileName) {
        const filePath = getUploadPath(note.fileName);
        if (fs.existsSync(filePath)) { try { fs.unlinkSync(filePath); } catch {} }
      }
    }
    const noteIds = notes.map((note) => note._id);
    await Note.deleteMany({ _id: { $in: noteIds }, userId: req.user._id, deletedAt: { $ne: null } });
    const remaining = noteIds.length
      ? await Note.find({ _id: { $in: noteIds } }).select('_id').lean()
      : [];
    const remainingIds = new Set(remaining.map((note) => String(note._id)));
    const deletedIds = noteIds.filter((id) => !remainingIds.has(String(id)));
    if (deletedIds.length) await CommunityVote.deleteMany({ noteId: { $in: deletedIds } });
    res.json({ message: `${notes.length} note(s) permanently deleted` });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to empty trash' });
  }
});
// POST /api/notes/bulk-delete - Bulk move notes to trash (soft-delete, same as single DELETE /:id)
router.post('/bulk-delete', async (req, res) => {
  try {
    const { noteIds } = req.body;
    if (!Array.isArray(noteIds) || noteIds.length === 0) {
      return res.status(400).json({ message: 'noteIds array is required' });
    }
    const result = await Note.updateMany(
      { _id: { $in: noteIds }, userId: req.user._id, deletedAt: null },
      { $set: { deletedAt: new Date() } }
    );
    res.json({ message: `${result.modifiedCount} note(s) moved to trash` });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to bulk delete' });
  }
});

export default router;
