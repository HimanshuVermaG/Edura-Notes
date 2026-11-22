# Existing-Behavior Fix Backlog

This backlog contains corrective work for existing behavior and safeguards only. It excludes optional product additions such as OCR, tagging, note version history, and new community features. The priorities are based on static code review; these items have not been reproduced against live user data.

## Must fix before public use

### 1. Make note visibility consistent across every route

Visibility currently combines `isPublic`, `listedOnExplore`, community status, and `deletedAt`, but the rules are duplicated and inconsistent:

- Contributing a note sets `isPublic` to `true` while the contribution is still pending.
- Rejecting a contribution changes `status` only, leaving the note public.
- Removing a contribution always sets `isPublic` to `false`, losing the owner's prior setting.
- Owner and public note/file routes, profile queries, and the sitemap do not consistently exclude trashed notes.

Define one server-side visibility policy and reuse it for note metadata, file delivery, profiles, community feeds, bookmarks, and the sitemap. Preserve the prior visibility choice during contribution review. Pending, rejected, and trashed notes must not become publicly readable unless an explicit separate rule allows it.

References: [noteRoutes.js](../server/routes/noteRoutes.js#L294), [noteRoutes.js](../server/routes/noteRoutes.js#L438), [publicRoutes.js](../server/routes/publicRoutes.js#L26), [publicRoutes.js](../server/routes/publicRoutes.js#L148), [adminRoutes.js](../server/routes/adminRoutes.js#L443).

### 2. Enforce public-profile privacy

The public profile endpoint returns profile details and every folder without checking `profileListedOnExplore` or whether the user has visible notes. It can reveal folder names that contain only private notes.

Return a profile only when the visibility rule is satisfied, and return only folders needed to organize notes visible on that profile.

Reference: [publicRoutes.js](../server/routes/publicRoutes.js#L148).

### 3. Stop returning member and voter identifiers in public community payloads

The community feed returns complete note documents, including embedded vote records, and includes each space's `members` array. These responses expose user IDs that the UI does not need in full.

Return member counts and note vote totals. For an authenticated request, include only that requester's membership and vote state. Do not return lists of member or voter IDs.

References: [communityRoutes.js](../server/routes/communityRoutes.js#L10), [communityRoutes.js](../server/routes/communityRoutes.js#L123).

### 4. Validate uploaded files and folder references on the server

The upload filter accepts an allowed extension **or** an allowed claimed MIME type without checking the file contents. Note create, edit, and bulk-move now validate that assigned folders belong to the caller; folder trees support arbitrary nesting.

Require a valid file type based on inspected content and matching metadata.

References: [uploadMiddleware.js](../server/middleware/uploadMiddleware.js#L21), [noteRoutes.js](../server/routes/noteRoutes.js#L262), [noteRoutes.js](../server/routes/noteRoutes.js#L346), [noteRoutes.js](../server/routes/noteRoutes.js#L550), [folderRoutes.js](../server/routes/folderRoutes.js#L38).

### 5. Restrict moderation updates to pending community submissions

The admin review routes accept note IDs and update `status` without requiring the target note to be pending or linked to a community. Stale or malformed selections can change unrelated notes. Bulk review also reports the requested ID count, not the number actually changed.

Require `status: 'pending'` and a community-space link in both update queries. Return the actual modified count and make rejection apply the visibility policy in item 1.

Reference: [adminRoutes.js](../server/routes/adminRoutes.js#L411).

### 6. Fail closed for production CORS and protect public write endpoints

When `CLIENT_ORIGIN` is unset, the server allows every origin. That is useful for local development but should not silently apply in production. Sign-in, sign-up, comments, and upload endpoints also have no request throttling.

Require an explicit allowed-origin list in production and add per-IP/account limits for authentication and other public write endpoints.

Reference: [server/index.js](../server/index.js#L26).

## Must fix for data integrity

### 7. Make Cloudinary replacement and deletion recoverable

When replacing a file, the server uploads the new asset, deletes the old asset, and only then saves the note. If the database save fails, the note can point at an asset that has already been deleted. If creating the note fails after upload, the new asset can be orphaned. Cleanup errors are frequently swallowed.

Save the new reference before retiring the old asset, and record failed cleanup work for retry. Apply the same shared cleanup path to admin note deletion and user deletion; admin bulk note deletion currently leaves comments/annotations behind and does not clean up legacy local files.

References: [noteRoutes.js](../server/routes/noteRoutes.js#L237), [noteRoutes.js](../server/routes/noteRoutes.js#L373), [adminRoutes.js](../server/routes/adminRoutes.js#L196), [adminRoutes.js](../server/routes/adminRoutes.js#L303).

### 8. Make storage quota enforcement atomic

The second storage check narrows the race window but does not close it: concurrent uploads can both pass the final read before either note is saved.

Reserve quota atomically or serialize quota-changing operations per user, and release the reservation on upload or database failure.

Reference: [noteRoutes.js](../server/routes/noteRoutes.js#L239).

### 9. Run trash expiry independently of user visits

The 30-day purge runs only when `/notes/trash/list` is requested. Old assets can remain indefinitely if the user does not open Trash.

Move expiry to a scheduled cleanup job with retryable external-file deletion. Keep the list route read-only and exclude trashed notes from normal reads.

Reference: [noteRoutes.js](../server/routes/noteRoutes.js#L451).

### 10. Make community membership and voting safe under retries and concurrent requests

Join/leave is implemented as a toggle using a read-modify-save cycle. A retry can reverse the intended action, and concurrent requests can produce duplicate or stale membership counts. Votes use a similar read-modify-save pattern on an embedded array.

Use explicit idempotent join and leave operations, atomic membership updates, and atomic vote upserts with one vote per user and note. Keep the stored counts consistent with those records.

References: [communityRoutes.js](../server/routes/communityRoutes.js#L99), [communityRoutes.js](../server/routes/communityRoutes.js#L123).

## Fix existing workflow behavior

### 11. Show all dashboard notes and make sorting global

The dashboard sends `/notes` without pagination, while the API defaults to 10 notes. Manage paginates on the server and sorts the returned page in the browser, so name/size sorting does not order the full result set.

Add pagination to the dashboard and apply requested sorting on the server before pagination.

References: [Dashboard.jsx](../client/src/pages/Dashboard.jsx#L37), [Manage.jsx](../client/src/pages/Manage.jsx#L278), [noteRoutes.js](../server/routes/noteRoutes.js#L42).

### 12. Prevent stale Community membership state after sign-in

The Community page fetches spaces once on mount. Authentication resolves asynchronously, so that request can run before `user` is available; the page then does not recompute joined spaces from the loaded user.

Refetch or derive membership when the authenticated user changes, and ignore stale responses when the user switches or signs out.

Reference: [Community.jsx](../client/src/pages/Community.jsx#L71).

### 13. Correct score-calculator edge handling

If a selected file fails to read, `UploadPanel` sets an error flag but keeps the previously read text, so the user can calculate using stale content. The marking scheme accepts negative correct marks, and the section breakdown omits dropped-question counts even though the overall summary tracks them.

Clear prior content on read failure, validate finite non-negative marking values, and make dropped-question counts and maximum-score rules consistent between the overall and section summaries.

References: [UploadPanel.jsx](../client/src/components/scoreCalculator/UploadPanel.jsx#L52), [scoreCalculatorEngine.js](../client/src/utils/scoreCalculatorEngine.js#L199), [SectionBreakdownTable.jsx](../client/src/components/scoreCalculator/SectionBreakdownTable.jsx#L11).

### 14. Preserve the requested destination after sign-in

Unauthenticated protected routes redirect to `/` with `location.state.from`; the root redirect then sends guests to `/community` without carrying that state forward. A direct visit to Manage or a private note therefore loses its destination and does not lead directly to sign-in.

Redirect protected routes to `/signin`, preserve the original path, and return there after authentication.

References: [ProtectedRoute.jsx](../client/src/components/ProtectedRoute.jsx#L17), [App.jsx](../client/src/App.jsx#L20).

### 15. Surface API failures instead of showing empty states

Dashboard and Manage catch request failures by clearing the lists; some folder actions also swallow errors. Users can mistake a backend failure for having no notes or folders.

Keep the last successful data where possible, show a clear error with retry, and reserve empty states for successful empty responses.

References: [Dashboard.jsx](../client/src/pages/Dashboard.jsx#L40), [Manage.jsx](../client/src/pages/Manage.jsx#L103), [FolderList.jsx](../client/src/components/FolderList.jsx).

### 16. Bound and validate Drive proxy work

The Drive proxy has no explicit timeout or maximum response size. A slow or unexpectedly large remote file can tie up a request for too long.

Add fetch timeouts, cancellation when the client disconnects, and a maximum accepted content length. Validate supported content types before streaming.

Reference: [driveHelper.js](../server/lib/driveHelper.js).

## Fix setup and documentation mismatches

### 17. Align admin provisioning docs and behavior

The README describes `ADMIN_EMAIL` promotion on any sign-in method, but the automatic promotion is only in the Google route. The seed script only promotes an already existing account. Document the actual secure bootstrap flow; do not grant admin access from an unverified email submitted to password sign-up.

References: [authRoutes.js](../server/routes/authRoutes.js#L66), [seedAdminUser.js](../server/scripts/seedAdminUser.js), [docs/README.md](README.md).

### 18. Remove fixed demo credentials from deployable seeding

The demo seed script contains a fixed email and password. Require an explicitly supplied local-only password or refuse to run outside a development environment.

Reference: [seedDemoUser.js](../server/scripts/seedDemoUser.js#L5).

### 19. Use the documented MongoDB environment variable in category seeding

The category seed scripts read `MONGO_URI`, while the application and docs use `MONGODB_URI`. Make the scripts use the same variable and fail with a clear message when it is missing.

References: [seed_categories.js](../seed_categories.js), [server/seed_categories.js](../server/seed_categories.js), [server/index.js](../server/index.js#L77).

## Recommended order

1. Visibility, trashed-note access, profile privacy, and public community payloads.
2. Upload/file validation, folder ownership/depth, moderation scoping, and production CORS.
3. Cloudinary lifecycle, storage quota, trash cleanup, and admin deletion integrity.
4. Dashboard pagination/sorting, Community state races, calculator stale-input handling, and protected-route redirects.
5. Drive proxy limits, API error states, and seed/documentation corrections.
