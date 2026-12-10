import mongoose from 'mongoose';

const communityVoteSchema = new mongoose.Schema(
  {
    noteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Note', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    value: { type: Number, enum: [1, -1], required: true },
  },
  { timestamps: true },
);

communityVoteSchema.index({ noteId: 1, userId: 1 }, { unique: true });
communityVoteSchema.index({ noteId: 1, value: 1 });

export default mongoose.model('CommunityVote', communityVoteSchema);
