import mongoose from 'mongoose';
import Note from '../models/Note.js';
import CommunityVote from '../models/CommunityVote.js';

export const COMMUNITY_VOTE_MODE = process.env.COMMUNITY_VOTE_STORAGE === 'collection'
  ? 'collection'
  : 'legacy';

export async function getVoteSummaries(notes, viewerId = null) {
  const noteIds = notes.map((note) => note._id);
  const summaries = new Map(noteIds.map((id) => [String(id), { score: 0, userVote: 0 }]));
  if (!noteIds.length) return summaries;

  if (COMMUNITY_VOTE_MODE === 'collection') {
    const voteFilter = { noteId: { $in: noteIds } };
    const [scoreRows, viewerVotes] = await Promise.all([
      CommunityVote.aggregate([
        { $match: voteFilter },
        { $group: { _id: '$noteId', score: { $sum: '$value' } } },
      ]),
      viewerId
        ? CommunityVote.find({ ...voteFilter, userId: viewerId }).select('noteId value').lean()
        : [],
    ]);

    for (const row of scoreRows) {
      summaries.get(String(row._id)).score = row.score;
    }
    for (const vote of viewerVotes) {
      const summary = summaries.get(String(vote.noteId));
      if (summary) summary.userVote = vote.value;
    }
    return summaries;
  }

  const legacyNotes = await Note.find({ _id: { $in: noteIds } }).select('_id votes').lean();
  for (const note of legacyNotes) {
    const summary = summaries.get(String(note._id));
    for (const vote of note.votes || []) {
      summary.score += vote.value;
      if (viewerId && String(vote.userId) === String(viewerId)) summary.userVote = vote.value;
    }
  }
  return summaries;
}

export async function setCommunityVote({ noteId, userId, value }) {
  if (COMMUNITY_VOTE_MODE === 'legacy') {
    const note = await Note.findById(noteId);
    if (!Array.isArray(note.votes)) note.votes = [];
    const existingIndex = (note.votes || []).findIndex((vote) => String(vote.userId) === String(userId));
    if (value === 0) {
      if (existingIndex !== -1) note.votes.splice(existingIndex, 1);
    } else if (existingIndex === -1) {
      note.votes.push({ userId, value });
    } else {
      note.votes[existingIndex].value = value;
    }
    await note.save();
    return getVoteSummaries([{ _id: noteId }], userId).then((rows) => rows.get(String(noteId)));
  }

  if (value === 0) {
    await CommunityVote.deleteOne({ noteId, userId });
  } else {
    try {
      await CommunityVote.updateOne(
        { noteId, userId },
        { $set: { value } },
        { upsert: true, runValidators: true },
      );
    } catch (error) {
      // Concurrent first votes can race on the unique key; the winner's row is
      // then updated to the latest request value.
      if (error?.code !== 11000) throw error;
      await CommunityVote.updateOne({ noteId, userId }, { $set: { value } });
    }
  }

  const summary = await CommunityVote.aggregate([
    { $match: { noteId: new mongoose.Types.ObjectId(String(noteId)) } },
    { $group: { _id: null, score: { $sum: '$value' } } },
  ]);
  const userVote = value === 0
    ? 0
    : (await CommunityVote.findOne({ noteId, userId }).select('value').lean())?.value || 0;
  return { score: summary[0]?.score || 0, userVote };
}
