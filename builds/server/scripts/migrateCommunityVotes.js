import 'dotenv/config';
import mongoose from 'mongoose';
import Note from '../models/Note.js';
import CommunityVote from '../models/CommunityVote.js';
import {
  backfillLegacyCommunityVotes,
  clearLegacyCommunityVotes,
  verifyLegacyCommunityVotes,
} from '../lib/communityVoteMigration.js';

const apply = process.argv.includes('--apply');
const verifyOnly = process.argv.includes('--verify');
const cleanup = process.argv.includes('--cleanup');

async function main() {
  if (cleanup && !apply) throw new Error('--cleanup requires --apply');
  if (cleanup && process.env.COMMUNITY_VOTES_PAUSED !== 'true') {
    throw new Error('Set COMMUNITY_VOTES_PAUSED=true before cleanup');
  }

  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/notes-app');
  await CommunityVote.init();

  if (verifyOnly) {
    const result = await verifyLegacyCommunityVotes({ NoteModel: Note, CommunityVoteModel: CommunityVote });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
    return;
  }

  const { summary } = await backfillLegacyCommunityVotes({ NoteModel: Note, CommunityVoteModel: CommunityVote, apply });
  console.log(JSON.stringify(summary, null, 2));
  if (apply) {
    const result = cleanup
      ? await clearLegacyCommunityVotes({ NoteModel: Note, CommunityVoteModel: CommunityVote })
      : await verifyLegacyCommunityVotes({ NoteModel: Note, CommunityVoteModel: CommunityVote });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok && !cleanup) process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error('Community vote migration failed:', error.message || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });
