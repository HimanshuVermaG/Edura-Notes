import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import cloudinary from '../lib/cloudinary.js';
import { backfillMissingNoteSizes, resolveStoredAssetBytes } from '../lib/noteSizeBackfill.js';
import { getUploadPath } from '../middleware/uploadMiddleware.js';
import Note from '../models/Note.js';

const apply = process.argv.includes('--apply');
const uploadRoot = path.resolve(getUploadPath(''));

async function getLocalFileSize(fileName) {
  const filePath = path.resolve(uploadRoot, fileName);
  if (!filePath.startsWith(`${uploadRoot}${path.sep}`)) return null;
  const stat = await fs.stat(filePath);
  return stat.isFile() ? stat.size : null;
}

async function main() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/notes-app');

  const summary = await backfillMissingNoteSizes({
    NoteModel: Note,
    apply,
    resolveSize: (note) => resolveStoredAssetBytes(note, {
      getCloudinaryResource: (publicId, resourceType) => (
        cloudinary.api.resource(publicId, { resource_type: resourceType })
      ),
      getLocalFileSize,
    }),
  });

  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((error) => {
    console.error('Storage size backfill failed:', error.message || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });
