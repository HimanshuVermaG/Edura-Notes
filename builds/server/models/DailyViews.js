import mongoose from 'mongoose';

// Views of one contributor's public notes per UTC day, for the profile chart.
const dailyViewsSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  day: { type: String, required: true }, // UTC 'YYYY-MM-DD'
  views: { type: Number, default: 0 },
});

dailyViewsSchema.index({ ownerId: 1, day: 1 }, { unique: true });

export default mongoose.model('DailyViews', dailyViewsSchema);
