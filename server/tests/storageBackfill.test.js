import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  backfillMissingNoteSizes,
  MISSING_STORED_SIZE_FILTER,
  resolveStoredAssetBytes,
} from '../lib/noteSizeBackfill.js';

function makeNoteModel(records) {
  const writes = [];
  return {
    records,
    writes,
    find(filter) {
      assert.deepEqual(filter, MISSING_STORED_SIZE_FILTER);
      return {
        lean: async () => records.filter((note) => (
          note.size == null
          && !note.driveLink
          && (note.fileName || note.fileUrl)
        )),
      };
    },
    async updateOne(filter, update) {
      writes.push({ filter, update });
      const note = records.find((record) => (
        String(record._id) === String(filter._id)
        && record.size == null
        && !record.driveLink
      ));
      if (!note) return { modifiedCount: 0 };
      note.size = update.$set.size;
      return { modifiedCount: 1 };
    },
  };
}

function makeRecords() {
  return [
    { _id: 'cloud', fileName: 'notes-app/cloud-file', fileUrl: 'https://res.cloudinary.com/example/cloud-file', mimeType: 'application/pdf', size: null },
    { _id: 'local', fileName: 'legacy.pdf', fileUrl: null, mimeType: 'application/pdf', size: null },
    { _id: 'known', fileName: 'known.pdf', fileUrl: 'https://res.cloudinary.com/example/known', size: 500 },
    { _id: 'drive', driveLink: 'https://drive.google.com/file/d/example/view', fileName: null, fileUrl: null, size: null },
    { _id: 'unresolved', fileName: 'missing.pdf', fileUrl: null, mimeType: 'application/pdf', size: null },
  ];
}

test('resolves Cloudinary and legacy local byte sizes without counting Drive links', async () => {
  let cloudinaryCall;
  const cloudBytes = await resolveStoredAssetBytes(makeRecords()[0], {
    getCloudinaryResource: async (publicId, resourceType) => {
      cloudinaryCall = { publicId, resourceType };
      return { bytes: 2048 };
    },
  });
  assert.equal(cloudBytes, 2048);
  assert.deepEqual(cloudinaryCall, { publicId: 'notes-app/cloud-file', resourceType: 'raw' });

  const localBytes = await resolveStoredAssetBytes(makeRecords()[1], {
    getLocalFileSize: async (fileName) => fileName === 'legacy.pdf' ? 1024 : null,
  });
  assert.equal(localBytes, 1024);

  const driveBytes = await resolveStoredAssetBytes(makeRecords()[3], {
    getCloudinaryResource: async () => { throw new Error('must not read Drive link'); },
    getLocalFileSize: async () => { throw new Error('must not stat Drive link'); },
  });
  assert.equal(driveBytes, null);
});

test('storage size backfill is dry-run by default and only writes measured missing sizes when applied', async () => {
  const dryRecords = makeRecords();
  const dryModel = makeNoteModel(dryRecords);
  const resolveSize = async (note) => ({ cloud: 2048, local: 1024 }[note._id] ?? null);

  const dryRun = await backfillMissingNoteSizes({ NoteModel: dryModel, resolveSize });
  assert.deepEqual(dryRun, { mode: 'dry-run', scanned: 3, resolved: 2, updated: 0, unresolved: 1 });
  assert.equal(dryModel.writes.length, 0);
  assert.equal(dryRecords.find((note) => note._id === 'cloud').size, null);

  const applyRecords = makeRecords();
  const applyModel = makeNoteModel(applyRecords);
  const applied = await backfillMissingNoteSizes({ NoteModel: applyModel, resolveSize, apply: true });
  assert.deepEqual(applied, { mode: 'apply', scanned: 3, resolved: 2, updated: 2, unresolved: 1 });
  assert.equal(applyRecords.find((note) => note._id === 'cloud').size, 2048);
  assert.equal(applyRecords.find((note) => note._id === 'local').size, 1024);
  assert.equal(applyRecords.find((note) => note._id === 'known').size, 500);
  assert.equal(applyRecords.find((note) => note._id === 'drive').size, null);
  assert.equal(applyRecords.find((note) => note._id === 'unresolved').size, null);
});
