import 'dotenv/config';
import mongoose from 'mongoose';
import { removeCommunityVoteData } from '../lib/removeCommunityVotes.js';

// Dry run by default: prints what would be deleted. Pass --apply to delete it.
const apply = process.argv.includes('--apply');

async function main() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/notes-app');
  const result = await removeCommunityVoteData({ db: mongoose.connection.db, apply });
  console.log(JSON.stringify(result, null, 2));
  if (!apply) console.log('Dry run only. Re-run with --apply to delete this vote data.');
}

main()
  .catch((error) => {
    console.error('Removing Community vote data failed:', error.message || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });
