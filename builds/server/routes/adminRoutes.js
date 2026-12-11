import express from 'express';
import mongoose from 'mongoose';
import fs from 'fs';
import { Readable } from 'stream';
import User from '../models/User.js';
import Note from '../models/Note.js';
import Folder from '../models/Folder.js';
import CommunitySpace from '../models/CommunitySpace.js';
import CommunityCategory from '../models/CommunityCategory.js';
import Comment from '../models/Comment.js';
import Annotation from '../models/Annotation.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { adminMiddleware } from '../middleware/adminMiddleware.js';
import { getUploadPath } from '../middleware/uploadMiddleware.js';
import { getResourceType, destroyCloudinaryAsset } from '../lib/cloudinaryNotes.js';
import { getUsedStorageBytes } from '../lib/storageHelper.js';
import { fetchDriveStream, extractDriveFileId, driveErrorResponse } from '../lib/driveHelper.js';
import { setNoteFileHeaders } from '../lib/http.js';
import { activeNoteFilter, approvedCommunityNoteFilter } from '../lib/noteVisibility.js';
import { rejectInvalidObjectId } from '../lib/objectIdParam.js';

const DEFAULT_STORAGE_LIMIT_BYTES = 50 * 1024 * 1024; // 50 MB


const router = express.Router();
router.param('id', rejectInvalidObjectId);
router.param('userId', rejectInvalidObjectId);
router.use(authMiddleware);
router.use(adminMiddleware);

// GET /api/admin/stats - dashboard totals (total users, notes, storage)
router.get('/stats', async (req, res) => {
  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [totalUsers, totalNotesResult, dailyUsers, dailyNotes] = await Promise.all([
      User.countDocuments(),
      Note.aggregate([{
        $group: {
          _id: null,
          count: { $sum: 1 },
          usedBytes: {
            $sum: {
              $cond: [
                { $in: [{ $ifNull: ['$driveLink', null] }, [null, '']] },
                { $ifNull: ['$size', 0] },
                0,
              ],
            },
          },
        },
      }]),
      User.aggregate([
        { $match: { createdAt: { $gte: thirtyDaysAgo } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } }
      ]),
      Note.aggregate([
        { $match: { createdAt: { $gte: thirtyDaysAgo } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } }
      ])
    ]);
    const totalNotes = totalNotesResult[0]?.count ?? 0;
    const totalUsedBytes = totalNotesResult[0]?.usedBytes ?? 0;
    res.json({ totalUsers, totalNotes, totalUsedBytes, dailyUsers, dailyNotes });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to load stats' });
  }
});

// GET /api/admin/users - list users with note count and storage (paginated)
router.get('/users', async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const search = (req.query.search || '').trim();

    const filter = {};
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
      ];
    }

    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select('name email createdAt role storageLimitBytes')
        .sort({ name: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);

    const userIds = users.map((u) => u._id);
    const counts = await Note.aggregate([
      { $match: { userId: { $in: userIds } } },
      {
        $group: {
          _id: '$userId',
          count: { $sum: 1 },
          usedBytes: {
            $sum: {
              $cond: [
                { $in: [{ $ifNull: ['$driveLink', null] }, [null, '']] },
                { $ifNull: ['$size', 0] },
                0,
              ],
            },
          },
        },
      },
    ]);
    const byUser = Object.fromEntries(counts.map((c) => [String(c._id), { count: c.count, usedBytes: c.usedBytes ?? 0 }]));

    const list = users.map((u) => ({
      _id: u._id,
      name: u.name,
      email: u.email,
      createdAt: u.createdAt,
      role: u.role,
      noteCount: byUser[String(u._id)]?.count ?? 0,
      usedBytes: byUser[String(u._id)]?.usedBytes ?? 0,
      storageLimitBytes: u.storageLimitBytes ?? DEFAULT_STORAGE_LIMIT_BYTES,
    }));

    res.json({ users: list, total, page, limit });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to list users' });
  }
});

// GET /api/admin/users/:userId - single user with paginated notes and storage
router.get('/users/:userId', async (req, res) => {
  try {
    const notesPage = Math.max(1, parseInt(req.query.notesPage, 10) || 1);
    const notesLimit = Math.min(100, Math.max(1, parseInt(req.query.notesLimit, 10) || 10));

    const user = await User.findById(req.params.userId).select('-password').lean();
    if (!user) return res.status(404).json({ message: 'User not found' });
    const usedBytes = await getUsedStorageBytes(req.params.userId);
    const storageLimitBytes = user.storageLimitBytes ?? DEFAULT_STORAGE_LIMIT_BYTES;

    const [notesTotal, notes] = await Promise.all([
      Note.countDocuments({ userId: req.params.userId }),
      Note.find({ userId: req.params.userId })
        .select('title originalName mimeType size isPublic listedOnExplore createdAt fileName fileUrl')
        .sort({ createdAt: -1 })
        .skip((notesPage - 1) * notesLimit)
        .limit(notesLimit)
        .lean(),
    ]);

    res.json({
      user: { ...user, storageLimitBytes },
      usedBytes,
      notes,
      notesTotal,
      notesPage,
      notesLimit,
    });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to get user' });
  }
});

