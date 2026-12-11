import mongoose from 'mongoose';

// One row per viewer per note per day; the unique index is the de-duplication.
// Rows expire after 2 days (only today's matter), so no viewer history is kept.
const noteViewSchema = new mongoose.Schema({
  noteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Note', required: true },
  viewerKey: { type: String, required: true },
  day: { type: String, required: true }, // UTC 'YYYY-MM-DD'
  createdAt: { type: Date, default: Date.now, expires: 2 * 24 * 60 * 60 },
});

noteViewSchema.index({ noteId: 1, viewerKey: 1, day: 1 }, { unique: true });

export default mongoose.model('NoteView', noteViewSchema);
