# Frontend Design — Notes Handling

Current UI behavior and implementation guide. See [README](README.md) for setup and API details, [Project Architecture](PROJECT.md) for access/data rules, and [Technology and Viewer](TECHNOLOGY_AND_VIEWER.md) for file rendering.

## 1. Shared design and navigation

The React/Vite client uses Bootstrap, Inter body text, Plus Jakarta Sans headings, Lucide icons and shared CSS variables in `client/src/styles/edura.css`. Dark mode is persisted under `edura-theme` and applied through `data-theme` on the document element.

`WorkspaceSidebar` supplies a 280px desktop sidebar shell (My Files and Community live in the top navbar, not the sidebar). Dashboard uses `MyFilesSidebar`; Community supplies its own discovery/topic navigation; Public Profile supplies Public Files and All Notes. Blue active states, focus outlines, breadcrumbs, compact controls and scannable tables create continuity. On mobile the sidebar becomes compact horizontal navigation; file tables scroll inside their own area.

The top navbar links signed-in users to My Files, Community and Score Calculator, with a primary **Upload** button (`/dashboard?upload=1`, plus `folderId` when a folder is open). The avatar/initials button opens `AccountMenu` (Edit profile, My profile, Help, Dark mode, Sign out); it closes on Escape or an outside click and returns focus to the avatar. Below the `lg` breakpoint the collapsed navbar lists those items directly. Guests have Community, Score Calculator, theme, Sign In and Sign Up. The brand (notebook-pen logo) links to `/`. The profile modal edits name, bio and social links; the public profile itself is read-only.

On phones and tablets (≤991px, where the navbar collapses) `MobileTabBar` adds a fixed bottom bar: My Files, Community, Upload and Account (the same account menu as a sheet) when signed in; Home, Community, Score Calc and Sign in for guests. Items in the bottom bar are left out of the collapsed menu. The sidebars (`WorkspaceSidebar`) have no My Files / Community switch at any width: the top navbar or the bottom bar already has them. `.has-mobile-tab-bar` pads the page so the footer, toasts, the bulk-action bar, the uploads panel and the scroll-to-top button stay above it.

## 2. Routes and URL state

| Route | Access | Behavior / query parameters |
|---|---|---|
| `/` | Any | Redirect to Dashboard if signed in, otherwise Community |
| `/dashboard` | Signed in | Top-level My Files; `folderId` for browsing; `view=all`, `recent`, `bookmarks`, or `trash` |
| `/manage` | Signed in | Upload and folder/note management; `folderId` preserves folder location |
| `/community` | Public browsing | `space`, `topic`, `page`, `note`; joining and contributing require authentication |
| `/profile/:userId` | Public, subject to API eligibility | `folderId` for browsing or `view=all`; search/sort are local state |
| `/view/note/:id` | Public note access | Public full-screen viewer |
| `/notes/:id/view` | Signed in | Personal full-screen viewer |
| `/notes/:id/edit` | Signed in | Personal metadata, folder, visibility and file/source editing |
| `/score-calculator` | Public | Client-side score calculation |
| `/signin` | Public | Google or email/password sign-in and sign-up tabs |
| `/admin/login` | Public entry | Separate admin login |
| `/admin/dashboard` | Admin | Statistics/charts and Community curation |
| `/admin/users`, `/admin/users/:userId` | Admin | User, storage and note administration |
| `/admin/view/note/:noteId` | Admin | Standalone admin viewer |

Compatibility redirects: `/home` → `/dashboard`, `/explore` → `/community`, `/notes/new` → `/dashboard?upload=1`, `/manage` → `/dashboard` (keeps `folderId` / `view=all`, otherwise opens the upload dialog), `/signup` → sign-up tab on `/signin`, `/admin` → admin dashboard. Unmatched routes redirect to `/`. Admin pages use AdminLayout except the standalone viewer. Public and personal full-screen viewers omit the normal Layout.

## 3. My Files

### My Files

Top-level My Files shows the contents of Root: its folders, then every note in Root or Uncategorized. The system folders are never listed or named; breadcrumbs start at My Files, and a link to either opens the top level. Folder navigation shows immediate children and notes, with ancestors in the breadcrumb. All Notes and global search allow cross-folder access. The shared DriveFileTable displays folders first, then notes with Name, Owner, Date and Size; unavailable size is a dash.

- Recent lists all active notes by original upload time (`sort=uploaded`), paginated; editing does not make an old upload recent.
- Bookmarks use browser-local, per-user IDs. The client loads accessible notes through batches of at most 100 IDs and preserves saved order; inaccessible results are omitted. Star controls synchronize through the shared hook.
- Trash uses deletion dates and provides restore, permanent deletion and empty-trash. Its API fetch also expires trash older than 30 days.
- The sidebar includes Recent, Bookmarks, Trash, a compact storage meter and an Upload button. Storage counts app-stored bytes including Trash, excludes Drive links and reports unknown sizes. A zero-byte quota is handled explicitly.

### Upload, folders and bulk actions

