# Community vote storage migration

Community voting supports a legacy embedded mode while existing vote arrays are migrated. The default mode is `legacy`; switch to `COMMUNITY_VOTE_STORAGE=collection` only after the backfill has been verified.

## Cutover

1. Deploy the Community API with `COMMUNITY_VOTE_STORAGE=legacy` so existing vote scores remain readable.
2. Set `COMMUNITY_VOTES_PAUSED=true` on every API instance and restart them. Community browsing stays available while vote writes return `503`.
3. Run `npm run migrate:community-votes -- --apply` from `server/` to upsert the legacy votes into `communityvotes`.
4. Run `npm run migrate:community-votes -- --verify`. Continue only when the result reports `"ok": true` and `"mismatches": 0`.
5. While voting remains paused, set `COMMUNITY_VOTE_STORAGE=collection` and run `npm run migrate:community-votes -- --apply --cleanup`. Cleanup verifies again before removing the embedded arrays.
6. Restart every API instance with `COMMUNITY_VOTE_STORAGE=collection` and `COMMUNITY_VOTES_PAUSED` unset or set to `false`.

The migration is safe to rerun before cleanup. It chooses the last embedded vote for duplicate `(noteId, userId)` entries. If verification fails, keep voting paused, do not run cleanup, and correct or rerun the backfill before switching modes.

## Dry run

Run `npm run migrate:community-votes` without flags to count legacy notes and votes without writing. `--verify` checks an existing backfill without modifying data.
