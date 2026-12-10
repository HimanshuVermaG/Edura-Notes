import mongoose from 'mongoose';
import Note from '../models/Note.js';

/**
 * Returns bytes stored by the app for a user, excluding external Drive links.
 * Treats null/undefined size as 0.
 * userId can be string or ObjectId.
 */
export async function getUsedStorageBytes(userId) {
  const id = typeof userId === 'string' && mongoose.Types.ObjectId.isValid(userId)
    ? new mongoose.Types.ObjectId(userId)
    : userId;
  const result = await Note.aggregate([
    { $match: { userId: id, driveLink: { $in: [null, ''] } } },
    { $group: { _id: null, total: { $sum: { $ifNull: ['$size', 0] } } } },
  ]);
  return result[0]?.total ?? 0;
}

/**
 * Count attached app-stored files whose byte size is not known yet.
 * Google Drive links stay outside the app's storage quota.
 */
export async function getUnmeasuredStoredFileCount(userId) {
  const id = typeof userId === 'string' && mongoose.Types.ObjectId.isValid(userId)
    ? new mongoose.Types.ObjectId(userId)
    : userId;
  return Note.countDocuments({
    userId: id,
    size: null,
    driveLink: { $in: [null, ''] },
    $or: [
      { fileName: { $exists: true, $nin: [null, ''] } },
      { fileUrl: { $exists: true, $nin: [null, ''] } },
    ],
  });
}