// PUT /api/admin/users/:userId - update user (storage limit, profileListedOnExplore)
router.put('/users/:userId', async (req, res) => {
  try {
    const userId = req.params.userId;
    const update = {};
    if (typeof req.body.storageLimitBytes === 'number') {
      if (req.body.storageLimitBytes < 0) {
        return res.status(400).json({ message: 'storageLimitBytes must be non-negative' });
      }
      update.storageLimitBytes = req.body.storageLimitBytes;
    }
    if (typeof req.body.profileListedOnExplore === 'boolean') {
      update.profileListedOnExplore = req.body.profileListedOnExplore;
    }
    if (Object.keys(update).length === 0) {
      const user = await User.findById(userId).select('-password').lean();
      if (!user) return res.status(404).json({ message: 'User not found' });
      return res.json({ user });
    }
    const user = await User.findByIdAndUpdate(userId, update, { new: true }).select('-password').lean();
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ user });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to update user' });
  }
});

// DELETE /api/admin/users/:userId - delete user and cascade
router.delete('/users/:userId', async (req, res) => {
  try {
    const userId = req.params.userId;
    if (String(userId) === String(req.user._id)) {
      return res.status(400).json({ message: 'Cannot delete your own account' });
    }
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const notes = await Note.find({ userId }).lean();
    const noteIds = notes.map((n) => n._id);

    // Clean up cross-collection references before removing the notes/user
    // themselves, so deleting a user doesn't leave orphaned comments/
    // annotations, or stale community-space membership behind.
    await Comment.deleteMany({ $or: [{ userId }, { noteId: { $in: noteIds } }] });
    await Annotation.deleteMany({ $or: [{ userId }, { noteId: { $in: noteIds } }] });
    await CommunitySpace.updateMany(
      { members: userId },
      { $pull: { members: userId }, $inc: { membersCount: -1 } }
    );

    for (const note of notes) {
      if (note.fileUrl && note.fileName) {
        try {
          await destroyCloudinaryAsset(note.fileName, getResourceType(note.mimeType));
        } catch {}
      }
      await Note.deleteOne({ _id: note._id });
    }
    await Folder.deleteMany({ userId });
    await User.deleteOne({ _id: userId });
    res.json({ message: 'User deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to delete user' });
  }
});

// GET /api/admin/notes/:id - get note by id (admin only, any user's note)
router.get('/notes/:id', async (req, res) => {
  try {
    const note = await Note.findById(req.params.id).populate('userId', 'name email').lean();
    if (!note) return res.status(404).json({ message: 'Note not found' });
    res.json(note);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to get note' });
  }
});

// PATCH /api/admin/notes/:id - update note listedOnExplore (admin only)
router.patch('/notes/:id', async (req, res) => {
  try {
    const noteId = req.params.id;
    if (typeof req.body.listedOnExplore !== 'boolean') {
      return res.status(400).json({ message: 'listedOnExplore must be a boolean' });
    }
    const note = await Note.findByIdAndUpdate(
      noteId,
      { listedOnExplore: req.body.listedOnExplore },
      { new: true }
    )
      .populate('userId', 'name email')
      .lean();
    if (!note) return res.status(404).json({ message: 'Note not found' });
    res.json(note);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to update note' });
  }
});

// GET /api/admin/notes/:id/file - serve file for note (admin only)
router.get('/notes/:id/file', async (req, res) => {
  try {
    const note = await Note.findById(req.params.id).lean();
    if (!note) return res.status(404).json({ message: 'Note not found' });
    
    if (note.driveLink) {
      const fileId = extractDriveFileId(note.driveLink);
      if (!fileId) return res.status(400).json({ message: 'Invalid Google Drive link' });
      
      try {
        const fetchResponse = await fetchDriveStream(fileId);
        const contentLength = fetchResponse.headers.get('content-length');
        setNoteFileHeaders(res, note, { contentLength, fileName: note.originalName || 'drive_file' });
        
        return Readable.fromWeb(fetchResponse.body).pipe(res);
      } catch (err) {
        const { status, message } = driveErrorResponse(err);
        return res.status(status).json({ message });
      }
    }
    
    if (!note.fileName) return res.status(404).json({ message: 'No file for this note' });
    if (note.fileUrl) {
      try {
        const fetchRes = await fetch(note.fileUrl);
        if (!fetchRes.ok) throw new Error('Failed to fetch from cloud storage');
        const contentLength = fetchRes.headers.get('content-length');
        setNoteFileHeaders(res, note, { contentLength, fileName: note.originalName || note.fileName || 'file' });
        
        return Readable.fromWeb(fetchRes.body).pipe(res);
      } catch (err) {
        return res.status(500).json({ message: err.message });
      }
    }
    const filePath = getUploadPath(note.fileName);
    if (!fs.existsSync(filePath)) return res.status(404).json({ message: 'File not found' });
    const stat = fs.statSync(filePath);
    setNoteFileHeaders(res, note, { contentLength: stat.size, fileName: note.originalName || note.fileName || 'file' });
    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to get file' });
  }
});

