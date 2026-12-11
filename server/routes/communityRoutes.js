import express from 'express';
import mongoose from 'mongoose';
import CommunitySpace from '../models/CommunitySpace.js';
import Note from '../models/Note.js';
import { authMiddleware, optionalAuthMiddleware } from '../middleware/authMiddleware.js';
import { approvedCommunityNoteFilter, toPublicNote } from '../lib/noteVisibility.js';
import { rejectInvalidObjectId } from '../lib/objectIdParam.js';

const router = express.Router();
router.param('noteId', rejectInvalidObjectId);
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
// driveLink is read only to set isDrive; toPublicNote drops it before replying.
const NOTE_CARD_FIELDS = '_id title description userId createdAt updatedAt size mimeType driveLink originalName communitySpaceId communityTopic';

function topicSummary(space, countRows) {
  const configuredTopics = space.topics || [];
  const counts = new Map(configuredTopics.map((title) => [title, 0]));
  let otherCount = 0;

  for (const row of countRows) {
    const title = row._id.topic;
    const configured = configuredTopics.includes(title);
    if (configured && title.toLowerCase() !== 'other') counts.set(title, (counts.get(title) || 0) + row.count);
    else otherCount += row.count;
  }

  const topics = configuredTopics.map((title) => ({
    id: title,
    title,
    count: title.toLowerCase() === 'other' ? otherCount : (counts.get(title) || 0),
  }));
  const otherTopic = topics.find((topic) => topic.title.toLowerCase() === 'other');
  if (otherTopic) otherTopic.count = otherCount;
  else topics.push({ id: 'Other', title: 'Other', count: otherCount });
  return topics;
}

function parsePositiveInteger(value, fallback, maximum = Number.MAX_SAFE_INTEGER) {
  if (value == null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return null;
  return Math.min(parsed, maximum);
}

// GET /api/community-spaces - lightweight space and topic counts only.
router.get('/', optionalAuthMiddleware, async (req, res) => {
  try {
    const [spaces, memberships] = await Promise.all([
      CommunitySpace.find().select('-members').sort({ createdAt: 1 }).lean(),
      req.user ? CommunitySpace.find({ members: req.user._id }).select('_id').lean() : [],
    ]);
    const joinedSpaceIds = new Set(memberships.map((space) => String(space._id)));
    const spaceIds = spaces.map((space) => space._id);
    const countRows = spaceIds.length
      ? await Note.aggregate([
        { $match: approvedCommunityNoteFilter({ communitySpaceId: { $in: spaceIds } }) },
        { $group: { _id: { spaceId: '$communitySpaceId', topic: '$communityTopic' }, count: { $sum: 1 } } },
      ])
      : [];
    const countsBySpace = new Map();
    for (const row of countRows) {
      const id = String(row._id.spaceId);
      if (!countsBySpace.has(id)) countsBySpace.set(id, []);
      countsBySpace.get(id).push(row);
    }

    res.json(spaces.map((space) => ({
      id: String(space._id),
      name: space.name,
      code: space.code,
      icon: space.icon,
      description: space.description,
      topics: topicSummary(space, countsBySpace.get(String(space._id)) || []),
      category: space.category || 'General',
      color: space.color || 'from-indigo-600 to-purple-600',
      tags: space.tags || [],
      rules: space.rules || [],
      membersCount: space.membersCount || 0,
      isJoined: joinedSpaceIds.has(String(space._id)),
    })));
  } catch (err) {
    console.error('[communityRoutes] GET / error:', err);
    res.status(500).json({ message: 'Failed to load community spaces' });
  }
});

// GET /api/community-spaces/:spaceId/notes?topic=General&page=1&limit=20
const SEARCH_MIN_LENGTH = 2;
const SEARCH_MAX_LENGTH = 100;
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Search approved Community notes by title or description, optionally inside one space.
// shortcut: case-insensitive regex scan, switch to a text index when Community notes grow past ~50k.
router.get('/search', optionalAuthMiddleware, async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const page = parsePositiveInteger(req.query.page, 1);
    const limit = parsePositiveInteger(req.query.limit, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    if (q.length < SEARCH_MIN_LENGTH || q.length > SEARCH_MAX_LENGTH || !page || !limit) {
      return res.status(400).json({ message: `Search needs ${SEARCH_MIN_LENGTH} to ${SEARCH_MAX_LENGTH} characters and a positive page and limit` });
    }
    const spaceId = typeof req.query.spaceId === 'string' ? req.query.spaceId.trim() : '';
    if (spaceId && !(mongoose.Types.ObjectId.isValid(spaceId) && await CommunitySpace.exists({ _id: spaceId }))) {
      return res.status(404).json({ message: 'Community space not found' });
    }

    const pattern = new RegExp(escapeRegex(q), 'i');
    const filter = approvedCommunityNoteFilter({
      ...(spaceId ? { communitySpaceId: new mongoose.Types.ObjectId(spaceId) } : {}),
      $or: [{ title: pattern }, { description: pattern }],
    });
    const total = await Note.countDocuments(filter);
    const totalPages = Math.ceil(total / limit);
    if (total === 0 || page > totalPages) {
      return res.json({ notes: [], page, limit, total, totalPages });
    }
    const notes = await Note.find(filter)
      .select(NOTE_CARD_FIELDS)
      .populate('userId', 'name picture')
      .populate('communitySpaceId', 'name')
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();
    res.json({ notes: notes.map(toPublicNote), page, limit, total, totalPages });
  } catch (err) {
    console.error('[communityRoutes] GET /search error:', err);
    res.status(500).json({ message: 'Failed to search community notes' });
  }
});

