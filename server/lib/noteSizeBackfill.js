import { getResourceType } from './cloudinaryResourceType.js';

export const MISSING_STORED_SIZE_FILTER = {
  size: null,
  driveLink: { $in: [null, ''] },
  $or: [
    { fileName: { $exists: true, $nin: [null, ''] } },
    { fileUrl: { $exists: true, $nin: [null, ''] } },
  ],
};

function toByteCount(value) {
  if (value == null || value === '') return null;
  const bytes = Number(value);
  return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
}

export async function resolveStoredAssetBytes(note, {
  getCloudinaryResource,
  getLocalFileSize,
} = {}) {
  if (note?.driveLink || note?.size != null) return null;

  try {
    if (note?.fileUrl) {
      if (!note.fileName || typeof getCloudinaryResource !== 'function') return null;
      const resource = await getCloudinaryResource(note.fileName, getResourceType(note.mimeType));
      return toByteCount(resource?.bytes);
    }

    if (note?.fileName && typeof getLocalFileSize === 'function') {
      return toByteCount(await getLocalFileSize(note.fileName));
    }
  } catch {
    return null;
  }

  return null;
}

export async function backfillMissingNoteSizes({
  NoteModel,
  resolveSize,
  apply = false,
}) {
  if (!NoteModel || typeof resolveSize !== 'function') {
    throw new TypeError('NoteModel and resolveSize are required');
  }

  const query = NoteModel.find(MISSING_STORED_SIZE_FILTER);
  const candidates = await (typeof query.lean === 'function' ? query.lean() : query);
  const summary = {
    mode: apply ? 'apply' : 'dry-run',
    scanned: candidates.length,
    resolved: 0,
    updated: 0,
    unresolved: 0,
  };

  for (const note of candidates) {
    const bytes = toByteCount(await resolveSize(note));
    if (bytes == null) {
      summary.unresolved += 1;
      continue;
    }

    summary.resolved += 1;
    if (!apply) continue;

    const result = await NoteModel.updateOne(
      { _id: note._id, size: null, driveLink: { $in: [null, ''] } },
      { $set: { size: bytes } },
    );
    if (result.modifiedCount > 0) summary.updated += 1;
  }

  return summary;
}
