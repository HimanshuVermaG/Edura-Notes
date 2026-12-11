import express from 'express';
import mongoose from 'mongoose';
import fs from 'fs';
import { Readable } from 'stream';
import Note from '../models/Note.js';
import User from '../models/User.js';
import Folder from '../models/Folder.js';
import NoteView from '../models/NoteView.js';
import DailyViews from '../models/DailyViews.js';
import { optionalAuthMiddleware } from '../middleware/authMiddleware.js';
import { getUploadPath } from '../middleware/uploadMiddleware.js';
import { fetchDriveStream, extractDriveFileId, driveErrorResponse } from '../lib/driveHelper.js';
import { setNoteFileHeaders } from '../lib/http.js';
import { approvedCommunityNoteFilter, publicNoteFilter, toPublicNote } from '../lib/noteVisibility.js';
import { CRAWLER_UA, dayKey, lastNDays, viewerKey } from '../lib/viewStats.js';
import { rejectInvalidObjectId } from '../lib/objectIdParam.js';


const router = express.Router();
router.param('id', rejectInvalidObjectId);
router.param('userId', rejectInvalidObjectId);

// Base URL for absolute <loc> entries in the sitemap. Falls back to the same
// domain used in client/index.html and client/src/utils/seo.js if
// CLIENT_ORIGIN isn't set in the server's env — set CLIENT_ORIGIN there for
// real, this fallback is just a safety net.
const SITE_ORIGIN = (process.env.CLIENT_ORIGIN || 'https://noteshandling.zya.me').split(',')[0].trim().replace(/\/$/, '');