The old Manage page was merged into My Files. The toolbar has **Upload** (dialog with file or Drive-link mode, title prefilled from the file name, folder, visibility, description), **New folder**, a **Sort** select (Last modified, Date uploaded, Name, Size; sent to the API as `sort=`) and **Select**. Dragging files or folders onto My Files opens the upload dialog for the open folder with all of them listed. `/dashboard?upload=1` opens the dialog (used by the header Upload button).

The dialog takes one file (title and description fields, as before), several files, or a folder via **Upload a folder instead** (`webkitdirectory`). With several files it lists each with its size and a remove button; rejected files are struck through with the reason and skipped; titles come from file names; folder and visibility apply to all. A warning disables Submit when the files need more than the storage left. Folder uploads first create the sub-folder tree under the chosen folder (under Root when the target is Uncategorized), reusing same-name folders. In **Google Drive link** mode, a pasted link is checked through `GET /notes/drive-info` once typing pauses. A file link shows its name, type and size and prefills the title; an unsupported type (such as a Google Doc) disables Save. A folder link lists the folder's files, including sub-folders, in the same list as a folder upload, with Google Docs and other types struck through; **Import N files** creates the folder tree and queues one Drive-link note per file. If the server has no Drive API key, file links still save unchecked and folder links show that import isn't set up. Submitting hands the files to the upload queue (`UploadsContext`, 2 at a time) and closes the dialog. The floating **uploads panel** (bottom-right, above the tab bar on phones) shows each file's progress, Cancel, Retry, failures with the server's message, and an Open folder link once done; it stays across pages and warns before leaving while uploads run. My Files refreshes as each upload completes.

In **Bookmarks**, each row has a cloud button to **save the note offline** on this device, and a line shows how many notes are saved and their size. Offline copies of notes that were unbookmarked, deleted or made private are removed the next time Bookmarks loads. When the server can't be reached, Bookmarks lists the saved notes instead, and the viewers open them. A yellow bar under the header says when the device is offline.

Select mode adds checkboxes to the owner's notes and a sticky bar with Select all on this page, Move, Make public, Make private and Move to Trash (with Undo). Selection resets whenever the list changes. Ordinary folder rows have Rename, Move and Delete buttons.

The current folder preselects an upload destination; the folder picker can override it. Without a destination, notes go to Uncategorized. New ordinary folders default under Root. Pickers and file locations show both as "My Files" and paths without them ("GATE / OS"). Shared pickers support full paths and deep nesting, including Edit Note.

Folder controls support create, rename, move and delete. Moves retain the folder's attached notes and descendants. The server validates ownership, cycles and case-insensitive sibling uniqueness. System folders are protected, and Uncategorized accepts notes but no subfolders. Deleting an ordinary folder moves direct notes to Uncategorized and promotes direct children; a sibling-name conflict blocks deletion. Single and bulk note deletion both move notes to Trash and offer Undo.

## 4. Community workspace

Discovery uses the shared sidebar with Joined Spaces, Discover and category navigation. A main search toolbar filters space discovery; from 2 characters it also lists matching approved notes from every space (title and description, debounced 300 ms) right under the search box, each with its space and topic. Inside a space, a second search box searches that space only and replaces the topic table until Clear is pressed or another topic is picked. Top Contributors appear as a compact strip; space rows show name/description, category, member count, approved note count and membership action.

Inside a space, the sidebar offers return-to-spaces and topics with note counts. Breadcrumbs show Community → Space → Topic. The heading retains description, membership controls and Contribute. Notes use a table with title, contributor, date added and bookmark/action controls; there is no grid/list toggle. Feed ordering is newest-first with pagination.

Space summaries, contributor summaries, paginated topic feeds and note detail are fetched separately. Existing URL parameters preserve direct links and browser navigation. Joining/leaving, contributing an existing personal note, removing one's own contribution, bookmarking and opening notes remain supported. Contributions start pending review; normal Community feeds contain only active approved contributions.

SecureNoteModal opens via the `note` parameter. The viewer no longer has a comment button or comment panel. Comment endpoints remain on the backend; do not describe them as an available viewer interaction. Shared star controls match My Files and Public Profile.

## 5. Public Profile workspace

`GET /api/public/profile/:userId` remains authoritative for eligibility, notes, folders, badges and social links. The page does not expand visibility or modify public/private flags.

### Profile and navigation

- A compact rounded blue-gradient info panel contains avatar/initials, name, public-note count, bio, earned badges and social links. Text and badge contrast are adapted for the colored surface; dark mode uses a deeper blue gradient.
- Below it, `ProfileStats` loads separately (a skeleton meanwhile, hidden on error): notes in Community, total views, the spaces contributed to, and the 3 most viewed notes.
- Shared sidebar links lead to My Files and Community, followed by the owner's name and Public Files / All Notes. There are no storage, Trash or upload controls in this sidebar.
- Breadcrumbs above the toolbar show Public Files → Folder → Subfolder, with the current location emphasized. Header padding, toolbar-to-table spacing and mobile wrapping use the shared theme.
- Public Files starts at the top level, which shows Root's folders and the notes in Root, Uncategorized or an unlisted folder; system folders are not shown. Only folders containing returned notes or necessary ancestors are retained.

