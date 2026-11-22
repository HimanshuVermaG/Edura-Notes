import mongoose from 'mongoose';

const folderSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    parentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Folder', default: null },
    systemType: { type: String, enum: ['root', 'uncategorized'], default: undefined },
    order: { type: Number, default: 0 },
  },
  { timestamps: true }
);

folderSchema.index(
  { userId: 1, systemType: 1 },
  { unique: true, partialFilterExpression: { systemType: { $type: 'string' } } },
);

export default mongoose.model('Folder', folderSchema);
