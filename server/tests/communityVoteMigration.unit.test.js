import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  backfillLegacyCommunityVotes,
  clearLegacyCommunityVotes,
  verifyLegacyCommunityVotes,
} from '../lib/communityVoteMigration.js';

function makeModels(notes) {
  const rows = new Map();
  const NoteModel = {
    collection: {
      find: () => ({ toArray: async () => notes.map((note) => structuredClone(note)) }),
      updateMany: async () => {
        let modifiedCount = 0;
        for (const note of notes) {
          if (Object.hasOwn(note, 'votes')) {
            delete note.votes;
            modifiedCount += 1;
          }
        }
        return { modifiedCount };
      },
    },
  };
  const CommunityVoteModel = {
    bulkWrite: async (operations) => {
      let upsertedCount = 0;
      let modifiedCount = 0;
      for (const operation of operations) {
        const { noteId, userId } = operation.updateOne.filter;
        const key = `${noteId}:${userId}`;
        const value = operation.updateOne.update.$set.value;
        if (rows.has(key)) {
          if (rows.get(key).value !== value) modifiedCount += 1;
        } else {
          upsertedCount += 1;
        }
        rows.set(key, { noteId, userId, value });
      }
      return { upsertedCount, modifiedCount };
    },
    find: (filter) => ({
      select: () => ({
        lean: async () => [...rows.values()].filter((row) => filter.noteId.$in.some((id) => String(id) === String(row.noteId))),
      }),
    }),
  };
  return { NoteModel, CommunityVoteModel, rows };
}

test('vote migration dry-runs, resolves duplicates by latest value, and is idempotent', async () => {
  const models = makeModels([
    { _id: 'note-a', votes: [{ userId: 'user-a', value: 1 }, { userId: 'user-a', value: -1 }, { userId: 'user-b', value: 1 }] },
  ]);
  const dryRun = await backfillLegacyCommunityVotes(models);
  assert.deepEqual(dryRun.summary, { mode: 'dry-run', notes: 1, votes: 2, written: 0 });
  assert.equal(models.rows.size, 0);

  await backfillLegacyCommunityVotes({ ...models, apply: true });
  await backfillLegacyCommunityVotes({ ...models, apply: true });
  assert.equal(models.rows.size, 2);
  assert.equal(models.rows.get('note-a:user-a').value, -1);
  assert.equal((await verifyLegacyCommunityVotes(models)).ok, true);
});

test('migration cleanup refuses mismatches and clears legacy arrays after verification', async () => {
  const models = makeModels([{ _id: 'note-b', votes: [{ userId: 'user-a', value: 1 }] }]);
  await assert.rejects(clearLegacyCommunityVotes(models), /verification failed/);
  assert.equal((await models.NoteModel.collection.find().toArray())[0].votes.length, 1);

  await backfillLegacyCommunityVotes({ ...models, apply: true });
  const result = await clearLegacyCommunityVotes(models);
  assert.equal(result.ok, true);
  assert.equal(result.notesCleared, 1);
  assert.equal(Object.hasOwn((await models.NoteModel.collection.find().toArray())[0], 'votes'), false);
});
