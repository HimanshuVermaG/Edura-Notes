# Edura Notes

Current implementation guide. See [Project Architecture](PROJECT.md), [Frontend Design](FRONTEND_DESIGN.md), [Technology and Viewer](TECHNOLOGY_AND_VIEWER.md), and [Hosting](hosting.md).

A full-stack notes app where users sign in with Google (or email/password), organize notes in folders, upload PDFs and images (or link a Google Drive file) up to 10 MB, and view them in a secure viewer (no copy/print). Users can join subject-based **Community** spaces to share and discover notes, use a built-in **UGC NET Score Calculator**, and browse public profiles. Admins manage users, storage, community spaces/categories, pending community contributions, and what appears on public profiles.

---

## Table of contents

- [Tech stack](#tech-stack)
- [Main features](#main-features)
- [Site structure and routes](#site-structure-and-routes)
- [Page and feature index](#page-and-feature-index)
- [Linking and navigation](#linking-and-navigation)
- [Prerequisites](#prerequisites)
- [Install & run](#install--run)
- [Environment variables](#environment-variables)
- [Main functions & implementation](#main-functions--implementation)
- [External services & setup](#external-services--setup)
- [Project structure](#project-structure)
- [Scripts](#scripts)
- [API reference](#api-reference)
- [Data models](#data-models)
- [Security (note viewer)](#security-note-viewer)
- [Important points](#important-points)

---

## Tech stack

| Layer    | Stack |
|----------|--------|
| Frontend | React 18, Vite 5, React Router 6, Bootstrap 5, react-pdf (PDF.js), lucide-react (icons), recharts (admin charts) |
| Backend  | Node.js, Express |
| Database | MongoDB (Mongoose) |
| Auth     | Google OAuth 2.0 (google-auth-library) or email/password (bcrypt), JWT |
| File storage | Cloudinary (uploads), Google Drive link (proxy-streamed), local `server/uploads/` (legacy) |

---

## Main features

- **Google or email sign-in** – JWT-based session; `ADMIN_EMAIL` auto-promotes a matching account to admin on any sign-in method.
- **My Files (signed-in home)** – A Drive-style workspace with a persistent sidebar for My Files, Recent, Bookmarks, Trash, storage usage, and Upload. Browse Root and Uncategorized as sibling top-level folders, follow nested folder breadcrumbs, search globally, and view folders and notes in a table.
- **Recent, Bookmarks, and Trash** – Recent sorts active notes by original upload time; Bookmarks combines personal and accessible Community notes using browser-local, per-user bookmark storage, and each bookmarked note can be **saved offline** (cloud button) to read without a connection; Trash supports restore, permanent deletion, and emptying, with purge of entries older than 30 days when Trash is fetched.
- **Upload and organize (in My Files)** – Upload PDF/images (max 10 MB each) or attach a **Google Drive link** from the Upload dialog. Choose several files or a whole folder (its sub-folders are recreated, reusing same-name folders), or drag files and folders onto My Files. Uploads run in the background, 2 at a time, in a floating panel with progress, Cancel and Retry that stays while you browse; create/rename/move/delete folders; sort by last modified, upload date, name or size; select several notes to move, make public/private or move to Trash (with Undo).
- **Folders** – Nested parent/child folders with no fixed depth cap. Each user has two permanent system folders in the database: `Root`, which holds the user's folders, and `Uncategorized`, which holds notes without a folder. The interface never shows them by name: the top level of My Files (and of a public profile) is Root's folders plus the notes in Root or Uncategorized, which the client requests with `GET /api/notes?folderIds=root,uncategorized`. New folders default under `Root`; uploads without a selected destination go to `Uncategorized`, and pickers call both "My Files". The main file area follows the open folder with breadcrumbs and immediate child folders; the sidebar provides workspace/view navigation.
- **Secure note viewer** – PDF/images in-app; no copy, no print, no drag; lazy-loaded PDF pages; PDF.js worker served from app origin.
- **Community** – Subject-based spaces (e.g. by topic/category) that users can join/leave; browse notes grouped by topic; **contribute** an existing personal note to a space (goes to `pending` review) or **remove** it back to personal-only; bookmark Community notes; Top Contributors strip. Admins get **Select** on a space's topic list to move notes to another space or topic (`PUT /api/admin/community-notes/move`, notes stay approved) or remove them from Community (`PUT /api/admin/community-notes/remove`, notes stay in their owners' files). Discovery and topic feeds use tables with context-specific sidebar navigation. Viewer comments have been removed from the UI; the backend APIs remain.
- **UGC NET Score Calculator** (`/score-calculator`) – Upload a saved NTA Response Sheet + Answer Key (`.html`/`.htm` or `.mht`/`.mhtml` — both "Webpage, HTML only" and "Webpage, Single File" browser save options work), get an instant score with configurable marking scheme, section-wise breakdown, and a searchable/filterable question-wise table with CSV export and print. Runs entirely client-side — nothing is uploaded to the server.
- **Public profiles & files** – A read-only Drive-style workspace with blue profile-info background, shared sidebar, nested breadcrumbs, table, global search, sorting and bookmarks. The API returns existing users and filters their notes by public visibility; it does not enforce profile opt-in. Profiles show contributor badges (Contributor/Bronze/Silver/Gold by returned note count) and a stats strip: notes in Community, total views, views over the last 30 days (bar chart) and the 3 most viewed notes.
- **Note views** – Opening a public or approved-Community note records one view per viewer per note per UTC day. Signed-in viewers count by account; guests by a day-salted SHA-256 of IP + user agent, kept 2 days (TTL) only for de-duplication. Owners and crawlers are not counted.
- **Offline reading** – A service worker (`client/public/sw.js`, production builds only) caches the app shell and the build's JS/CSS, listed in `sw-assets.json` by a small Vite plugin. Saved notes live in IndexedDB (`edura-blob-cache`, store `offline`) and are used when the file request fails for lack of a connection. Signing out clears them.
- **Admin panel** – Separate login at `/admin/login`; user management (search, storage limit, delete, "List profile on Explore"); note moderation ("List on Explore", bulk delete); **Community admin console** on the dashboard: create/edit/delete community spaces, manage community categories, review pending community-note contributions (approve/reject, single or bulk).
- **Storage** – Per-user limit (default 50 MB); enforced on upload; admin can change limit per user. Usage counts app-stored file bytes, including Trash; Google Drive links are excluded. `GET /api/notes/storage` reports used/allowed bytes and app-stored files with unknown sizes.
- **Profile editing** – Signed-in users can edit their name, bio, and social links (GitHub/LinkedIn/Twitter/website) from a profile modal in the navbar.

---

## Site structure and routes

All routes are defined in `client/src/App.jsx`. Protected routes use `ProtectedRoute`; admin routes use `AdminRoute` (and `AdminLayout` except for the admin note viewer).

### Public / unauthenticated

| Path | Renders | Layout | Notes |
|------|--------|--------|--------|
| `/` | Redirect | — | → `/dashboard` if authenticated, else `/community` |
| `/community` | Community | Layout | Browse/join Community spaces, view and bookmark notes |
| `/explore` | Redirect → `/community` | — | Legacy path kept for old links |
| `/score-calculator` | ScoreCalculator | Layout | UGC NET score calculator; public, no sign-in required |
| `/signin` | SignIn | Layout | Google + email sign-in/sign-up tabs; `state.mode === 'signup'` |
| `/signup` | Redirect → `/signin` with `state.mode: 'signup'` | — | — |
| `/profile/:userId` | PublicProfile | Layout | Read-only public folder workspace; `folderId` or `view=all` |
| `/view/note/:id` | PublicNoteView | **No** (full-screen viewer) | Secure viewer; zoom; Back to profile / Home |
| `/admin/login` | AdminLogin | **No** (standalone dark card) | Google + email/password sign-in; "Back to main site" |

### Protected (signed-in, non-admin)

| Path | Renders | Layout | Notes |
|------|--------|--------|--------|
| `/dashboard` | Dashboard | Layout | Shared file sidebar; My Files, Recent, Bookmarks, and Trash views; breadcrumbs, global search, Drive-style table, pagination |
| `/home` | Redirect → `/dashboard` | — | Legacy path kept for old links |
| `/manage` | Redirect → `/dashboard` | — | Keeps `folderId` / `view=all`; otherwise adds `upload=1` to open the upload dialog |
| `/notes/new` | Redirect → `/dashboard?upload=1` | — | — |
| `/notes/:id/view` | FullScreenPdfView | **No** | Secure viewer; zoom; Close → `location.state.from` or `/dashboard` |
| `/notes/:id/edit` | EditNote | Layout | Title, description, folder, visibility, replace file / Drive link; Save/Cancel/Delete |

### Admin (requires `user.role === 'admin'`)

`AdminRoute`: loading → spinner; no user → redirect `/admin/login`; not admin → redirect `/dashboard`. For `/admin/view/note/:noteId` it renders only the page (no AdminLayout). All other admin paths render `AdminLayout` + page.

| Path | Renders | Layout | Notes |
|------|--------|--------|--------|
| `/admin` | Redirect → `/admin/dashboard` | — | — |
| `/admin/dashboard` | AdminDashboard | AdminLayout | Stats + daily-signup/upload charts; **Community admin console** (spaces, categories, pending contribution review) |
| `/admin/users` | AdminUsers | AdminLayout | Table: name, email, notes count, storage, created; search; pagination |
| `/admin/users/:userId` | AdminUserDetail | AdminLayout | User card, delete user (unless self), storage limit, paginated notes with "List on Explore" per note, delete selected notes |
| `/admin/view/note/:noteId` | AdminNoteView | **No** (full-screen) | Secure viewer; "List on Explore" checkbox; Back to user |

**AdminLayout:** Sidebar (Dashboard, Users), logout → `/admin/login`, topbar with user name.

### Catch-all

| Path | Behavior |
|------|----------|
| `*` | Redirect → `/` |

---

## Page and feature index

- **Community** (`client/src/pages/Community.jsx`) – Drive-style discovery table of lightweight space summaries (search, category filter, joined vs. discover, Top Contributors) or a space detail table with a paginated topic feed. The shared sidebar adapts to discovery or space topics. URL state uses `?space=&topic=&page=&note=`. The discovery search box also searches approved notes in every space (title and description, 2+ characters) and lists matches under it; a second search box inside a space searches only that space and replaces the topic list until cleared. Search text is not kept in the URL. Notes open in a full-screen `SecureNoteModal` without comments. Bookmarking happens inline; bookmarks share browser-local, per-user storage with My Files and Public Profile.
- **ScoreCalculator** (`client/src/pages/ScoreCalculator.jsx`) – Upload panel (two dropzones + marking-scheme settings) → parses the saved NTA HTML client-side (`client/src/utils/scoreCalculatorEngine.js`) → renders Candidate Details, a Score Summary (stat tiles + status-colored breakdown bar), Section-wise Breakdown table, and a searchable/filterable Question-wise Detail table with CSV export and print. No backend calls.
- **My Files** (`client/src/pages/Dashboard.jsx`) – Drive-style workspace with shared feature sidebar, breadcrumb hierarchy starting at My Files, a top level showing Root's folders and every note without a folder, immediate child folders, global search, and a Name/Owner/Date/Size table. Recent, Bookmarks, and Trash are URL-backed views; Recent uses upload time, bookmarks retain saved order and load in API-sized batches, and Trash provides restore/purge/empty actions.
- **Upload dialog** (`client/src/components/UploadNoteModal.jsx`) – File (dropzone) or Drive-link mode, title, folder, visibility, description. Folder dialogs live in `FolderDialogs.jsx`; folder API calls in `hooks/useFolderActions.js`.
- **EditNote** – Title, description, folder, visibility, and either replace the file or switch to/from a Drive link; Save/Cancel/Delete.
- **FullScreenPdfView / PublicNoteView / AdminNoteView** – Full-screen `SecureNoteViewer` with zoom, no context menu/drag; pages render lazily via `IntersectionObserver`.
- **PublicProfile** – Blue-gradient profile-info panel with avatar/initials, bio, social links and badges; shared sidebar; read-only folder table with Root/Uncategorized, breadcrumbs, local global search, Name/Size/Time sorting and bookmark stars. `folderId` and `view=all` preserve browsing. No grid/list toggle or personal management actions.
- **AdminDashboard** – Total users/notes/storage stat cards; 30-day signup/upload line charts (recharts); Community admin console (create/edit/delete spaces, manage categories, approve/reject pending community-note contributions individually or in bulk, view/delete files per space).
- **AdminUsers / AdminUserDetail** – Standard user management: search, storage limit, "List profile on Explore", per-note "List on Explore", delete user/notes.

---

## Linking and navigation

- **Layout header (main site):** Brand (notebook-pen logo) → `/`. Signed-in users see My Files, Community, Score Calculator, an **Upload** button (`/dashboard?upload=1`, keeping the open folder) and an account menu (`AccountMenu`: Edit profile, My profile, Help, Dark mode, Sign out). Below the `lg` breakpoint the collapsed menu lists those items directly. Guests see Community, Score Calculator, theme, Sign In and Sign Up.
- **Phone tab bar (≤767px):** `MobileTabBar` is fixed to the bottom. Signed in: My Files, Community, Upload, Account (the account menu as a sheet). Guests: Home, Community, Score Calc, Sign in. Page content, toasts, the bulk-action bar and the scroll-to-top button sit above it.
- **Layout footer:** Quick links to Community, Score Calculator, My Files and My profile (signed in) / Sign In (guest); Help, Privacy Policy and Terms of Use.
- **Cross-page flows:** Community → note row → `SecureNoteModal` (in place, no route change) or → author's `/profile/:userId`; My Files → note row → `/notes/:id/view`, pencil → `/notes/:id/edit`; EditNote Cancel/Save/Delete → the note's folder in My Files; Admin Dashboard → pending contribution review inline; Admin Users → user detail → note view → back to user.

---

## Prerequisites

- **Node.js** (v18+ recommended)
- **MongoDB** (local or remote; e.g. `mongod` or Atlas)
- **Google Cloud Console** – OAuth 2.0 Web client ID for Sign-In
- **Cloudinary** (optional but recommended) – Cloud name, API key, API secret for file uploads

---

## Install & run

### 1. Clone and install dependencies

```bash
# From project root
cd server
npm install

cd ../client
npm install
```

The client `postinstall` script copies the PDF.js worker from `node_modules` to `client/public/pdf.worker.min.mjs` so the viewer works without loading from a CDN.

### 2. Environment files

**Server:** Copy `server/.env.example` to `server/.env` and set at least:

- `MONGODB_URI` – MongoDB connection string (e.g. `mongodb://localhost:27017/notes-app`)
- `JWT_SECRET` – Secret for signing JWTs
- `PORT` – Server port (default `5001`)
- `GOOGLE_CLIENT_ID` – Google OAuth 2.0 Web client ID
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` – For uploads (see [External services](#external-services--setup))
- `ADMIN_EMAIL` – Account email that gets admin role on sign-in (Google or email/password)

**Client:** Copy `client/.env.example` to `client/.env` and set:

- `VITE_GOOGLE_CLIENT_ID` – Same value as server `GOOGLE_CLIENT_ID`

### 3. Run MongoDB

Ensure MongoDB is running (e.g. start `mongod` or use a hosted URI in `MONGODB_URI`).

### 4. Start server and client

**Terminal 1 – server:**

```bash
cd server
npm run dev
```

Server runs at `http://localhost:5001` (or your `PORT`). It serves the API and connects to MongoDB.

**Terminal 2 – client:**

```bash
cd client
npm run dev
```

Client runs at `http://localhost:5173`. With `VITE_API_URL` empty, Vite proxies `/api` to `http://localhost:5001`; changing server `PORT` alone does not change that proxy.

To run the local backend at **3001**, set server `PORT=3001`, client `VITE_API_URL=http://localhost:3001`, and server `CLIENT_ORIGIN=http://localhost:5173`. Restart both processes after environment changes. Alternatively, start the backend with `PORT=3001 npm start` from `server/` (without file watching). Use `localhost` consistently for browser and API URLs. A remote `MONGODB_URI` connects the local backend to remote MongoDB; it does not make the frontend use Vercel. A hosted `VITE_API_URL` does select the hosted backend.

### 5. Production build & Hosting

For detailed instructions on deploying the server (Vercel/Railway/Render) and client (Vercel/Netlify/Cloudflare), setting up external services, and linking the frontend and backend, please see the **[Hosting Guide (hosting.md)](hosting.md)**.

---

## Environment variables

### Server (`server/.env`)

| Variable | Required | Description |
|----------|----------|-------------|
| `MONGODB_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | Secret used to sign JWT tokens |
| `PORT` | No | Server port (default `5001`) |
| `CLIENT_ORIGIN` | No | Allowed frontend origins, comma-separated; use `http://localhost:5173` locally and configure production origins explicitly |
| `GOOGLE_CLIENT_ID` | Yes* | Google OAuth 2.0 Web application client ID |
| `GOOGLE_API_KEY` | No | Google Drive API key (same Cloud project, Drive API enabled, key restricted to the Drive API). Enables Drive folder import and real name/type checks for Drive file links; without it, single file links still save unchecked. Server-side only |
| `CLOUDINARY_CLOUD_NAME` | Yes* | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Yes* | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Yes* | Cloudinary API secret (keep server-side only) |
| `ADMIN_EMAIL` | No | Email that gets promoted to admin on sign-in (Google or email/password); also used by `seed:admin` |

\*Required for full functionality (Sign-In and file uploads; Google Drive link uploads work without Cloudinary).

### Client (`client/.env`)

| Variable | Required | Description |
|----------|----------|-------------|
| `VITE_API_URL` | Yes (prod) | Backend origin without `/api`; empty uses the localhost:5001 Vite proxy; set `http://localhost:3001` for a local API on 3001. |
| `VITE_GOOGLE_CLIENT_ID` | Yes* | Same as server `GOOGLE_CLIENT_ID` for Google Sign-In button |

---

## Main functions & implementation

### Authentication

- **Sign-in:** Either `POST /api/auth/google` (verifies Google ID token, finds-or-creates the user, links `googleId` to an existing email match) or `POST /api/auth/signup` / `POST /api/auth/signin` (bcrypt password). Both paths promote the account to `role: 'admin'` if its email matches `ADMIN_EMAIL`. All issue a 7-day JWT.
- **Protected routes:** `ProtectedRoute` checks `AuthContext`; if not authenticated, redirects with `state.from` so the user returns after login.
- **Admin:** `AdminRoute` checks JWT and `user.role === 'admin'`.
- **Profile editing:** `PUT /api/auth/profile` updates `name`, `bio`, and `socialLinks.*`. Profile picture is only ever set from the Google OAuth payload — there's no upload/edit path for it.

**Implementing auth elsewhere:** Use `AuthContext` (`useAuth()`) for `user`, `isAuthenticated`, `setToken`, `signOut`. Call `api()` from `client/src/api/client.js` which sends `Authorization: Bearer <token>`.

### Notes & folders

- **List notes:** `GET /api/notes?page=1&limit=10&folderIds=...&search=...&sort=modified` (auth). Only returns non-trashed notes, with `communitySpaceId` populated to `{ _id, name }`. `sort` is `modified` (default, `updatedAt` newest first), `uploaded` (`createdAt` newest first), `name` (title A–Z, case-insensitive) or `size` (largest first); each has a stable ID tie-breaker and unknown values fall back to `modified`.
- **Upload:** `POST /api/notes` (multipart: `file`, or `driveLink` instead of a file, + `title, description, folderId, isPublic`). Enforces the per-user storage quota on file uploads (not on Drive links).
- **Google Drive folder import:** the Upload dialog sends a pasted link to `GET /api/notes/drive-info`, which reads it with the Drive API v3 (`server/lib/driveHelper.js`, key from `GOOGLE_API_KEY`, never sent to the browser or logged). For a folder, the client recreates the folder tree like a folder upload and queues one `POST /api/notes` per supported file with its Drive file link. Files stay in Drive: if the owner stops sharing or deletes one, that note stops opening.
- **Edit / replace file / switch to a Drive link:** `PUT /api/notes/:id`.
- **Soft-delete / Trash:** `DELETE /api/notes/:id` moves a note to trash (`deletedAt` set); `GET /api/notes/trash/list`, `PUT /api/notes/trash/restore/:id`, `DELETE /api/notes/trash/purge/:id`, `POST /api/notes/trash/empty`. Trash auto-purges anything older than 30 days on next `trash/list` fetch. **Note:** `POST /api/notes/bulk-delete` (used by Manage's bulk actions) hard-deletes directly and bypasses trash — this is an intentional shortcut in the current implementation, not a bug to "fix" without checking with whoever relies on that bulk behavior.
- **Bulk actions:** `POST /api/notes/bulk-delete`, `PUT /api/notes/bulk-move`, `PUT /api/notes/bulk-visibility`.
- **Folders:** `GET/POST/PUT/DELETE /api/folders` (auth). Unlimited nesting; omitted folder parents default to `Root`. On first access, legacy top-level folders move under `Root` and unfiled notes move to `Uncategorized`.

### Visibility and folder invariants

Shared filters in `server/lib/noteVisibility.js` combine constraints with `$and`. Active notes have `deletedAt: null`; public grants are independently `isPublic`, `listedOnExplore`, or an approved Community reference. Owners can read active private notes through owner routes. Trashed notes are excluded from normal note/file, bookmark, profile, sitemap and Community reads. Community surfaces/actions require active approved contributions. Inaccessible note reads use 404.

Contributing, reviewing/rejecting, uncontributing and deleting a Community space preserve independent public flags. Historical forced `isPublic: true` values are not reverted. `listedOnExplore` remains an admin-only grant, and public-profile folder records are not filtered at the API boundary.

Folder assignment and movement validate owner access; self/descendant moves and case-insensitive duplicate sibling names are rejected. Root and Uncategorized cannot be renamed/moved/deleted, and Uncategorized cannot contain folders. Deleting an ordinary folder sends direct notes to Uncategorized and promotes direct child folders to its parent, keeping descendants attached; promotion conflicts return 409.

### Community

- **Browse:** `GET /api/community-spaces` returns lightweight space and topic counts, `membersCount`, and viewer-specific `isJoined` when authenticated. It does not return notes or member IDs.
- **Topic feed:** `GET /api/community-spaces/:spaceId/notes?topic=General&page=1&limit=20` returns at most 50 approved active notes, stable newest-first pagination, and author details. `GET /api/community-spaces/notes/:noteId` resolves direct note links.
- **Search:** `GET /api/community-spaces/search?q=deadlock&spaceId=&page=1&limit=20` searches approved active notes by title or description (case-insensitive, regex characters treated as plain text), across all spaces or one.
- **Join/leave:** `POST /api/community-spaces/:id/toggle-join` (auth).
- **Contribute / remove a note:** `PUT /api/notes/:id/contribute` sets `communitySpaceId`/`communityTopic` and `status: 'pending'` without changing the owner's public setting. Community review controls Community visibility; an existing `isPublic` or admin `listedOnExplore` grant remains independent. `PUT /api/notes/:id/uncontribute` unlinks the note and sets `status: 'approved'` while preserving those grants.
- **Admin curation:** space/category CRUD and pending-contribution review all live under `/api/admin/*` (see [API reference](#api-reference)) — the member-facing `communityRoutes.js` never creates/deletes spaces or approves contributions.

### Score Calculator

- **Route:** `/score-calculator`, public. Fully client-side — no API calls, no data persisted.
- **Engine:** `client/src/utils/scoreCalculatorEngine.js` — `parseResponseSheet(html)`, `parseAnswerKey(html)`, `computeScore(responseData, keyData, opts)`, all pure functions built on `DOMParser`.
- **UI:** `client/src/pages/ScoreCalculator.jsx` + `client/src/components/scoreCalculator/*` (`UploadPanel`, `CandidateDetails`, `ScoreSummary`, `SectionBreakdownTable`, `QuestionDetailTable`).

### Public

- **Public profile:** `GET /api/public/profile/:userId` — returns an existing user, all their folder records, and only active publicly visible notes, plus computed contributor badges. It currently does not gate access on `profileListedOnExplore` or public-note count. The frontend hides unrelated folder rows; this is not API-level folder privacy.
- **Public note:** `GET /api/public/notes/:id` and `.../file` — active notes are visible if `isPublic`, `listedOnExplore`, or approved-community. Trashed notes are hidden through normal read routes until restored.
- **Record a view:** `POST /api/public/notes/:id/view` (optional auth) — 404 for notes that aren't publicly visible, otherwise 204. Counts at most once per viewer per note per day (`NoteView` unique index); skips the owner and crawler user agents. A new view increments `Note.viewCount` (without touching `updatedAt`); no per-day totals are kept.
- **Profile stats:** `GET /api/public/profile/:userId/stats` — `{ publicNotes, communityNotes, spaces: [{ _id, name, count }], totalViews, topNotes: [{ _id, title, viewCount }] }`.

### Admin

See the full endpoint list in [API reference](#api-reference) — admin now covers users, note moderation, community space/category CRUD, and pending community-contribution review, all gated by `authMiddleware` + `adminMiddleware`.

### PDF viewer

- **Component:** `SecureNoteViewer` (lazy: `SecureNoteViewerLazy`) uses `react-pdf`; PDF pages render lazily via `IntersectionObserver` (loads/unloads as you scroll) and track the "active" page for a page-number indicator. Worker loaded from `public/pdf.worker.min.mjs` (same-origin).
- **File sources:** transparently supports Cloudinary URLs, local disk (legacy), or a Google Drive link (proxy-streamed server-side via `server/lib/driveHelper.js`, bypassing Drive's virus-scan interstitial page) — the client never knows which one it's getting.

### File upload limit (10 MB)

- **Server:** `server/middleware/uploadMiddleware.js` – Multer `limits.fileSize = 10 * 1024 * 1024`.
- **Client:** `client/src/utils/uploadFile.js` – `MAX_FILE_SIZE = 10 * 1024 * 1024`.
- Google Drive link uploads are not subject to this limit (the file lives on Drive, not Cloudinary).

---

## External services & setup

### MongoDB

Install locally or create a cluster at [MongoDB Atlas](https://www.mongodb.com/cloud/atlas). Set `MONGODB_URI` in `server/.env`.

### Google Sign-In (OAuth 2.0)

1. [Google Cloud Console](https://console.cloud.google.com/) → APIs & Services → Credentials → Create OAuth 2.0 Client ID ("Web application").
2. Add authorized JavaScript origins (e.g. `http://localhost:5173`, your production URL).
3. Set `GOOGLE_CLIENT_ID` (server) and `VITE_GOOGLE_CLIENT_ID` (client).

### Cloudinary

1. Sign up at [Cloudinary](https://cloudinary.com) → Dashboard → Settings → Security (API Keys).
2. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` in `server/.env`.
3. Never expose the API secret to the client. Notes can also be added via a public Google Drive link with no Cloudinary dependency.

---

## Project structure

```
Notes Handling/
├── client/                 # React (Vite) frontend
│   ├── public/
│   │   └── pdf.worker.min.mjs   # PDF.js worker (same-origin)
│   ├── src/
│   │   ├── api/            # API client (fetch + auth header, blob fetch w/ progress)
│   │   ├── components/     # Layout, AccountMenu, MobileTabBar, ProtectedRoute, AdminRoute,
│   │   │                   # AdminLayout, AppModal, ConfirmModal, ErrorBoundary,
│   │   │                   # FolderTreeSelect, FolderDialogs, UploadNoteModal, TableSkeleton,
│   │   │                   # WorkspaceSidebar, MyFilesSidebar, DriveFileTable,
│   │   │                   # SortBySelect, SecureNoteViewer(Lazy)
│   │   │   ├── community/  # CommunityIcon, CommunityNoteSearch, ContributeModal,
│   │   │   │               # GateHomepageGrid, GateHomepageSkeleton, GateCommunityDetail,
│   │   │   │               # GateNoteList (TSX), SecureNoteModal
│   │   │   ├── scoreCalculator/  # UploadPanel, CandidateDetails, ScoreSummary,
│   │   │   │               # SectionBreakdownTable, QuestionDetailTable
│   │   │   └── admin/      # AdminLayout
│   │   ├── context/        # AuthContext, ToastContext
│   │   ├── hooks/          # useBookmarks, useDarkMode, useFolderActions
│   │   ├── pages/          # Home, Community, ScoreCalculator, Dashboard, EditNote,
│   │   │                   # FullScreenPdfView, PublicProfile, PublicNoteView, SignIn, AdminLogin
│   │   │   └── admin/       # AdminDashboard, AdminUsers, AdminUserDetail, AdminNoteView
│   │   ├── styles/         # edura.css (theme)
│   │   └── utils/          # folderTree, publicProfileFiles, sortNotes, bookmarks, storage, communityFeed, scoreCalculatorEngine
│   ├── .env.example
│   ├── package.json
│   └── vite.config.js
├── server/                 # Express backend
│   ├── lib/                 # cloudinary, drive, storage and visibility helpers
│   ├── middleware/          # authMiddleware, adminMiddleware, uploadMiddleware (Multer)
│   ├── models/               # User, Note, Folder, CommunitySpace, Comment, Annotation
│   ├── routes/                # authRoutes, adminRoutes, folderRoutes, noteRoutes,
│   │                          # publicRoutes, communityRoutes
│   ├── scripts/               # demo and admin user seeds
│   ├── .env.example
│   └── package.json
├── builds/                  # (generated, not committed) local deploy packages — see Scripts
└── docs/                   # README, architecture, frontend, viewer, hosting and runbooks
```

---

## Scripts

### Server (`server/`)

| Script | Command | Description |
|--------|--------|-------------|
| dev | `npm run dev` | Start server with `--watch` |
| start | `npm start` | Start server (production) |
| test | `npm test` | Run API and utility tests; API fixtures require `mongod` on `PATH` |
| seed:admin | `npm run seed:admin` | Create/update admin user (uses `ADMIN_EMAIL`) |
| seed:demo | `npm run seed:demo` | Create demo user (see script) |

### Client (`client/`)

| Script | Command | Description |
|--------|--------|-------------|
| dev | `npm run dev` | Start Vite dev server (proxy `/api` to server) |
| build | `npm run build` | Build for production into `dist/` |
| preview | `npm run preview` | Serve `dist/` locally |
| test | `npm test` | Run node:test utility tests for folders, public profiles, bookmarks, Community and storage |
| postinstall | (runs after `npm install`) | Copy PDF.js worker to `public/pdf.worker.min.mjs` |

### Validation and maintenance notes

Run tests from the relevant package directory. Server API fixtures require `mongod` on PATH and create disposable test databases; do not point tests at production. Client builds retain Recharts admin charts. The former missing PanoramaContext package error is not an expected acceptance failure; large-chunk warnings may remain. Commands here are instructions, not a claim that tests or migrations ran during this documentation update.

### Packaging a local deploy bundle

There's no single repo-level build script; client and server are packaged separately:

```bash
cd client && npm run build          # → client/dist/
```

The server has no build step (plain ESM, no bundler) — its deployable package is simply its git-tracked files (everything except `node_modules/`, `.env`, `server/uploads/`), which is exactly what `git ls-files server/` returns. A `builds/` folder with `builds/client/` + `builds/server/` (and matching `client-build.zip` / `server-build.zip`) can be assembled locally from those two outputs when you need a zipped artifact to hand off; it isn't committed (add `builds/` to `.gitignore` if you start generating it regularly).

---

## API reference

Base URL: `/api`. Endpoints marked **auth** require `Authorization: Bearer <token>`; **admin** requires an admin JWT.

### Auth (`/api/auth`)

| Method & path | Auth | Body | Notes |
|---|---|---|---|
| `POST /google` | none | `{ credential }` | Google ID token; find-or-create user; auto-admin if email matches `ADMIN_EMAIL` |
| `POST /signup` | none | `{ name, email, password }` | Password min 6 chars |
| `POST /signin` | none | `{ email, password }` | bcrypt compare |
| `GET /me` | auth | — | Current user |
| `PUT /profile` | auth | `{ name?, bio?, socialLinks?{github,linkedin,twitter,website} }` | No `picture`/`email` editing here |

### Notes (`/api/notes`)

| Method & path | Auth | Notes |
|---|---|---|
| `GET /` | auth | `page, limit, folderId, folderIds, search, sort` (`modified` default, `uploaded`, `name`, `size`) — non-trashed only |
| `GET /storage` | auth | `{ usedBytes, limitBytes, unmeasuredCount }`; usage covers app-stored files, not external Drive links |
| `GET /bookmarks` | auth | `?ids=` — at most 100 IDs per batch; owner-active-private or publicly accessible active notes; client restores saved order |
| `GET /drive-info` | auth | `?link=` a Drive file or folder link (needs `GOOGLE_API_KEY`, else 503). File: `{ kind: 'file', file }`; folder: `{ kind: 'folder', name, files, truncated }`, listing sub-folders breadth-first up to 100 files / 50 folders. Each file is `{ id, name, mimeType, size, link, path?, supported, reason }`; Google Docs, shortcuts and non-PDF/image types are `supported: false`. 404 when not shared with "Anyone with the link" |
| `GET /:id` / `GET /:id/file` | auth | Owned note; file streams from Cloudinary, Drive link, or disk |
| `POST /` | auth | Multipart `file` **or** `driveLink`, + `title, description, folderId, isPublic, communitySpaceId?, communityTopic?`. Folder links are rejected (400); with `GOOGLE_API_KEY` the Drive file must be shared and a PDF/image, and its real name, type and size are stored |
| `PUT /:id` | auth | Update fields; optional replacement `file` or `driveLink` (same Drive checks as `POST /`) |
| `PUT /:id/contribute` / `PUT /:id/uncontribute` | auth | Link/unlink note to a community space |
| `DELETE /:id` | auth | Soft-delete (trash) |
| `GET /trash/list` | auth | Auto-purges 30-day-old trash, returns the rest |
| `PUT /trash/restore/:id` / `DELETE /trash/purge/:id` / `POST /trash/empty` | auth | Trash management |
| `POST /bulk-delete` | auth | **Hard**-deletes, bypasses trash |
| `PUT /bulk-move` / `PUT /bulk-visibility` | auth | Bulk folder move / visibility change |

### Folders (`/api/folders`)

`GET /`, `POST /`, `PUT /:id`, `DELETE /:id` — all auth, all scoped to the current user.

### Public (`/api/public`) — no auth

`GET /profile/:userId`, `GET /profile/:userId/stats`, `GET /notes/:id`, `GET /notes/:id/file`, `POST /notes/:id/view` (optional auth).

`GET /notes/:id/file` replies with `Cache-Control: public, max-age=0, s-maxage=300`, so Vercel's CDN keeps a public note's file for 5 minutes and later viewers skip the Google Drive or Cloudinary fetch. The client sends these requests without an `Authorization` header, because Vercel never caches a request that has one. Trade-off: after a note is made private or deleted, its file can still be fetched by this URL for up to 5 minutes. Error replies and the owner route `/api/notes/:id/file` are never cached.

Replies that show someone else's note (public note, profile, Community lists, search and note, other people's bookmarks) never include `driveLink`, `fileUrl` or `fileName`; they carry `isDrive` instead, and the file is only reachable through `/file`. The owner's own routes still return them.

Every note file reply (owner, public and admin `/file`) sets `Content-Type` from the note's stored type, and only when it is an allowed upload type (otherwise `application/octet-stream`). It also sends `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`, so a mislabeled or swapped file can't run as a page. All API replies send `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`.

### Community (`/api/community-spaces`)

| Method & path | Auth | Notes |
|---|---|---|
| `GET /` | optional | Lightweight space/topic counts and viewer membership; no note bodies or member IDs |
| `GET /search` | optional | `q` (2–100 chars, plain text, matches title or description), optional `spaceId`, `page`, `limit` (max 50); approved active notes newest first, with author and space name. 400 for a bad query, 404 for an unknown space |
| `GET /:spaceId/notes` | optional | Paginated approved active topic notes (`topic`, `page`, `limit`) |
| `GET /notes/:noteId` | optional | Approved active note detail for direct links |
| `GET /top-contributors` | none | Top 4 by approved note count |
| `POST /:id/toggle-join` | auth | Join/leave |

### Admin (`/api/admin`) — all require admin JWT

| Group | Endpoints |
|---|---|
| Stats | `GET /stats` |
| Users | `GET /users`, `GET /users/:userId`, `PUT /users/:userId`, `DELETE /users/:userId` |
| Notes | `GET /notes/:id`, `PATCH /notes/:id` (`listedOnExplore`), `GET /notes/:id/file`, `DELETE /notes` (bulk) |
| Community spaces | `GET /community-spaces`, `POST /community-spaces`, `PUT /community-spaces/:id`, `DELETE /community-spaces/:id`, `GET /community-spaces/:id/notes` |
| Community requests | `GET /community-requests`, `PUT /community-requests/:id`, `PUT /community-requests/bulk-review` |
| Community categories | `GET /community-categories`, `POST /community-categories`, `DELETE /community-categories/name/:name` |

---

## Data models

### User

| Field | Type | Notes |
|---|---|---|
| name, email | String | required |
| password | String | optional (Google-only accounts have none) |
| googleId | String | sparse unique, set by Google sign-in |
| picture | String | set only via Google OAuth payload |
| role | String | `'user'` \| `'admin'` |
| storageLimitBytes | Number | default 50 MB |
| bio | String | max 500 chars, user-editable |
| socialLinks | Object | `{github, linkedin, twitter, website}`, user-editable |
| profileListedOnExplore | Boolean | admin-only toggle |

### Folder

`name`, `userId`, `parentId` (null = top level), `order`, `systemType` (`root`, `uncategorized`, or null). System folders are protected siblings.

### Note

| Field | Notes |
|---|---|
| title, description | — |
| fileName, fileUrl | Cloudinary asset (public_id / delivery URL) |
| driveLink | Alternative to file upload; proxy-streamed server-side |
| originalName, mimeType, size | — |
| userId, folderId | owner, optional folder |
| isPublic, listedOnExplore | owner-set / admin-set visibility |
| communitySpaceId, communityTopic | set when contributed to Community |
| status | `'approved'` \| `'pending'` \| `'rejected'` |
| deletedAt | trash timestamp, null when active |
| viewCount | views counted by `POST /api/public/notes/:id/view` |

### NoteView

`noteId`, `viewerKey` (`u:<userId>` or `a:<hash>`), `day` (UTC `YYYY-MM-DD`), `createdAt` — unique on `(noteId, viewerKey, day)`; TTL index removes rows after 2 days.

### CommunitySpace

`name`, `code`, `icon` (Lucide icon name), `description`, `topics[]`, `adminId`, `category`, `color`, `tags[]`, `rules[]`, `members[]`, `membersCount`.

### CommunityCategory

`name` (unique) — flat list used to group spaces (e.g. "Technology", "Science"); admin-managed.

### Comment

`noteId`, `userId`, `text` (max 1000 chars). Legacy: no API creates comments any more; the model stays so deleting a user or a Community space clears old records.

### Annotation

`noteId`, `userId`, `pageNumber`, `x`, `y` (percentage coords), `text` (max 1000 chars), `color`. Legacy: no API creates annotations any more; the model stays so deleting a user clears old records.

---

## Security (note viewer)

- **Copy/download deterrents:** Right-click and drag disabled on the viewer wrapper; these do not prevent an authorized browser from accessing received bytes.
- **No print:** Print CSS hides content and shows a short message.
- **Screenshot:** Cannot be fully prevented; deterrent watermark shown instead.

---

## Important points

1. **PDF viewer:** The worker must be served from your app. The client copies it to `public/pdf.worker.min.mjs` on install; do not remove that file or the postinstall script.
2. **Admin:** Any account whose email matches `ADMIN_EMAIL` becomes admin automatically on sign-in (Google or email/password), not just Google.
3. **Community visibility:** Notes only appear in a Community space's topic feed once `status: 'approved'` — new contributions start `'pending'` and need an admin to approve them via the Community admin console on `/admin/dashboard`.
4. **Trash:** `DELETE /api/notes/:id` and `POST /api/notes/bulk-delete` both soft-delete (set `deletedAt`); My Files offers Undo, which calls `PUT /api/notes/trash/restore/:id` per note.
5. **Upload limit:** 10 MB per file (client and server), enforced only for Cloudinary uploads — Google Drive link notes aren't subject to it.
6. **CORS:** For production, set `CLIENT_ORIGIN` in `server/.env` to your frontend URL so the API only accepts requests from that origin.
7. **Documentation:** [PROJECT.md](PROJECT.md) describes current architecture; [FRONTEND_DESIGN.md](FRONTEND_DESIGN.md) describes current UI.
