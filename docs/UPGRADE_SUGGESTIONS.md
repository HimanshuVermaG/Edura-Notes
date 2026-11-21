# Project Upgrade Suggestions

This is a prioritized backlog based on a code and documentation review of the current project. It describes suggested work; no implementation changes are included here.

## Priority 0: Correctness and privacy

### 1. Unify note visibility rules

Note visibility currently depends on `isPublic`, `listedOnExplore`, community status, and soft-deletion state. These fields are checked differently across routes:

- Contributing a note sets it public while its community review is still pending.
- Rejecting a contribution changes its status but does not clear its public flag.
- Removing a contribution always makes it private, even if the owner had made it public before contributing.
- Public endpoints do not consistently exclude trashed notes.

Define a single visibility policy and use it for profiles, note metadata, file delivery, community feeds, bookmarks, and sitemaps. Preserve the owner's previous visibility choice when a note enters or leaves a community.

References: [noteRoutes.js](../server/routes/noteRoutes.js#L294), [publicRoutes.js](../server/routes/publicRoutes.js#L181), [adminRoutes.js](../server/routes/adminRoutes.js#L443).

### 2. Enforce public-profile privacy

The public profile endpoint returns profile details and all folder names without checking whether the profile is listed or has notes that should make it public. Require an explicit public-profile setting or a qualifying visible note, and return only folders needed to organize visible notes.

Reference: [publicRoutes.js](../server/routes/publicRoutes.js#L148).

### 3. Enforce ownership and folder invariants in the API

Folder routes check ownership and cycles but do not enforce the documented two-level depth limit. Note create, edit, and bulk-move routes accept folder IDs without confirming that the folders belong to the current user.

Validate folder ownership on every note mutation and enforce the depth limit on both folder creation and moves. Treat client-side restrictions as presentation only; the API should enforce the data rules.

References: [folderRoutes.js](../server/routes/folderRoutes.js#L38), [noteRoutes.js](../server/routes/noteRoutes.js#L262), [noteRoutes.js](../server/routes/noteRoutes.js#L346), [noteRoutes.js](../server/routes/noteRoutes.js#L550).

### 4. Strengthen upload validation

The upload filter accepts a file when either its extension or its claimed MIME type is allowed. It does not inspect the file contents, while file responses may be served inline using the upstream content type.

Require an allowed and matching extension/MIME type, inspect file signatures where practical, and use safe response headers for file delivery.

Reference: [uploadMiddleware.js](../server/middleware/uploadMiddleware.js#L21).

### 5. Make trash retention automatic and private

The 30-day purge runs only when the user requests the trash list. Add scheduled cleanup with retryable storage deletion, and ensure trashed notes cannot be read through owner or public metadata/file endpoints unless restored.

Reference: [noteRoutes.js](../server/routes/noteRoutes.js#L438), [noteRoutes.js](../server/routes/noteRoutes.js#L451).

### 6. Make quota accounting and asset cleanup reliable

Uploads check storage twice, but the checks are not atomic, so concurrent uploads can still exceed a user's limit. Cloudinary cleanup failures are also often ignored, which can leave orphaned assets.

Use an atomic reservation or equivalent quota accounting, and track asset cleanup as retryable work. If a database save fails after an upload, remove the unreferenced asset.

Reference: [noteRoutes.js](../server/routes/noteRoutes.js#L225).

## Priority 1: Everyday workflow

### 7. Fix dashboard completeness and global sorting

The dashboard requests notes without pagination while the API defaults to 10 notes. Manage paginates on the server, then sorts only the current page in the browser. Sorting by name or size therefore does not order the entire result set.

Add pagination to the dashboard and perform sorting on the server before pagination. Keep the selected sort order consistent across pages.

References: [Dashboard.jsx](../client/src/pages/Dashboard.jsx#L37), [Manage.jsx](../client/src/pages/Manage.jsx#L278), [noteRoutes.js](../server/routes/noteRoutes.js#L42).

### 8. Scale and stabilize Community data

The public spaces endpoint returns every approved note and member ID for every space. The frontend also derives membership from this payload, keeps bookmarks in local storage, and fetches spaces only once even though authentication may still be loading.

Paginate notes by space/topic, return aggregate vote counts and only the current viewer's vote, avoid exposing member and voter IDs, sync bookmarks to the account, and refresh membership after authentication resolves. Replace toggle-style membership with idempotent join/leave operations.

References: [communityRoutes.js](../server/routes/communityRoutes.js#L10), [Community.jsx](../client/src/pages/Community.jsx#L71), [Community.jsx](../client/src/pages/Community.jsx#L101), [communityRoutes.js](../server/routes/communityRoutes.js#L99), [communityRoutes.js](../server/routes/communityRoutes.js#L123).

### 9. Make moderation scoped, auditable, and communicative

Community review endpoints should update only pending community contributions. Add an admin audit trail and notify contributors when their submissions are approved or rejected. A rejection should also remove public visibility as part of the visibility policy.

Reference: [adminRoutes.js](../server/routes/adminRoutes.js#L411).

### 10. Finish the annotation feature

The backend supports per-user annotation CRUD, but no viewer UI creates or displays annotations. Add sticky-note creation, editing, deletion, and rendering anchored to PDF pages. Validate page numbers, coordinates, text length, and colors on the API.

Reference: [annotationRoutes.js](../server/routes/annotationRoutes.js).

### 11. Tighten score-calculator correctness

Validate the marking scheme, clear stale file contents if a read fails, and define how dropped questions affect maximum score. The section breakdown currently omits dropped-question counts.

Add representative HTML/MHTML fixtures and edge cases for duplicate IDs, missing answer keys, multi-answer questions, and malformed files. Keep processing entirely client-side as it is today.

References: [scoreCalculatorEngine.js](../client/src/utils/scoreCalculatorEngine.js#L199), [SectionBreakdownTable.jsx](../client/src/components/scoreCalculator/SectionBreakdownTable.jsx#L11), [UploadPanel.jsx](../client/src/components/scoreCalculator/UploadPanel.jsx#L52).

## Priority 2: Product and operations

### 12. Add account recovery and abuse controls

There is no password-reset flow or request throttling for sign-in, sign-up, comments, and uploads. Add recovery and rate limits. Make admin provisioning explicit: `ADMIN_EMAIL` promotion currently runs in Google sign-in, while email/password sign-in does not; the admin seed script only promotes an existing account.

References: [authRoutes.js](../server/routes/authRoutes.js#L66), [seedAdminUser.js](../server/scripts/seedAdminUser.js).

### 13. Add community safety tools

Consider report/flag actions, comment editing, moderator queues, and contributor notifications. These build on the existing comments and approval workflow.

### 14. Add richer note organization

Useful follow-on features include tags, saved filters, folder reordering, note version history with restore, and full-text search. OCR can make scanned PDFs searchable, with clear controls over when processing occurs.

### 15. Improve setup and developer documentation

Keep the primary setup guide aligned with current routes, admin provisioning, and storage behavior. The older `PROJECT.md` already labels itself as a legacy spec. Restrict the fixed-credential demo seed script to disposable environments, and consider adding root-level scripts to install and run both apps consistently.

References: [docs/PROJECT.md](PROJECT.md#L3), [seedDemoUser.js](../server/scripts/seedDemoUser.js#L5), [docs/README.md](README.md).

## Suggested implementation order

1. Visibility lifecycle, trash access, and public-profile privacy.
2. API ownership checks, folder-depth enforcement, and upload validation.
3. Quota/asset cleanup reliability and dashboard pagination/sorting.
4. Community pagination, membership/bookmark behavior, and moderation notifications.
5. Annotation UI and score-calculator edge-case handling.
6. Account recovery, abuse controls, and lower-priority organization features.
