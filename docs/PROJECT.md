# Project Architecture — Notes Handling

Current implementation reference. Start with [README](README.md) for setup, routes, APIs and scripts; see [Frontend Design](FRONTEND_DESIGN.md) for UI behavior and [Technology and Viewer](TECHNOLOGY_AND_VIEWER.md) for rendering details. This document replaces the original simplified rebuild guide.

## Runtime and dependencies

- Client: React 18, Vite 5, React Router 6, Bootstrap 5, lucide-react, react-pdf 10 and Recharts 3. Package manifests specify supported ranges; lockfiles record resolved installations.
- Server: Node.js ES modules, Express, Mongoose, JWT, bcryptjs, google-auth-library, Multer and Cloudinary.
- MongoDB stores users, folders, notes, Community spaces/categories, comments and annotations. Files use Cloudinary, linked Google Drive resources, or legacy local uploads.
- Inter is the body font; Plus Jakarta Sans is the display font. Theme variables and `[data-theme="dark"]` govern shared styles.
- Frontend development defaults to localhost:5173; Express and Vite's API proxy default to localhost:5001. For localhost:3001, configure both server `PORT=3001` and client `VITE_API_URL=http://localhost:3001`; restart the affected processes. See [local setup](README.md#install--run).

## Code organization

| Location | Responsibility |
|---|---|
| `client/src/App.jsx` | Public, protected and admin routes; compatibility redirects |
| `client/src/api/client.js` | API URL selection, bearer tokens, blob/progress handling and caching |
| `client/src/context/` | Authentication and toast state |
| `client/src/components/` | Layout, workspace/sidebar variants, file table, folder picker, profile editor, viewer and admin UI |
| `client/src/components/community/` | Space discovery/detail tables, topic navigation, contribution modal and secure note modal |
| `client/src/pages/` | Home, Dashboard (My Files), Community, PublicProfile, viewers, sign-in, score calculator and admin pages |
| `client/src/hooks/useBookmarks.js` | Per-user browser-local bookmarks and synchronization |
| `client/src/utils/` | Folder trees, public-profile display model, sorting, storage formatting, bookmarks, Community URL helpers, SEO and score calculator |
| `client/src/styles/edura.css` | Shared theme and page styling |
| `client/tests/` | Node test runner tests for client utilities |
| `server/index.js` | Express setup, route mounting and MongoDB connection |
| `server/routes/` | Auth, folders, notes, public reads, Community, annotations and admin handlers |
| `server/lib/` | Shared visibility, folder structure, storage and file-provider helpers |
| `server/models/` | Mongoose schemas and indexes |
| `server/scripts/` | Seeds, stored-file size backfill and one-time vote data cleanup |
| `server/tests/` | API fixtures and utility tests |
| `docs/` | Current guides and explicitly labeled historical proposals |

## Data and access rules

### Notes

Notes include owner/folder references, title/description, source metadata, optional measured size, timestamps, `isPublic`, `listedOnExplore`, Community references/status and `deletedAt`.

`server/lib/noteVisibility.js` composes filters with `$and` to preserve independent search `$or` clauses:

- Active means `deletedAt: null`, matching explicit null and missing values.
- A public grant is owner-public, admin-listed, or an approved note with a Community space reference.
- Owner-or-public reads also allow the owner to access active private notes.
- Community feeds and note-dependent Community interactions require active approved Community notes.
- Trash overrides these normal-read grants. Inaccessible note reads return 404; explicit trash-management and admin routes have their own access rules.

Contribution, rejection, uncontribution and Community-space deletion do not rewrite independent public flags. Existing historical `isPublic: true` values remain as stored; the original pre-contribution value cannot be reconstructed. Public-profile eligibility and Explore curation remain separate from note visibility.

### Folders

Folders use `parentId`, `userId`, `name`, `order` and `systemType`. GET folders returns a flat array; clients build arbitrarily deep trees. Root and Uncategorized are protected top-level siblings. New folders default under Root; uploads without a folder go to Uncategorized. Uncategorized cannot contain child folders.

The server ensures system locations on folder/note access and normalizes legacy top-level folders and unfiled notes; this is existing runtime behavior, not a separately executed migration. Parent/move/upload/edit/bulk-move destinations must belong to the user. Self/descendant moves and case-insensitive sibling-name conflicts are rejected. System folders cannot be renamed, moved or deleted.

Deleting an ordinary folder moves direct notes to Uncategorized and promotes direct children to its parent, preserving deeper descendants. If promotion would duplicate a sibling name, deletion returns 409. Client utilities repair orphan/cyclic links for display without rewriting database records.

### Community and bookmarks

Space summaries return counts and viewer membership rather than embedding entire feeds or member IDs. Notes load through paginated topic feeds and a separate note-detail endpoint.

Bookmarks are per-user localStorage IDs, not database records or cross-device synchronization. The hook broadcasts same-tab changes and listens for browser storage events. Dashboard loads bookmarked notes in batches of at most 100 IDs, then restores saved order. The API permits the owner's active private notes and accessible public notes, omitting stale/inaccessible/trashed entries.

### Storage and deletion

Storage sums measured app-stored file bytes, including trashed notes; external Drive links do not count. The API exposes `unmeasuredCount` so missing sizes are not presented as known zero-byte files. Zero-byte limits are valid. The default per-user limit is 50 MB and individual uploaded files are limited to 10 MB.

Single-note deletion moves to Trash. Restore clears the deletion timestamp. Permanent deletion and empty-trash remove stored files and records. Fetching `/api/notes/trash/list` purges records older than 30 days; there is no independent purge scheduler. Manage bulk deletion currently hard-deletes and bypasses Trash.

## Application flows

- Dashboard: URL-driven My Files, All Notes, Recent, Bookmarks and Trash views; shared sidebar and file table.
- Manage: uploads, folder management and bulk actions with detailed storage; no workspace sidebar.
- Community: shared sidebar with discovery/category or space/topic navigation; tables and an in-place public note viewer.
- Public Profile: read-only folder workspace using the public-profile API, a blue profile-info header and public viewer links, even when viewed by the owner.
- Admin: separate login/layout, user/storage administration, note listing controls, Community curation and Recharts statistics.
- Score Calculator: entirely browser-side parsing of saved NTA response sheets and answer keys; no uploaded data sent to the API.

## Validation and maintenance

Run `npm test` from client for utility tests and `npm run build` for a production bundle. Server `npm test` uses node:test and supertest; API tests launch disposable MongoDB fixtures and require `mongod` on PATH. Never substitute a live remote database for test fixtures.

Client build output may warn about large chunks; a warning is not a failed build. Recharts remains in use for admin charts. This documentation refresh does not claim a newly executed build or test run.

Storage backfill and vote data cleanup commands are documented in [README scripts](README.md#scripts). Review dry-run output before any apply operation. Documentation does not establish the migration state of any deployed database.