// DELETE /api/admin/notes - bulk delete notes (body: { noteIds: string[] })
router.delete('/notes', async (req, res) => {
  try {
    const noteIds = Array.isArray(req.body.noteIds) ? req.body.noteIds : [];
    if (noteIds.length === 0) {
      return res.status(400).json({ message: 'noteIds array is required' });
    }
    const deleted = [];
    for (const id of noteIds) {
      const note = await Note.findById(id).lean();
      if (!note) continue;
      if (note.fileUrl && note.fileName) {
        try {
          await destroyCloudinaryAsset(note.fileName, getResourceType(note.mimeType));
        } catch {}
      }
      await Note.deleteOne({ _id: id });
      deleted.push(id);
    }
    res.json({ message: 'Notes deleted', deleted, count: deleted.length });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to delete notes' });
  }
});

// --- Community Spaces Management ---

router.get('/community-spaces', async (req, res) => {
  try {
    const spaces = await CommunitySpace.find().sort({ createdAt: -1 }).lean();
    res.json(spaces);
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch community spaces' });
  }
});

// Editable fields only — deliberately excludes adminId (set once, at
// creation), members/membersCount (only ever changed via toggle-join).
const COMMUNITY_SPACE_EDITABLE_FIELDS = ['name', 'code', 'icon', 'description', 'topics', 'category', 'color', 'tags', 'rules'];

function pickCommunitySpaceFields(body) {
  const picked = {};
  for (const field of COMMUNITY_SPACE_EDITABLE_FIELDS) {
    if (body[field] !== undefined) picked[field] = body[field];
  }
  return picked;
}

router.post('/community-spaces', async (req, res) => {
  try {
    const space = await CommunitySpace.create({
      ...pickCommunitySpaceFields(req.body),
      adminId: req.user._id
    });
    res.status(201).json(space);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to create community space' });
  }
});

router.put('/community-spaces/:id', async (req, res) => {
  try {
    const space = await CommunitySpace.findByIdAndUpdate(req.params.id, pickCommunitySpaceFields(req.body), { new: true });
    if (!space) return res.status(404).json({ message: 'Space not found' });
    res.json(space);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to update space' });
  }
});

router.delete('/community-spaces/:id', async (req, res) => {
  try {
    const affectedNotes = await Note.find({ communitySpaceId: req.params.id }).select('_id').lean();
    const affectedNoteIds = affectedNotes.map((n) => n._id);

    await CommunitySpace.findByIdAndDelete(req.params.id);
    // Unlink notes from the deleted space while preserving owner/admin grants.
    await Note.updateMany(
      { communitySpaceId: req.params.id },
      { $set: { status: 'approved', communitySpaceId: null, communityTopic: null } }
    );
    // Their comment threads no longer have a reachable community context.
    if (affectedNoteIds.length) {
      await Comment.deleteMany({ noteId: { $in: affectedNoteIds } });
    }
    res.json({ message: 'Deleted community space' });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete space' });
  }
});

router.get('/community-spaces/:id/notes', async (req, res) => {
  try {
    const notes = await Note.find(approvedCommunityNoteFilter({ communitySpaceId: req.params.id }))
      .populate('userId', 'name email')
      .sort({ createdAt: -1 })
      .lean();
    res.json(notes);
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch notes for community' });
  }
});

// --- Community notes: bulk move and remove (admin moderation) ---

// Invalid ids are dropped, so a bad id can't make Mongoose throw a CastError.
function validNoteIds(value) {
  return Array.isArray(value) ? value.filter((id) => mongoose.Types.ObjectId.isValid(id)) : [];
}

// Only notes that are in Community now; personal notes are never touched.
function communityNotesFilter(noteIds) {
  return activeNoteFilter({ _id: { $in: noteIds }, communitySpaceId: { $ne: null } });
}