function xmlEscape(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

function urlEntry(loc, lastmod) {
  return `  <url>\n    <loc>${xmlEscape(loc)}</loc>${lastmod ? `\n    <lastmod>${new Date(lastmod).toISOString()}</lastmod>` : ''}\n  </url>`;
}

// GET /api/public/sitemap.xml — lists every currently-public page: the fixed
// static routes plus every visible note and profile. Reuses the same
// visibility rule as the rest of this file (isPublic / listedOnExplore /
// approved-community) so nothing private ever ends up here.
router.get('/sitemap.xml', async (req, res) => {
  try {
    const visibleNotes = await Note.find(publicNoteFilter()).select('_id userId updatedAt').lean();
    const exploreUsers = await User.find({ profileListedOnExplore: true }).select('_id updatedAt').lean();

    const profileMap = new Map();
    for (const u of exploreUsers) profileMap.set(String(u._id), u.updatedAt);
    for (const n of visibleNotes) {
      const uid = String(n.userId);
      if (!profileMap.has(uid) || n.updatedAt > profileMap.get(uid)) profileMap.set(uid, n.updatedAt);
    }

    const staticUrls = ['/', '/community', '/score-calculator', '/help', '/privacy', '/terms'].map((p) => urlEntry(`${SITE_ORIGIN}${p}`));
    const noteUrls = visibleNotes.map((n) => urlEntry(`${SITE_ORIGIN}/view/note/${n._id}`, n.updatedAt));
    const profileUrls = Array.from(profileMap.entries()).map(([uid, updatedAt]) => urlEntry(`${SITE_ORIGIN}/profile/${uid}`, updatedAt));

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...staticUrls, ...profileUrls, ...noteUrls].join('\n')}\n</urlset>\n`;

    res.set('Content-Type', 'application/xml');
    res.send(xml);
  } catch (err) {
    console.error('[publicRoutes] /sitemap.xml error:', err);
    res.status(500).json({ message: 'Failed to generate sitemap' });
  }
});

router.get('/profile/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    console.log(`[publicRoutes] GET /profile/${userId} called`);
    const user = await User.findById(userId).select('_id name profileListedOnExplore picture bio socialLinks').lean();
    if (!user) {
      console.log(`[publicRoutes] User not found for id: ${userId}`);
      return res.status(404).json({ message: 'User not found' });
    }

    const allFolders = await Folder.find({ userId }).sort({ order: 1, name: 1 }).lean();
    const notes = await Note.find(publicNoteFilter({ userId }))
      .populate('userId', 'name')
      .populate('folderId', 'name')
      .populate('communitySpaceId', 'name')
      .sort({ updatedAt: -1 })
      .lean();

    // Send only folders the profile shows: system folders plus every folder
    // holding a public note and its ancestors. Other folder names stay private.
    const folderById = new Map(allFolders.map((folder) => [String(folder._id), folder]));
    const shownIds = new Set();
    const keepWithAncestors = (id) => {
      while (id && folderById.has(String(id)) && !shownIds.has(String(id))) {
        shownIds.add(String(id));
        id = folderById.get(String(id)).parentId;
      }
    };
    notes.forEach((note) => keepWithAncestors(note.folderId?._id));
    allFolders.filter((folder) => folder.systemType).forEach((folder) => keepWithAncestors(folder._id));
    const folders = allFolders.filter((folder) => shownIds.has(String(folder._id)));

    const badges = [];
    if (notes.length >= 1) badges.push({ id: 'contributor', name: 'Contributor', color: '#10b981', icon: 'Star' });
    if (notes.length >= 5) badges.push({ id: 'bronze', name: 'Bronze Scholar', color: '#f59e0b', icon: 'Award' });
    if (notes.length >= 15) badges.push({ id: 'silver', name: 'Silver Sage', color: '#94a3b8', icon: 'Medal' });
    if (notes.length >= 50) badges.push({ id: 'gold', name: 'Gold Master', color: '#fbbf24', icon: 'Trophy' });

    res.json({ user: { _id: user._id, name: user.name, picture: user.picture || '', bio: user.bio, socialLinks: user.socialLinks, badges }, folders, notes: notes.map(toPublicNote) });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to load profile' });
  }
});

// GET /api/public/profile/:userId/stats — contribution and view numbers for the profile page.
router.get('/profile/:userId/stats', async (req, res) => {
  try {
    const { userId } = req.params;
    if (!(await User.exists({ _id: userId }))) return res.status(404).json({ message: 'User not found' });
    const ownerId = new mongoose.Types.ObjectId(userId);
    const since = lastNDays([], 30)[0].day;
    const [publicNotes, communityRows, viewTotals, dailyRows, topNotes] = await Promise.all([
      Note.countDocuments(publicNoteFilter({ userId: ownerId })),
      Note.aggregate([
        { $match: approvedCommunityNoteFilter({ userId: ownerId }) },
        { $group: { _id: '$communitySpaceId', count: { $sum: 1 } } },
        { $lookup: { from: 'communityspaces', localField: '_id', foreignField: '_id', as: 'space' } },
        { $project: { count: 1, name: { $ifNull: [{ $arrayElemAt: ['$space.name', 0] }, 'Removed space'] } } },
        { $sort: { count: -1, name: 1 } },
      ]),
      Note.aggregate([
        { $match: publicNoteFilter({ userId: ownerId }) },
        { $group: { _id: null, views: { $sum: '$viewCount' } } },
      ]),
      DailyViews.find({ ownerId, day: { $gte: since } }).select('day views -_id').lean(),
      Note.find(publicNoteFilter({ userId: ownerId, viewCount: { $gt: 0 } }))
        .select('title viewCount')
        .sort({ viewCount: -1, _id: -1 })
        .limit(3)
        .lean(),
    ]);
    res.json({
      publicNotes,
      communityNotes: communityRows.reduce((sum, row) => sum + row.count, 0),
      spaces: communityRows.map((row) => ({ _id: row._id, name: row.name, count: row.count })),
      totalViews: viewTotals[0]?.views || 0,
      last30: lastNDays(dailyRows, 30),
      topNotes,
    });
  } catch (err) {
    console.error('[publicRoutes] GET /profile/:userId/stats error:', err);
    res.status(500).json({ message: 'Failed to load profile stats' });
  }
});

// POST /api/public/notes/:id/view — count one view per viewer per note per day.
// shortcut: per-day de-duplication only, add rate limiting if view counts get gamed.
router.post('/notes/:id/view', optionalAuthMiddleware, async (req, res) => {
  try {
    const note = await Note.findOne(publicNoteFilter({ _id: req.params.id })).select('userId').lean();
    if (!note) return res.status(404).json({ message: 'Note not found or private' });
    const userAgent = req.get('user-agent') || '';
    const isOwner = req.user && String(req.user._id) === String(note.userId);
    if (isOwner || CRAWLER_UA.test(userAgent)) return res.status(204).end();

    const day = dayKey();
    const key = viewerKey({ userId: req.user?._id, ip: req.ip, userAgent, day, secret: process.env.JWT_SECRET });
    try {
      await NoteView.create({ noteId: note._id, viewerKey: key, day });
    } catch (err) {
      if (err.code === 11000) return res.status(204).end(); // already counted today
      throw err;
    }
    await Promise.all([
      Note.updateOne({ _id: note._id }, { $inc: { viewCount: 1 } }, { timestamps: false }),
      DailyViews.updateOne({ ownerId: note.userId, day }, { $inc: { views: 1 } }, { upsert: true }),
    ]);
    res.status(204).end();
  } catch (err) {
    console.error('[publicRoutes] POST /notes/:id/view error:', err);
    res.status(500).json({ message: 'Failed to record view' });
  }
});

router.get('/notes/:id', async (req, res) => {
  try {
    const note = await Note.findOne(publicNoteFilter({ _id: req.params.id }))
      .populate('userId', 'name')
      .populate('folderId', 'name')
      .lean();
    if (!note) return res.status(404).json({ message: 'Note not found or private' });
    res.json(toPublicNote(note));
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to load note' });
  }
});

// shortcut: 5-min CDN cache; a public note made private or deleted can still be fetched by its
// link for up to 5 minutes. Purge by Vercel cache tag if that ever matters. Browsers always re-check
// (max-age=0); only Vercel's CDN keeps a copy, and only for requests without an Authorization header.
const PUBLIC_FILE_CACHE = 'public, max-age=0, s-maxage=300';

router.get('/notes/:id/file', async (req, res) => {
  try {
    const note = await Note.findOne(publicNoteFilter({ _id: req.params.id }));
    if (!note) return res.status(404).json({ message: 'Note not found or private' });
    
    if (note.driveLink) {
      const fileId = extractDriveFileId(note.driveLink);
      if (!fileId) return res.status(400).json({ message: 'Invalid Google Drive link' });
      
      try {
        const fetchResponse = await fetchDriveStream(fileId);
        const contentLength = fetchResponse.headers.get('content-length');
        setNoteFileHeaders(res, note, { contentLength, fileName: note.originalName || 'drive_file' });
        res.setHeader('Cache-Control', PUBLIC_FILE_CACHE);
        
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
        res.setHeader('Cache-Control', PUBLIC_FILE_CACHE);
        
        return Readable.fromWeb(fetchRes.body).pipe(res);
      } catch (err) {
        return res.status(500).json({ message: err.message });
      }
    }
    const filePath = getUploadPath(note.fileName);
    if (!fs.existsSync(filePath)) return res.status(404).json({ message: 'File not found' });
    const stat = fs.statSync(filePath);
    setNoteFileHeaders(res, note, { contentLength: stat.size, fileName: note.originalName || note.fileName || 'file' });
    res.setHeader('Cache-Control', PUBLIC_FILE_CACHE);
    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to get file' });
  }
});

export default router;
