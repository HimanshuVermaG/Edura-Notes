function latestLegacyVotes(notes) {
  const votes = new Map();
  for (const note of notes) {
    for (const vote of note.votes || []) {
      votes.set(`${note._id}:${vote.userId}`, {
        noteId: note._id,
        userId: vote.userId,
        value: vote.value,
      });
    }
  }
  return [...votes.values()];
}

async function forEachLegacyNoteBatch(NoteModel, callback, batchSize = 250) {
  const cursor = NoteModel.collection.find(
    { votes: { $exists: true, $ne: [] } },
    { projection: { _id: 1, votes: 1 } },
  );
  if (typeof cursor.batchSize === 'function') cursor.batchSize(batchSize);

  if (typeof cursor.next === 'function') {
    let batch = [];
    while (await cursor.hasNext()) {
      batch.push(await cursor.next());
      if (batch.length >= batchSize) {
        await callback(batch);
        batch = [];
      }
    }
    if (batch.length) await callback(batch);
    return;
  }

  // Small in-memory adapters used by unit tests can expose only toArray().
  const notes = await cursor.toArray();
  for (let index = 0; index < notes.length; index += batchSize) {
    await callback(notes.slice(index, index + batchSize));
  }
}

export async function backfillLegacyCommunityVotes({ NoteModel, CommunityVoteModel, apply = false }) {
  if (!NoteModel?.collection || !CommunityVoteModel) {
    throw new TypeError('NoteModel and CommunityVoteModel are required');
  }

  const summary = { mode: apply ? 'apply' : 'dry-run', notes: 0, votes: 0, written: 0 };
  await forEachLegacyNoteBatch(NoteModel, async (notes) => {
    const votes = latestLegacyVotes(notes);
    summary.notes += notes.length;
    summary.votes += votes.length;
    if (!apply || !votes.length) return;
    const result = await CommunityVoteModel.bulkWrite(votes.map((vote) => ({
      updateOne: {
        filter: { noteId: vote.noteId, userId: vote.userId },
        update: { $set: { value: vote.value } },
        upsert: true,
      },
    })), { ordered: false });
    summary.written += (result.upsertedCount || 0) + (result.modifiedCount || 0);
  });
  return { summary };
}

export async function verifyLegacyCommunityVotes({ NoteModel, CommunityVoteModel }) {
  if (!NoteModel?.collection || !CommunityVoteModel) {
    throw new TypeError('NoteModel and CommunityVoteModel are required');
  }
  const result = { expected: 0, found: 0, mismatches: 0, ok: false };
  await forEachLegacyNoteBatch(NoteModel, async (notes) => {
    const expected = latestLegacyVotes(notes);
    const noteIds = notes.map((note) => note._id);
    const stored = noteIds.length
      ? await CommunityVoteModel.find({ noteId: { $in: noteIds } }).select('noteId userId value').lean()
      : [];
    const expectedByUser = new Map(expected.map((vote) => [`${vote.noteId}:${vote.userId}`, vote.value]));
    const storedByUser = new Map(stored.map((vote) => [`${vote.noteId}:${vote.userId}`, vote.value]));
    for (const [key, value] of expectedByUser) {
      if (storedByUser.get(key) !== value) result.mismatches += 1;
    }
    for (const key of storedByUser.keys()) {
      if (!expectedByUser.has(key)) result.mismatches += 1;
    }
    result.expected += expected.length;
    result.found += stored.length;
  });
  result.ok = result.mismatches === 0 && result.expected === result.found;
  return result;
}

export async function clearLegacyCommunityVotes({ NoteModel, CommunityVoteModel }) {
  const verification = await verifyLegacyCommunityVotes({ NoteModel, CommunityVoteModel });
  if (!verification.ok) throw new Error(`Vote migration verification failed: ${JSON.stringify(verification)}`);
  const result = await NoteModel.collection.updateMany(
    { votes: { $exists: true } },
    { $unset: { votes: '' } },
  );
  return { ...verification, notesCleared: result.modifiedCount };
}