### Files and actions

The table is the only presentation: Name, Owner, Date modified, Size and actions. Alphabetical folders appear before notes, with system folders first. Descriptions and Community space/topic labels remain secondary text. Unknown sizes display a dash. Name links and Open always use `/view/note/:id`, including for the owner; editing, deletion and restore actions are absent.

Global search matches titles, descriptions and original filenames across folders. Search results and All Notes show full folder paths to distinguish duplicate names. Notes sort by Name (default), Size or Time; folders stay alphabetical. Bookmark stars use the visitor's existing bookmark hook and update without refetching the profile.

### State and resilience

`folderId` and `view=all` preserve browsing across refresh and browser history. Search/sort remain local; switching profile owners resets them. Folder/view changes clear search. Requests are aborted or ignored when obsolete. Invalid folder URLs return to Public Files after loading.

`publicProfileFiles` builds a display tree using shared folder utilities, normalizing orphan/cyclic links consistently for child selection and breadcrumbs. Notes with missing/unknown folder references go to display-only Uncategorized. These repairs do not write to MongoDB. Loading, unavailable-profile/Retry, empty-folder and no-search-results states are supported.

## 6. Shared components and data responsibilities

| Component/helper | Use |
|---|---|
| Layout / EditProfileModal | Navbar, footer, theme toggle and account profile editing |
| AccountMenu / MobileTabBar | Header account dropdown (also the phone tab bar's Account sheet) and the phone bottom tab bar |
| AppModal | Shared dialog: Escape/backdrop close, focus on open and back to the opener on close |
| UploadNoteModal / uploadFile utilities | Upload dialog (files, folder or Drive link) and file type/size checks |
| UploadsContext / UploadsPanel / uploadQueue / folderUpload | Background upload queue (2 parallel, XHR progress via `apiUpload`), floating progress panel, folder-tree planning and dropped-folder reading |
| ProfileStats / useRecordView | Profile stats strip; records one view when a public note opens |
| offlineNotes / useOnlineStatus | Offline file URL and stale-copy helpers; online/offline state for the offline bar |
| FolderDialogs / useFolderActions | New folder, move folder and move notes dialogs; folder create/rename/move/delete calls |
| TableSkeleton | Loading placeholder rows for file and Community tables |
| CommunityNoteSearch | Debounced Community note search results, reusing GateNoteList |
| WorkspaceSidebar / MyFilesSidebar / CommunitySidebar | Shared navigation shell and context-specific items |
| DriveFileTable | Personal file table and owner actions; Public Profile reuses presentation styles with its own read-only table |
| FolderTreeSelect / folderTree utilities | Deep hierarchy options, full paths, descendants and malformed-link safeguards |
| useBookmarks / bookmarks utilities | User-scoped localStorage and same-tab/cross-tab synchronization |
| publicProfileFiles | Public display tree, folder retention, global search and sorted note selection |
| SortBySelect / sortNotes | Name, Size and Time choices |
| SecureNoteViewer / SecureNoteViewerLazy | Image/PDF display, lazy pages and blob loading; starts the PDF worker when its code loads. pdf.js runs with `isEvalSupported: false`, and links inside a PDF open in a new tab (`noopener noreferrer nofollow`) |
| notePrefetch / sharedDownload | Starts a Drive note's file download when its row is hovered (150 ms), focused or pressed, so Google's 1–3 s wait overlaps with the click. Drive notes (`driveLink` on your own notes, `isDrive` on other people's) up to 10 MB with a known size only; skipped offline and with Save-Data. Used by DriveFileTable, GateNoteList and Public Profile. One download per file is shared by the prefetch and the viewer |
| AuthContext / ToastContext | Session and UI feedback |
| api / apiForm / apiUpload / blob helpers | Configured API origin, auth headers, JSON, uploads with progress, file fetching, the 1-hour file cache and offline copies (cleared on sign-out) |

Viewer restrictions deter copying/printing but do not guarantee screenshot or download prevention.

Admin retains user/storage management, visibility controls, Community spaces/categories/review and Recharts statistics. The Score Calculator retains browser-only HTML/MHTML parsing, marking settings, breakdowns, CSV export and print.

## 7. Verification checklist

Run `npm test` and `npm run build` from `client/`. Utility tests cover deep folder trees, malformed links, public-note reachability, search/sorting, bookmarks, Community URL/pagination helpers and storage formatting. Recharts is retained for admin charts; the former incomplete-package error is not an expected build failure. Large bundle warnings may remain.

Manually check desktop/mobile and light/dark themes; keyboard focus and table overflow; the top level (no Root/Uncategorized rows), deep breadcrumbs and history; Recent order, bookmark synchronization and Trash actions; Community filters/topic pagination/deep links; and read-only Public Profile search/sorting, social links, invalid folders and request errors. Use disposable data for destructive scenarios. This checklist is not a record of tests executed during a documentation update.