// Topic list sort options; anything else falls back to newest. _id keeps pages stable.
const TOPIC_NOTE_SORTS = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  name: { title: 1, _id: 1 },
  // shortcut: notes from before view counting have no viewCount and sort after 0-view notes;
  // backfill viewCount: 0 on old notes if that order among unviewed notes matters.
  views: { viewCount: -1, createdAt: -1, _id: -1 },
};
// Case-insensitive A–Z for the name sort.
const NAME_COLLATION = { locale: 'en', strength: 2 };

router.get('/:spaceId/notes', optionalAuthMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.spaceId)) {
      return res.status(404).json({ message: 'Community space not found' });
    }
    const page = parsePositiveInteger(req.query.page, 1);
    const limit = parsePositiveInteger(req.query.limit, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    const topic = typeof req.query.topic === 'string' ? req.query.topic.trim() : '';
    if (!page || !limit || !topic) {
      return res.status(400).json({ message: 'A topic, positive page, and positive limit are required' });
    }

    const space = await CommunitySpace.findById(req.params.spaceId).select('topics').lean();
    if (!space) return res.status(404).json({ message: 'Community space not found' });

    const topicFilter = topic.toLowerCase() === 'other'
      ? { communityTopic: { $nin: (space.topics || []).filter((title) => title.toLowerCase() !== 'other') } }
      : { communityTopic: topic };
    const filter = approvedCommunityNoteFilter({ communitySpaceId: space._id, ...topicFilter });
    const sortKey = Object.hasOwn(TOPIC_NOTE_SORTS, req.query.sort) ? req.query.sort : 'newest';
    const total = await Note.countDocuments(filter);
    const totalPages = Math.ceil(total / limit);
    if (total === 0 || page > totalPages) {
      return res.json({ notes: [], page, limit, total, totalPages });
    }
    let pageQuery = Note.find(filter)
      .select(NOTE_CARD_FIELDS)
      .populate('userId', 'name picture')
      .sort(TOPIC_NOTE_SORTS[sortKey])
      .skip((page - 1) * limit)
      .limit(limit);
    if (sortKey === 'name') pageQuery = pageQuery.collation(NAME_COLLATION);
    const pageNotes = await pageQuery.lean();

    res.json({
      notes: pageNotes.map(toPublicNote),
      page,
      limit,
      total,
      totalPages,
    });
  } catch (err) {
    console.error('[communityRoutes] GET /:spaceId/notes error:', err);
    res.status(500).json({ message: 'Failed to load community notes' });
  }
});

// GET /api/community-spaces/notes/:noteId - direct links may target any page.
router.get('/notes/:noteId', optionalAuthMiddleware, async (req, res) => {
  try {
    const note = await Note.findOne(approvedCommunityNoteFilter({ _id: req.params.noteId }))
      .select(NOTE_CARD_FIELDS)
      .populate('userId', 'name picture')
      .lean();
    if (!note) return res.status(404).json({ message: 'Community note not found' });
    res.json(toPublicNote(note));
  } catch (err) {
    console.error('[communityRoutes] GET /notes/:noteId error:', err);
    res.status(404).json({ message: 'Community note not found' });
  }
});

// GET /api/community-spaces/top-contributors
router.get('/top-contributors', async (req, res) => {
  try {
    const topContributors = await Note.aggregate([
      { $match: approvedCommunityNoteFilter() },
      { $group: { _id: '$userId', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 4 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
      { $unwind: '$user' },
      { $project: { _id: 1, count: 1, 'user.name': 1, 'user.picture': 1 } },
    ]);
    res.json(topContributors.map((entry) => ({
      _id: entry._id,
      name: entry.user.name,
      picture: entry.user.picture,
      contributions: entry.count,
    })));
  } catch (err) {
    console.error('[communityRoutes] /top-contributors error:', err);
    res.status(500).json({ message: 'Failed to load top contributors' });
  }
});

// POST /api/community-spaces/:id/toggle-join
router.post('/:id/toggle-join', authMiddleware, async (req, res) => {
  try {
    const spaceId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(spaceId)) return res.status(404).json({ message: 'Community space not found' });
    const userId = req.user._id;
    let updatedSpace = await CommunitySpace.findOneAndUpdate(
      { _id: spaceId, members: userId },
      [
        { $set: { members: { $filter: { input: { $ifNull: ['$members', []] }, as: 'member', cond: { $ne: ['$$member', userId] } } } } },
        { $set: { membersCount: { $size: '$members' } } },
      ],
      { new: true },
    );
    if (!updatedSpace) {
      updatedSpace = await CommunitySpace.findOneAndUpdate(
        { _id: spaceId, members: { $ne: userId } },
        [
          { $set: { members: { $concatArrays: [{ $ifNull: ['$members', []] }, [userId]] } } },
          { $set: { membersCount: { $size: '$members' } } },
        ],
        { new: true },
      );
    }
    if (!updatedSpace) {
      updatedSpace = await CommunitySpace.findById(spaceId).select('members').lean();
      if (!updatedSpace) return res.status(404).json({ message: 'Community space not found' });
    }
    res.json({
      membersCount: (updatedSpace.members || []).length,
      isJoined: (updatedSpace.members || []).some((id) => String(id) === String(userId)),
    });
  } catch (err) {
    console.error('[communityRoutes] /toggle-join error:', err);
    res.status(500).json({ message: 'Failed to toggle join status' });
  }
});

export default router;
