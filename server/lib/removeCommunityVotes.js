// One-time cleanup for the removed Community vote feature. Votes lived in the
// `communityvotes` collection and, from before that, in a `votes` array on notes.
export async function removeCommunityVoteData({ db, apply = false }) {
  const hasVoteCollection = (await db.listCollections({ name: 'communityvotes' }).toArray()).length > 0;
  const communityVotes = hasVoteCollection ? await db.collection('communityvotes').countDocuments() : 0;
  const legacyFilter = { votes: { $exists: true } };
  const notesWithLegacyVotes = await db.collection('notes').countDocuments(legacyFilter);

  if (apply) {
    if (hasVoteCollection) await db.collection('communityvotes').drop();
    if (notesWithLegacyVotes) await db.collection('notes').updateMany(legacyFilter, { $unset: { votes: '' } });
  }

  return { mode: apply ? 'apply' : 'dry-run', communityVotes, notesWithLegacyVotes };
}