// PUT /api/admin/community-notes/move - move notes to another space and/or topic; review status is kept.
router.put('/community-notes/move', async (req, res) => {
  try {
    const noteIds = validNoteIds(req.body.noteIds);
    if (noteIds.length === 0) return res.status(400).json({ message: 'No notes selected' });
    const spaceId = String(req.body.communitySpaceId || '');
    const topic = typeof req.body.communityTopic === 'string' ? req.body.communityTopic.trim() : '';
    const space = mongoose.Types.ObjectId.isValid(spaceId)
      ? await CommunitySpace.findById(spaceId).select('topics').lean()
      : null;
    if (!space) return res.status(400).json({ message: 'Community space not found' });
    // "Other" is always offered: it holds notes whose topic isn't in the space's list.
    if (!topic || ![...(space.topics || []), 'Other'].includes(topic)) {
      return res.status(400).json({ message: 'Pick one of the space’s topics' });
    }
    const result = await Note.updateMany(
      communityNotesFilter(noteIds),
      { $set: { communitySpaceId: space._id, communityTopic: topic } }
    );
    res.json({ message: `${result.matchedCount} note(s) moved`, count: result.matchedCount });
  } catch (err) {
    res.status(500).json({ message: 'Failed to move notes' });
  }
});

// PUT /api/admin/community-notes/remove - take notes out of Community; they stay in their owners' files.
router.put('/community-notes/remove', async (req, res) => {
  try {
    const noteIds = validNoteIds(req.body.noteIds);
    if (noteIds.length === 0) return res.status(400).json({ message: 'No notes selected' });
    // Same result as the owner's "Remove from Community" (PUT /api/notes/:id/uncontribute).
    const result = await Note.updateMany(
      communityNotesFilter(noteIds),
      { $set: { communitySpaceId: null, communityTopic: null, status: 'approved' } }
    );
    res.json({ message: `${result.matchedCount} note(s) removed from Community`, count: result.matchedCount });
  } catch (err) {
    res.status(500).json({ message: 'Failed to remove notes from Community' });
  }
});

// --- Pending Community Requests ---

router.get('/community-requests', async (req, res) => {
  try {
    const pendingNotes = await Note.find(activeNoteFilter({ status: 'pending', communitySpaceId: { $ne: null } }))
      .populate('userId', 'name email')
      .populate('communitySpaceId', 'name code')
      .sort({ createdAt: -1 })
      .lean();
    res.json(pendingNotes);
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch pending requests' });
  }
});

router.put('/community-requests/bulk-review', async (req, res) => {
  try {
    const { noteIds, status } = req.body;
    if (!Array.isArray(noteIds) || noteIds.length === 0) {
      return res.status(400).json({ message: 'No notes selected' });
    }
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }
    await Note.updateMany(
      { _id: { $in: noteIds } },
      { $set: { status } }
    );
    res.json({ message: `Successfully ${status} ${noteIds.length} requests` });
  } catch (err) {
    res.status(500).json({ message: 'Failed to bulk update requests' });
  }
});

router.put('/community-requests/:id', async (req, res) => {
  try {
    const { status } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }
    const note = await Note.findByIdAndUpdate(req.params.id, { status }, { new: true })
      .populate('userId', 'name')
      .populate('communitySpaceId', 'name');
    if (!note) return res.status(404).json({ message: 'Note not found' });
    res.json(note);
  } catch (err) {
    res.status(500).json({ message: 'Failed to update request status' });
  }
});

// === COMMUNITY CATEGORY ROUTES === //

router.get('/community-categories', async (req, res) => {
  try {
    const categories = await CommunityCategory.find().sort({ name: 1 }).lean();
    res.json(categories);
  } catch (err) {
    res.status(500).json({ message: 'Failed to load categories' });
  }
});

router.post('/community-categories', async (req, res) => {
  try {
    const name = req.body.name?.trim();
    if (!name) return res.status(400).json({ message: 'Category name required' });
    let category = await CommunityCategory.findOne({ name });
    if (!category) {
      category = await CommunityCategory.create({ name });
    }
    res.status(201).json(category);
  } catch (err) {
    res.status(500).json({ message: 'Failed to create category' });
  }
});

router.delete('/community-categories/name/:name', async (req, res) => {
  try {
    const categoryName = req.params.name;
    if (categoryName === 'General') return res.status(400).json({ message: 'Cannot delete General category' });

    // Reassign all spaces using this category to 'General'
    await CommunitySpace.updateMany(
      { category: categoryName },
      { $set: { category: 'General' } }
    );

    await CommunityCategory.findOneAndDelete({ name: categoryName });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ message: 'Failed to delete category' });
  }
});

export default router;
