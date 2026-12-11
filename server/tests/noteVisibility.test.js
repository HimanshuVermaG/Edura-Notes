import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { OAuth2Client } from 'google-auth-library';
import Annotation from '../models/Annotation.js';
import Comment from '../models/Comment.js';
import CommunitySpace from '../models/CommunitySpace.js';
import Folder from '../models/Folder.js';
import Note from '../models/Note.js';
import NoteView from '../models/NoteView.js';
import User from '../models/User.js';
import { getUploadPath } from '../middleware/uploadMiddleware.js';

const TEST_SECRET = 'note-visibility-test-secret';
const FILE_NAME = `visibility-fixture-${process.pid}.pdf`;

let app;
let mongoProcess;
let mongoDirectory;
let owner;
let viewer;
let admin;
let ownerToken;
let viewerToken;
let adminToken;
let space;

async function findAvailablePort() {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  return port;
}

function auth(token) {
  return { Authorization: `Bearer ${token}` };
}

function makeNote(overrides = {}) {
  return Note.create({
    title: 'Visibility fixture',
    userId: owner._id,
    ...overrides,
  });
}

async function makeSpace() {
  return CommunitySpace.create({
    name: 'Visibility Test Space',
    code: 'VIS',
    topics: ['General'],
    adminId: admin._id,
  });
}

function makeFolder(name, userId = owner._id, parentId = null) {
  return Folder.create({ name, userId, parentId });
}

before(async () => {
  mongoDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-visibility-mongo-'));
  const port = await findAvailablePort();
  const mongoUri = `mongodb://127.0.0.1:${port}/notes-visibility-test?directConnection=true`;

  // Set these before importing the app. VERCEL prevents index.js from opening
  // its normal listener; MONGODB_URI always points at this disposable database.
  process.env.VERCEL = '1';
  process.env.JWT_SECRET = TEST_SECRET;
  process.env.MONGODB_URI = mongoUri;
  process.env.GOOGLE_CLIENT_ID = 'test-google-client';
  // Set (even empty) so dotenv can't load a real key from server/.env; Drive tests set their own.
  process.env.GOOGLE_API_KEY = '';

  mongoProcess = spawn('mongod', [
    '--dbpath', mongoDirectory,
    '--port', String(port),
    '--bind_ip', '127.0.0.1',
    '--quiet',
  ], { stdio: 'ignore' });

  const exited = new Promise((_, reject) => {
    mongoProcess.once('error', reject);
    mongoProcess.once('exit', (code, signal) => {
      reject(new Error(`Disposable mongod exited before tests started (${code ?? signal})`));
    });
  });
  await Promise.race([
    mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 15000 }),
    exited,
  ]);

  ({ default: app } = await import('../index.js'));
  owner = await User.create({ name: 'Owner', email: 'owner@example.test' });
  viewer = await User.create({ name: 'Viewer', email: 'viewer@example.test' });
  admin = await User.create({ name: 'Admin', email: 'admin@example.test', role: 'admin' });
  ownerToken = jwt.sign({ userId: owner._id }, TEST_SECRET);
  viewerToken = jwt.sign({ userId: viewer._id }, TEST_SECRET);
  adminToken = jwt.sign({ userId: admin._id }, TEST_SECRET);
  await fs.writeFile(getUploadPath(FILE_NAME), '%PDF-1.4\nvisibility fixture\n');
});

beforeEach(async () => {
  await Promise.all([
    Annotation.deleteMany({}),
    Comment.deleteMany({}),
    Note.deleteMany({}),
    Folder.deleteMany({}),
    CommunitySpace.deleteMany({}),
    NoteView.deleteMany({}),
  ]);
  space = await makeSpace();
});

after(async () => {
  await fs.rm(getUploadPath(FILE_NAME), { force: true });
  await mongoose.disconnect();
  if (mongoProcess && mongoProcess.exitCode === null) {
    mongoProcess.kill('SIGTERM');
    await once(mongoProcess, 'exit');
  }
  if (mongoDirectory) await fs.rm(mongoDirectory, { recursive: true, force: true });
});

test('public note and file routes honor independent grants and the trash override', async () => {
  const publicNote = await makeNote({ isPublic: true, fileName: FILE_NAME, mimeType: 'application/pdf' });
  const listedNote = await makeNote({ listedOnExplore: true });
  const approvedNote = await makeNote({ communitySpaceId: space._id, status: 'approved' });
  const pendingPrivate = await makeNote({ communitySpaceId: space._id, status: 'pending' });
  const rejectedPrivate = await makeNote({ communitySpaceId: space._id, status: 'rejected' });
  const pendingExplicitPublic = await makeNote({ communitySpaceId: space._id, status: 'pending', isPublic: true });
  const rejectedAdminListed = await makeNote({ communitySpaceId: space._id, status: 'rejected', listedOnExplore: true });
  const trashedPublic = await makeNote({ isPublic: true, listedOnExplore: true, fileName: FILE_NAME, deletedAt: new Date() });
  const legacyMissingDeletedAtId = new mongoose.Types.ObjectId();
  await Note.collection.insertOne({
    _id: legacyMissingDeletedAtId,
    title: 'Legacy note without deletedAt',
    userId: owner._id,
    isPublic: true,
    listedOnExplore: false,
    communitySpaceId: null,
    status: 'approved',
  });

  for (const note of [publicNote, listedNote, approvedNote, pendingExplicitPublic, rejectedAdminListed]) {
    assert.equal((await request(app).get(`/api/public/notes/${note._id}`)).status, 200);
  }
  assert.equal((await request(app).get(`/api/public/notes/${legacyMissingDeletedAtId}`)).status, 200);
  for (const note of [pendingPrivate, rejectedPrivate, trashedPublic]) {
    assert.equal((await request(app).get(`/api/public/notes/${note._id}`)).status, 404);
  }

  const fileResponse = await request(app).get(`/api/public/notes/${publicNote._id}/file`);
  assert.equal(fileResponse.status, 200);
  assert.match(fileResponse.text || fileResponse.body.toString('utf8'), /visibility fixture/);
  assert.equal((await request(app).get(`/api/public/notes/${trashedPublic._id}/file`)).status, 404);
});

test('owner reads allow active private notes but hide trashed notes outside Trash routes', async () => {
  const privateNote = await makeNote({ isPublic: false, fileName: FILE_NAME, mimeType: 'application/pdf' });
  const trashedNote = await makeNote({ isPublic: false, fileName: FILE_NAME, deletedAt: new Date() });

  assert.equal((await request(app).get(`/api/notes/${privateNote._id}`).set(auth(ownerToken))).status, 200);
  assert.equal((await request(app).get(`/api/notes/${privateNote._id}/file`).set(auth(ownerToken))).status, 200);
  assert.equal((await request(app).get(`/api/notes/${trashedNote._id}`).set(auth(ownerToken))).status, 404);
  assert.equal((await request(app).get(`/api/notes/${trashedNote._id}/file`).set(auth(ownerToken))).status, 404);

  const trashList = await request(app).get('/api/notes/trash/list').set(auth(ownerToken));
  assert.equal(trashList.status, 200);
  assert.ok(trashList.body.some((note) => String(note._id) === String(trashedNote._id)));
});

test('profile note lists and sitemap omit trashed notes', async () => {
  const listed = await makeNote({ title: 'Visibility Listed Search', listedOnExplore: true });
  const rejectedListed = await makeNote({ title: 'Visibility Listed Rejected', communitySpaceId: space._id, status: 'rejected', listedOnExplore: true });
  const directPublic = await makeNote({ isPublic: true });
  const trashedListed = await makeNote({ listedOnExplore: true, deletedAt: new Date() });
  const trashedPublic = await makeNote({ isPublic: true, deletedAt: new Date() });

  const profile = await request(app).get(`/api/public/profile/${owner._id}`);
  assert.equal(profile.status, 200);
  const profileIds = profile.body.notes.map((note) => String(note._id));
  assert.ok(profileIds.includes(String(listed._id)));
  assert.ok(profileIds.includes(String(rejectedListed._id)), 'an admin listing stays a grant even after a rejected contribution');
  assert.ok(profileIds.includes(String(directPublic._id)));
  assert.ok(!profileIds.includes(String(trashedListed._id)));
  assert.ok(!profileIds.includes(String(trashedPublic._id)));

  const sitemap = await request(app).get('/api/public/sitemap.xml');
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.text, new RegExp(String(listed._id)));
  assert.ok(!sitemap.text.includes(String(trashedListed._id)));
  assert.ok(!sitemap.text.includes(String(trashedPublic._id)));
});

test('bookmarks and Community feeds/actions filter by active visibility', async () => {
  const ownedPrivate = await makeNote({ isPublic: false });
  const approvedCommunity = await makeNote({ communitySpaceId: space._id, communityTopic: 'General', status: 'approved' });
  const pendingPublic = await makeNote({ communitySpaceId: space._id, status: 'pending', isPublic: true });
  const adminListed = await makeNote({ communitySpaceId: space._id, status: 'rejected', listedOnExplore: true });
  const directPublic = await makeNote({ isPublic: true });
  const trashedApproved = await makeNote({ communitySpaceId: space._id, status: 'approved', deletedAt: new Date() });

  const ownerBookmarks = await request(app)
    .get(`/api/notes/bookmarks?ids=${ownedPrivate._id}`)
    .set(auth(ownerToken));
  assert.deepEqual(ownerBookmarks.body.map((note) => String(note._id)), [String(ownedPrivate._id)]);

  const bookmarks = await request(app)
    .get(`/api/notes/bookmarks?ids=${ownedPrivate._id},${approvedCommunity._id},${pendingPublic._id},${adminListed._id},${directPublic._id},${trashedApproved._id}`)
    .set(auth(viewerToken));
  assert.equal(bookmarks.status, 200);
  assert.deepEqual(
    bookmarks.body.map((note) => String(note._id)).sort(),
    [String(approvedCommunity._id), String(pendingPublic._id), String(adminListed._id), String(directPublic._id)].sort(),
  );

  const spaces = await request(app).get('/api/community-spaces');
  assert.equal(spaces.status, 200);
  assert.equal(spaces.body[0].members, undefined);
  assert.equal(spaces.body[0].topics[0].count, 1);
  assert.equal(spaces.body[0].topics[0].notes, undefined);

  const page = await request(app)
    .get(`/api/community-spaces/${space._id}/notes?topic=General&page=1&limit=20`)
    .set(auth(viewerToken));
  assert.equal(page.status, 200);
  assert.deepEqual(page.body.notes.map((note) => String(note._id)), [String(approvedCommunity._id)]);
  assert.equal(page.body.notes[0].votes, undefined);
  assert.equal(page.body.notes[0].score, undefined);
  assert.equal(page.body.notes[0].userVote, undefined);

  // Voting was removed: the endpoint no longer exists.
  const vote = await request(app).post('/api/community-spaces/vote').set(auth(viewerToken)).send({ noteId: approvedCommunity._id, value: 1 });
  assert.equal(vote.status, 404);
  const adminNotes = await request(app)
    .get(`/api/admin/community-spaces/${space._id}/notes`)
    .set(auth(adminToken));
  assert.equal(adminNotes.status, 200);
  assert.deepEqual(adminNotes.body.map((note) => String(note._id)), [String(approvedCommunity._id)]);
  const contributors = await request(app).get('/api/community-spaces/top-contributors');
  assert.equal(contributors.status, 200);
  assert.equal(contributors.body.find((entry) => String(entry._id) === String(owner._id)).contributions, 1);
});

test('Community summary returns viewer membership without exposing member IDs', async () => {
  const anonymousSummary = await request(app).get('/api/community-spaces');
  assert.equal(anonymousSummary.body[0].isJoined, false);
  assert.equal(anonymousSummary.body[0].members, undefined);

  const joined = await request(app)
    .post(`/api/community-spaces/${space._id}/toggle-join`)
    .set(auth(viewerToken));
  assert.equal(joined.status, 200);
  assert.equal(joined.body.isJoined, true);
  assert.equal(joined.body.membersCount, 1);

  const viewerSummary = await request(app).get('/api/community-spaces').set(auth(viewerToken));
  assert.equal(viewerSummary.body[0].isJoined, true);
  assert.equal(viewerSummary.body[0].membersCount, 1);
  assert.equal(viewerSummary.body[0].members, undefined);

  const left = await request(app)
    .post(`/api/community-spaces/${space._id}/toggle-join`)
    .set(auth(viewerToken));
  assert.equal(left.body.isJoined, false);
  assert.equal(left.body.membersCount, 0);
});

test('Community topic pages use stable ordering, limit note payloads, and keep direct note links working', async () => {
  const created = [];
  for (let index = 0; index < 23; index += 1) {
    created.push(await makeNote({
      title: `Community page ${index}`,
      communitySpaceId: space._id,
      communityTopic: 'General',
      status: 'approved',
    }));
  }
  const tiedCreatedAt = new Date('2026-01-01T00:00:00.000Z');
  await Note.updateMany({ _id: { $in: created.map((note) => note._id) } }, { $set: { createdAt: tiedCreatedAt } });

  const first = await request(app)
    .get(`/api/community-spaces/${space._id}/notes?topic=General&page=1&limit=20`)
    .set(auth(viewerToken));
  const second = await request(app)
    .get(`/api/community-spaces/${space._id}/notes?topic=General&page=2&limit=20`)
    .set(auth(viewerToken));
  assert.equal(first.status, 200);
  assert.equal(first.body.total, 23);
  assert.equal(first.body.totalPages, 2);
  assert.equal(first.body.notes.length, 20);
  assert.equal(second.body.notes.length, 3);
  assert.deepEqual(
    [...first.body.notes, ...second.body.notes].map((note) => String(note._id)),
    [...created].reverse().map((note) => String(note._id)),
  );
  assert.equal(first.body.notes[0].votes, undefined);
  assert.equal(first.body.notes[0].score, undefined);
  const outOfRange = await request(app).get(`/api/community-spaces/${space._id}/notes?topic=General&page=999999&limit=20`);
  assert.equal(outOfRange.status, 200);
  assert.deepEqual(outOfRange.body.notes, []);
  assert.equal(outOfRange.body.total, 23);

  const direct = await request(app)
    .get(`/api/community-spaces/notes/${created[0]._id}`)
    .set(auth(viewerToken));
  assert.equal(direct.status, 200);
  assert.equal(String(direct.body._id), String(created[0]._id));
  assert.equal(direct.body.userVote, undefined);

  const pending = await makeNote({ communitySpaceId: space._id, communityTopic: 'General', status: 'pending' });
  assert.equal((await request(app).get(`/api/community-spaces/notes/${pending._id}`)).status, 404);
});

test('notes list includes the Community space name so My Files can show review status', async () => {
  await makeNote({ title: 'Contributed note', communitySpaceId: space._id, communityTopic: 'General', status: 'pending' });
  await makeNote({ title: 'Personal note' });
  const res = await request(app).get('/api/notes?limit=10').set(auth(ownerToken));
  assert.equal(res.status, 200);
  const byTitle = Object.fromEntries(res.body.notes.map((note) => [note.title, note]));
  assert.equal(byTitle['Contributed note'].communitySpaceId.name, space.name);
  assert.equal(byTitle['Contributed note'].status, 'pending');
  assert.equal(byTitle['Personal note'].communitySpaceId ?? null, null);
});

test('notes list folderIds=root,uncategorized returns the top-level notes only', async () => {
  const folders = await request(app).get('/api/folders').set(auth(ownerToken));
  const systemRoot = folders.body.find((folder) => folder.systemType === 'root');
  const inFolder = await makeFolder('Projects', owner._id, systemRoot._id);
  await makeNote({ title: 'In Root', folderId: systemRoot._id });
  await makeNote({ title: 'No folder' });
  await makeNote({ title: 'In Projects', folderId: inFolder._id });
  const res = await request(app).get('/api/notes?limit=10&sort=name&folderIds=root,uncategorized').set(auth(ownerToken));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.notes.map((note) => note.title), ['In Root', 'No folder']);
  assert.equal(res.body.total, 2);
});

test('notes list sorts by name (case-insensitive) and by size, ignoring unknown sort values', async () => {
  await makeNote({ title: 'banana', size: 300 });
  await makeNote({ title: 'Apple', size: 100 });
  await makeNote({ title: 'cherry', size: 200 });
  const titles = async (sort) => {
    const res = await request(app).get(`/api/notes?limit=10&sort=${sort}`).set(auth(ownerToken));
    assert.equal(res.status, 200);
    return res.body.notes.map((note) => note.title);
  };
  assert.deepEqual(await titles('name'), ['Apple', 'banana', 'cherry']);
  assert.deepEqual(await titles('size'), ['banana', 'cherry', 'Apple']);
  assert.equal((await titles('__proto__')).length, 3);
});

test('note views count once per viewer per day, never for owners, crawlers or private notes', async () => {
  const publicNote = await makeNote({ title: 'Viewed note', isPublic: true });
  const privateNote = await makeNote({ title: 'Private note' });
  const before = await Note.findById(publicNote._id).lean();
  const view = (noteId, headers = {}) => request(app).post(`/api/public/notes/${noteId}/view`).set(headers);
  const browser = { 'User-Agent': 'Mozilla/5.0 test browser' };

  assert.equal((await view(publicNote._id, browser)).status, 204);
  assert.equal((await view(publicNote._id, browser)).status, 204); // same guest, same day
  assert.equal((await view(publicNote._id, { ...browser, 'X-Forwarded-For': '203.0.113.9' })).status, 204); // another guest
  await view(publicNote._id, { ...browser, ...auth(viewerToken) });
  await view(publicNote._id, { ...browser, ...auth(viewerToken) });
  await view(publicNote._id, { ...browser, ...auth(ownerToken) });
  await view(publicNote._id, { 'User-Agent': 'Googlebot/2.1' });
  assert.equal((await view(privateNote._id, browser)).status, 404);
  assert.equal((await view(privateNote._id, { ...browser, ...auth(ownerToken) })).status, 404);

  const after = await Note.findById(publicNote._id).lean();
  assert.equal(after.viewCount, 3);
  assert.equal(after.updatedAt.getTime(), before.updatedAt.getTime(), 'a view must not change the modified date');
});

test('profile stats report contributions and total views, with no daily counts', async () => {
  const community = { communitySpaceId: space._id, communityTopic: 'General' };
  await makeNote({ ...community, title: 'Approved A', status: 'approved', viewCount: 7 });
  await makeNote({ ...community, title: 'Approved B', status: 'approved', viewCount: 2 });
  await makeNote({ ...community, title: 'Pending', status: 'pending', viewCount: 50 });
  await makeNote({ title: 'Public', isPublic: true, viewCount: 4 });
  await makeNote({ title: 'Private', viewCount: 99 });
  await makeNote({ title: 'Trashed public', isPublic: true, viewCount: 30, deletedAt: new Date() });

  const res = await request(app).get(`/api/public/profile/${owner._id}/stats`);
  assert.equal(res.status, 200);
  assert.equal(res.body.publicNotes, 3);
  assert.equal(res.body.communityNotes, 2);
  assert.deepEqual(res.body.spaces.map((item) => [item.name, item.count]), [[space.name, 2]]);
  assert.equal(res.body.totalViews, 13);
  assert.equal('last30' in res.body, false);
  assert.deepEqual(res.body.topNotes.map((note) => note.title), ['Approved A', 'Public', 'Approved B']);

  assert.equal((await request(app).get(`/api/public/profile/${new mongoose.Types.ObjectId()}/stats`)).status, 404);
});

test('community search finds approved notes by title or description and nothing else', async () => {
  const otherSpace = await CommunitySpace.create({ name: 'Other space', code: 'OTH', topics: ['General'], adminId: admin._id });
  const community = { communitySpaceId: space._id, communityTopic: 'General', status: 'approved' };
  await makeNote({ ...community, title: 'Deadlock (notes)' });
  await makeNote({ ...community, title: 'Scheduling', description: 'Covers deadlock avoidance' });
  await makeNote({ ...community, title: 'Deadlock pending', status: 'pending' });
  await makeNote({ ...community, title: 'Deadlock rejected', status: 'rejected' });
  await makeNote({ ...community, title: 'Deadlock trashed', deletedAt: new Date() });
  await makeNote({ title: 'Deadlock personal' });
  await makeNote({ ...community, communitySpaceId: otherSpace._id, title: 'Deadlock elsewhere' });

  const search = (query) => request(app).get(`/api/community-spaces/search?${query}`);

  const all = await search('q=deadlock');
  assert.equal(all.status, 200);
  assert.deepEqual(all.body.notes.map((note) => note.title).sort(), ['Deadlock (notes)', 'Deadlock elsewhere', 'Scheduling']);
  assert.equal(all.body.notes.find((note) => note.title === 'Scheduling').communitySpaceId.name, space.name);

  const inSpace = await search(`q=DEADLOCK&spaceId=${space._id}`);
  assert.deepEqual(inSpace.body.notes.map((note) => note.title).sort(), ['Deadlock (notes)', 'Scheduling']);

  const regexChars = await search(`q=${encodeURIComponent('(notes)')}`);
  assert.deepEqual(regexChars.body.notes.map((note) => note.title), ['Deadlock (notes)']);
  assert.equal((await search('q=.*')).body.total, 0);

  assert.equal((await search('q=d')).status, 400);
  assert.equal((await search(`q=${'x'.repeat(101)}`)).status, 400);
  assert.equal((await search('q=deadlock&spaceId=not-an-id')).status, 404);
  assert.equal((await search(`q=deadlock&spaceId=${new mongoose.Types.ObjectId()}`)).status, 404);
});

test('recent note sorting uses upload time, paginates consistently, and excludes Trash', async () => {
  const olderUpload = await makeNote({ title: 'Older upload' });
  const newerUpload = await makeNote({ title: 'Newer upload' });
  const tiedUpload = await makeNote({ title: 'Upload with the same timestamp' });
  const newestTrashed = await makeNote({ title: 'Newest but trashed', deletedAt: new Date() });
  await Note.collection.updateOne(
    { _id: olderUpload._id },
    { $set: { createdAt: new Date('2025-01-01T00:00:00.000Z'), updatedAt: new Date('2025-03-01T00:00:00.000Z') } },
  );
  await Note.collection.updateOne(
    { _id: newerUpload._id },
    { $set: { createdAt: new Date('2025-02-01T00:00:00.000Z'), updatedAt: new Date('2025-02-01T00:00:00.000Z') } },
  );
  await Note.collection.updateOne(
    { _id: tiedUpload._id },
    { $set: { createdAt: new Date('2025-02-01T00:00:00.000Z'), updatedAt: new Date('2025-01-01T00:00:00.000Z') } },
  );
  await Note.collection.updateOne(
    { _id: newestTrashed._id },
    { $set: { createdAt: new Date('2025-04-01T00:00:00.000Z') } },
  );

  const uploadedFirstPage = await request(app)
    .get('/api/notes?sort=uploaded&page=1&limit=1')
    .set(auth(ownerToken));
  assert.equal(uploadedFirstPage.status, 200);
  assert.equal(uploadedFirstPage.body.total, 3);
  assert.equal(String(uploadedFirstPage.body.notes[0]._id), String(tiedUpload._id));

  const uploadedSecondPage = await request(app)
    .get('/api/notes?sort=uploaded&page=2&limit=1')
    .set(auth(ownerToken));
  assert.equal(String(uploadedSecondPage.body.notes[0]._id), String(newerUpload._id));

  const uploadedThirdPage = await request(app)
    .get('/api/notes?sort=uploaded&page=3&limit=1')
    .set(auth(ownerToken));
  assert.equal(String(uploadedThirdPage.body.notes[0]._id), String(olderUpload._id));

  const defaultSort = await request(app).get('/api/notes?limit=2').set(auth(ownerToken));
  assert.equal(String(defaultSort.body.notes[0]._id), String(olderUpload._id));
});

test('storage usage includes notes in Trash until permanent deletion and accepts a zero-byte limit', async () => {
  await makeNote({ title: 'Active storage item', size: 1200 });
  const trashed = await makeNote({ title: 'Trashed storage item', size: 800, deletedAt: new Date(), communitySpaceId: space._id, communityTopic: 'General' });
  await makeNote({
    title: 'Legacy stored item missing size',
    fileName: 'notes-app/legacy-item',
    fileUrl: 'https://res.cloudinary.com/example/legacy-item',
    size: null,
  });
  await makeNote({ title: 'Drive link is external storage', driveLink: 'https://drive.google.com/file/d/example/view', size: 900 });
  const originalLimit = owner.storageLimitBytes;

  const initial = await request(app).get('/api/notes/storage').set(auth(ownerToken));
  assert.equal(initial.status, 200);
  assert.equal(initial.body.usedBytes, 2000);
  assert.equal(initial.body.unmeasuredCount, 1);

  await User.updateOne({ _id: owner._id }, { $set: { storageLimitBytes: 0 } });
  const zeroLimit = await request(app).get('/api/notes/storage').set(auth(ownerToken));
  assert.equal(zeroLimit.status, 200);
  assert.equal(zeroLimit.body.limitBytes, 0);
  assert.equal(zeroLimit.body.usedBytes, 2000);
  assert.equal(zeroLimit.body.unmeasuredCount, 1);

  const purged = await request(app)
    .delete(`/api/notes/trash/purge/${trashed._id}`)
    .set(auth(ownerToken));
  assert.equal(purged.status, 200);
  const afterPurge = await request(app).get('/api/notes/storage').set(auth(ownerToken));
  assert.equal(afterPurge.body.usedBytes, 1200);
  assert.equal(afterPurge.body.unmeasuredCount, 1);
  await User.updateOne({ _id: owner._id }, { $set: { storageLimitBytes: originalLimit } });
});

test('admin storage summaries exclude byte values on external Drive links', async () => {
  await makeNote({ title: 'App-stored bytes', size: 200 });
  await makeNote({
    title: 'External Drive bytes',
    driveLink: 'https://drive.google.com/file/d/example/view',
    size: 900,
  });

  const users = await request(app)
    .get('/api/admin/users?search=owner%40example.test')
    .set(auth(adminToken));
  assert.equal(users.status, 200);
  assert.equal(users.body.users[0].noteCount, 2);
  assert.equal(users.body.users[0].usedBytes, 200);

  const stats = await request(app).get('/api/admin/stats').set(auth(adminToken));
  assert.equal(stats.status, 200);
  assert.equal(stats.body.totalNotes, 2);
  assert.equal(stats.body.totalUsedBytes, 200);
});

test('Trash listing expires notes after 30 days and supports restore, purge, and empty', async () => {
  const expired = await makeNote({
    title: 'Expired trash item',
    deletedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000),
    communitySpaceId: space._id,
    communityTopic: 'General',
  });
  const retained = await makeNote({ title: 'Retained trash item', deletedAt: new Date() });

  const listed = await request(app).get('/api/notes/trash/list').set(auth(ownerToken));
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.map((note) => String(note._id)), [String(retained._id)]);
  assert.equal(await Note.findById(expired._id), null);

  const restored = await request(app).put(`/api/notes/trash/restore/${retained._id}`).set(auth(ownerToken));
  assert.equal(restored.status, 200);
  const restoredNote = await Note.findById(retained._id).lean();
  assert.equal(restoredNote.deletedAt, null);
  assert.ok(restoredNote.folderId);

  const purged = await makeNote({ title: 'Purge this item', deletedAt: new Date() });
  const purgeResponse = await request(app).delete(`/api/notes/trash/purge/${purged._id}`).set(auth(ownerToken));
  assert.equal(purgeResponse.status, 200);
  assert.equal(await Note.findById(purged._id), null);

  const emptyA = await makeNote({ title: 'Empty item A', deletedAt: new Date() });
  const emptyB = await makeNote({ title: 'Empty item B', deletedAt: new Date() });
  const emptyResponse = await request(app).post('/api/notes/trash/empty').set(auth(ownerToken));
  assert.equal(emptyResponse.status, 200);
  assert.equal(await Note.findById(emptyA._id), null);
  assert.equal(await Note.findById(emptyB._id), null);
});

test('contribution, review, removal, restore, and space deletion preserve explicit grants', async () => {
  const privateNote = await makeNote({ isPublic: false, listedOnExplore: false });
  const contributed = await request(app)
    .put(`/api/notes/${privateNote._id}/contribute`)
    .set(auth(ownerToken))
    .send({ communitySpaceId: space._id, communityTopic: 'General' });
  assert.equal(contributed.status, 200);
  assert.equal(contributed.body.isPublic, false);
  assert.equal((await request(app).get(`/api/public/notes/${privateNote._id}`)).status, 404);

  const approved = await request(app)
    .put(`/api/admin/community-requests/${privateNote._id}`)
    .set(auth(adminToken))
    .send({ status: 'approved' });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.isPublic, false);
  assert.equal((await request(app).get(`/api/public/notes/${privateNote._id}`)).status, 200);

  const uncontributed = await request(app)
    .put(`/api/notes/${privateNote._id}/uncontribute`)
    .set(auth(ownerToken));
  assert.equal(uncontributed.status, 200);
  assert.equal(uncontributed.body.isPublic, false);
  assert.equal((await request(app).get(`/api/public/notes/${privateNote._id}`)).status, 404);

  const publicNote = await makeNote({ isPublic: true, listedOnExplore: false });
  const pending = await request(app)
    .put(`/api/notes/${publicNote._id}/contribute`)
    .set(auth(ownerToken))
    .send({ communitySpaceId: space._id, communityTopic: 'General' });
  assert.equal(pending.status, 200);
  assert.equal(pending.body.isPublic, true);
  assert.equal(pending.body.listedOnExplore, false);
  const rejected = await request(app)
    .put(`/api/admin/community-requests/${publicNote._id}`)
    .set(auth(adminToken))
    .send({ status: 'rejected' });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.isPublic, true);
  assert.equal(rejected.body.listedOnExplore, false);
  assert.equal((await request(app).get(`/api/public/notes/${publicNote._id}`)).status, 200);
  const publicUncontributed = await request(app)
    .put(`/api/notes/${publicNote._id}/uncontribute`)
    .set(auth(ownerToken));
  assert.equal(publicUncontributed.status, 200);
  assert.equal(publicUncontributed.body.isPublic, true);
  assert.equal((await request(app).get(`/api/public/notes/${publicNote._id}`)).status, 200);

  const listedContribution = await makeNote({ isPublic: false, listedOnExplore: true });
  const listedPending = await request(app)
    .put(`/api/notes/${listedContribution._id}/contribute`)
    .set(auth(ownerToken))
    .send({ communitySpaceId: space._id, communityTopic: 'General' });
  assert.equal(listedPending.status, 200);
  assert.equal(listedPending.body.isPublic, false);
  assert.equal(listedPending.body.listedOnExplore, true);
  const listedRejected = await request(app)
    .put(`/api/admin/community-requests/${listedContribution._id}`)
    .set(auth(adminToken))
    .send({ status: 'rejected' });
  assert.equal(listedRejected.status, 200);
  assert.equal(listedRejected.body.isPublic, false);
  assert.equal(listedRejected.body.listedOnExplore, true);
  assert.equal((await request(app).get(`/api/public/notes/${listedContribution._id}`)).status, 200);

  const trashedPublic = await makeNote({ isPublic: true, deletedAt: new Date() });
  assert.equal((await request(app).get(`/api/public/notes/${trashedPublic._id}`)).status, 404);
  const restore = await request(app)
    .put(`/api/notes/trash/restore/${trashedPublic._id}`)
    .set(auth(ownerToken));
  assert.equal(restore.status, 200);
  assert.equal((await request(app).get(`/api/public/notes/${trashedPublic._id}`)).status, 200);

  const retainedGrant = await makeNote({ communitySpaceId: space._id, status: 'approved', isPublic: true, listedOnExplore: true });
  const deleteSpace = await request(app)
    .delete(`/api/admin/community-spaces/${space._id}`)
    .set(auth(adminToken));
  assert.equal(deleteSpace.status, 200);
  const afterDelete = await Note.findById(retainedGrant._id).lean();
  assert.equal(afterDelete.isPublic, true);
  assert.equal(afterDelete.listedOnExplore, true);
  assert.equal(afterDelete.communitySpaceId, null);
  assert.equal((await request(app).get(`/api/public/notes/${retainedGrant._id}`)).status, 200);
});

test('folder API creates arbitrary-depth trees and enforces sibling name uniqueness', async () => {
  const root = await request(app).post('/api/folders').set(auth(ownerToken)).send({ name: 'Projects' });
  assert.equal(root.status, 201);
  const child = await request(app).post('/api/folders').set(auth(ownerToken)).send({ name: '2026', parentId: root.body._id });
  assert.equal(child.status, 201);
  const grandchild = await request(app).post('/api/folders').set(auth(ownerToken)).send({ name: 'Research', parentId: child.body._id });
  assert.equal(grandchild.status, 201);
  const fourthLevel = await request(app).post('/api/folders').set(auth(ownerToken)).send({ name: 'Sources', parentId: grandchild.body._id });
  assert.equal(fourthLevel.status, 201);

  const duplicateSibling = await request(app).post('/api/folders').set(auth(ownerToken)).send({ name: 'projects' });
  assert.equal(duplicateSibling.status, 400);
  const sameNameDifferentParent = await request(app).post('/api/folders').set(auth(ownerToken)).send({ name: 'Projects', parentId: child.body._id });
  assert.equal(sameNameDifferentParent.status, 201);

  const foreignParent = await makeFolder('Private parent', viewer._id);
  const crossUserParent = await request(app).post('/api/folders').set(auth(ownerToken)).send({ name: 'Invalid child', parentId: foreignParent._id });
  assert.equal(crossUserParent.status, 400);

  const listed = await request(app).get('/api/folders').set(auth(ownerToken));
  assert.equal(listed.status, 200);
  const systemRoot = listed.body.find((folder) => folder.systemType === 'root');
  const systemUncategorized = listed.body.find((folder) => folder.systemType === 'uncategorized');
  assert.ok(systemRoot);
  assert.ok(systemUncategorized);
  assert.equal(String(root.body.parentId), String(systemRoot._id));
  assert.equal(systemRoot.parentId, null);
  assert.equal(systemUncategorized.parentId, null);
  assert.equal(listed.body.length, 7);
  assert.ok(listed.body.some((folder) => String(folder._id) === String(fourthLevel.body._id)));
  assert.equal((await request(app).delete(`/api/folders/${systemRoot._id}`).set(auth(ownerToken))).status, 400);
});

test('folder moves retain descendants and reject cross-user parents and cycles', async () => {
  const firstRoot = await makeFolder('First');
  const secondRoot = await makeFolder('Second');
  const child = await makeFolder('Child', owner._id, firstRoot._id);
  const grandchild = await makeFolder('Grandchild', owner._id, child._id);
  const foreignParent = await makeFolder('Foreign', viewer._id);

  const moved = await request(app).put(`/api/folders/${child._id}`).set(auth(ownerToken)).send({ parentId: secondRoot._id });
  assert.equal(moved.status, 200);
  assert.equal(String(moved.body.parentId), String(secondRoot._id));
  assert.equal(String((await Folder.findById(grandchild._id)).parentId), String(child._id));

  const renameConflict = await makeFolder('Rename target', owner._id, secondRoot._id);
  assert.equal(
    (await request(app).put(`/api/folders/${child._id}`).set(auth(ownerToken)).send({ name: 'rename TARGET' })).status,
    400,
  );
  assert.equal((await Folder.findById(child._id)).name, 'Child');

  const moveConflict = await makeFolder('child', owner._id, firstRoot._id);
  assert.equal(
    (await request(app).put(`/api/folders/${child._id}`).set(auth(ownerToken)).send({ parentId: firstRoot._id })).status,
    400,
  );
  assert.equal(String((await Folder.findById(moveConflict._id)).parentId), String(firstRoot._id));
  assert.ok(await Folder.findById(renameConflict._id));

  assert.equal((await request(app).put(`/api/folders/${child._id}`).set(auth(ownerToken)).send({ parentId: child._id })).status, 400);
  assert.equal((await request(app).put(`/api/folders/${secondRoot._id}`).set(auth(ownerToken)).send({ parentId: grandchild._id })).status, 400);
  assert.equal((await request(app).put(`/api/folders/${child._id}`).set(auth(ownerToken)).send({ parentId: foreignParent._id })).status, 400);

  const movedToRoot = await request(app).put(`/api/folders/${child._id}`).set(auth(ownerToken)).send({ parentId: null });
  assert.equal(movedToRoot.status, 200);
  const systemRoot = await Folder.findOne({ userId: owner._id, systemType: 'root' });
  const systemUncategorized = await Folder.findOne({ userId: owner._id, systemType: 'uncategorized' });
  assert.equal(String(movedToRoot.body.parentId), String(systemRoot._id));
  assert.equal((await request(app).put(`/api/folders/${child._id}`).set(auth(ownerToken)).send({ parentId: systemUncategorized._id })).status, 400);
  assert.equal(String((await Folder.findById(grandchild._id)).parentId), String(child._id));
});

test('deleting a folder promotes children and uncategorizes only its direct notes', async () => {
  const root = await makeFolder('Parent');
  const child = await makeFolder('Child', owner._id, root._id);
  const grandchild = await makeFolder('Grandchild', owner._id, child._id);
  const parentNote = await makeNote({ title: 'Direct parent note', folderId: root._id });
  const childNote = await makeNote({ title: 'Child note', folderId: child._id });

  const deleted = await request(app).delete(`/api/folders/${root._id}`).set(auth(ownerToken));
  assert.equal(deleted.status, 200);
  assert.equal((await Folder.findById(root._id)), null);
  const systemRoot = await Folder.findOne({ userId: owner._id, systemType: 'root' });
  const systemUncategorized = await Folder.findOne({ userId: owner._id, systemType: 'uncategorized' });
  assert.equal(String((await Folder.findById(child._id)).parentId), String(systemRoot._id));
  assert.equal(String((await Folder.findById(grandchild._id)).parentId), String(child._id));
  assert.equal(String((await Note.findById(parentNote._id)).folderId), String(systemUncategorized._id));
  assert.equal(String((await Note.findById(childNote._id)).folderId), String(child._id));
});

test('folder deletion blocks promotion that would duplicate a sibling name', async () => {
  const parent = await makeFolder('Parent');
  const folderToDelete = await makeFolder('To delete', owner._id, parent._id);
  const child = await makeFolder('Shared name', owner._id, folderToDelete._id);
  const conflictingSibling = await makeFolder('shared NAME', owner._id, parent._id);

  const response = await request(app).delete(`/api/folders/${folderToDelete._id}`).set(auth(ownerToken));
  assert.equal(response.status, 409);
  assert.ok(await Folder.findById(folderToDelete._id));
  assert.equal(String((await Folder.findById(child._id)).parentId), String(folderToDelete._id));
  assert.ok(await Folder.findById(conflictingSibling._id));
});

test('note upload, edit, and bulk move accept only folders owned by the caller', async () => {
  const ownFolder = await makeFolder('Owned folder');
  const foreignFolder = await makeFolder('Foreign folder', viewer._id);
  const driveLink = 'https://drive.google.com/file/d/1234567890123456789012345/view';
  const initialFolders = await request(app).get('/api/folders').set(auth(ownerToken));
  const uncategorizedFolder = initialFolders.body.find((folder) => folder.systemType === 'uncategorized');
  assert.ok(uncategorizedFolder);

  const created = await request(app).post('/api/notes').set(auth(ownerToken)).send({
    title: 'Drive linked note',
    driveLink,
    folderId: ownFolder._id,
  });
  assert.equal(created.status, 201);
  assert.equal(String(created.body.folderId), String(ownFolder._id));

  const unfiled = await request(app).post('/api/notes').set(auth(ownerToken)).send({ title: 'Unfiled note', driveLink });
  assert.equal(unfiled.status, 201);
  assert.equal(String(unfiled.body.folderId), String(uncategorizedFolder._id));

  const crossUserCreate = await request(app).post('/api/notes').set(auth(ownerToken)).send({
    title: 'Invalid folder note',
    driveLink,
    folderId: foreignFolder._id,
  });
  assert.equal(crossUserCreate.status, 400);

  const crossUserEdit = await request(app).put(`/api/notes/${created.body._id}`).set(auth(ownerToken)).send({ folderId: foreignFolder._id });
  assert.equal(crossUserEdit.status, 400);
  const validEdit = await request(app).put(`/api/notes/${created.body._id}`).set(auth(ownerToken)).send({ folderId: null });
  assert.equal(validEdit.status, 200);
  assert.equal(String(validEdit.body.folderId), String(uncategorizedFolder._id));

  const crossUserBulkMove = await request(app).put('/api/notes/bulk-move').set(auth(ownerToken)).send({
    noteIds: [created.body._id],
    folderId: foreignFolder._id,
  });
  assert.equal(crossUserBulkMove.status, 400);
  const validBulkMove = await request(app).put('/api/notes/bulk-move').set(auth(ownerToken)).send({
    noteIds: [created.body._id],
    folderId: ownFolder._id,
  });
  assert.equal(validBulkMove.status, 200);
  assert.equal(String((await Note.findById(created.body._id)).folderId), String(ownFolder._id));

  const bulkVisibility = await request(app).put('/api/notes/bulk-visibility').set(auth(ownerToken)).send({
    noteIds: [created.body._id],
    isPublic: true,
  });
  assert.equal(bulkVisibility.status, 200);
  assert.equal((await Note.findById(created.body._id)).isPublic, true);
});

test('upload rejections return JSON errors instead of an HTML stack trace', async () => {
  const tooLarge = await request(app)
    .post('/api/notes')
    .set(auth(ownerToken))
    .field('title', 'Too large')
    .attach('file', Buffer.alloc(10 * 1024 * 1024 + 1), 'big.pdf');
  assert.equal(tooLarge.status, 413);
  assert.match(tooLarge.headers['content-type'], /application\/json/);
  assert.match(tooLarge.body.message, /10 MB/);

  const wrongType = await request(app)
    .post('/api/notes')
    .set(auth(ownerToken))
    .field('title', 'Wrong type')
    .attach('file', Buffer.from('x'), { filename: 'run.exe', contentType: 'application/octet-stream' });
  assert.equal(wrongType.status, 400);
  assert.match(wrongType.headers['content-type'], /application\/json/);
  assert.match(wrongType.body.message, /Only PDF and image files/);
});

test('contributions must target an existing Community space', async () => {
  const note = await makeNote();
  for (const communitySpaceId of ['bogus', String(new mongoose.Types.ObjectId())]) {
    const contributed = await request(app)
      .put(`/api/notes/${note._id}/contribute`)
      .set(auth(ownerToken))
      .send({ communitySpaceId, communityTopic: 'General' });
    assert.equal(contributed.status, 400);
    assert.equal((await Note.findById(note._id).lean()).status, 'approved');
  }

  const created = await request(app)
    .post('/api/notes')
    .set(auth(ownerToken))
    .send({ title: 'Drive', driveLink: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view', communitySpaceId: String(new mongoose.Types.ObjectId()) });
  assert.equal(created.status, 400);

  const valid = await request(app)
    .put(`/api/notes/${note._id}/contribute`)
    .set(auth(ownerToken))
    .send({ communitySpaceId: String(space._id), communityTopic: 'General' });
  assert.equal(valid.status, 200);
  assert.equal(valid.body.status, 'pending');
});

test('first Google sign-in on a password account removes the unverified password', async (t) => {
  const email = 'squatted@example.test';
  let payload = { sub: 'google-squatted', email, email_verified: true, name: 'Real Owner' };
  t.mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({ getPayload: () => payload }));

  const signup = await request(app)
    .post('/api/auth/signup')
    .send({ name: 'Squatter', email, password: 'squatter-pass' });
  assert.equal(signup.status, 201);

  payload = { ...payload, email_verified: false };
  const unverified = await request(app).post('/api/auth/google').send({ credential: 'token' });
  assert.equal(unverified.status, 401);

  payload = { ...payload, email_verified: true };
  const google = await request(app).post('/api/auth/google').send({ credential: 'token' });
  assert.equal(google.status, 200);
  assert.equal(google.body.user.email, email);

  const oldPassword = await request(app)
    .post('/api/auth/signin')
    .send({ email, password: 'squatter-pass' });
  assert.equal(oldPassword.status, 401);
});

test('public profile omits folders that hold no public notes', async () => {
  await request(app).get('/api/folders').set(auth(ownerToken));
  const shared = await makeFolder('Shared parent');
  const publicChild = await makeFolder('Public child', owner._id, shared._id);
  const privateFolder = await makeFolder('Secret plans');
  await makeNote({ isPublic: true, folderId: publicChild._id });
  await makeNote({ isPublic: false, folderId: privateFolder._id });

  const profile = await request(app).get(`/api/public/profile/${owner._id}`);
  assert.equal(profile.status, 200);
  const names = profile.body.folders.map((folder) => folder.name);
  assert.ok(names.includes('Shared parent'));
  assert.ok(names.includes('Public child'));
  assert.ok(names.includes('Root'));
  assert.ok(names.includes('Uncategorized'));
  assert.ok(!names.includes('Secret plans'));
});

test('Drive file proxy maps Google Drive failures to 404, 403, and 502', async (t) => {
  const note = await makeNote({
    isPublic: true,
    driveLink: 'https://drive.google.com/file/d/1234567890123456789012345/view',
  });
  const cases = [
    [async () => new Response('missing', { status: 404 }), 404, 'This file was removed from Google Drive.'],
    [async () => new Response('denied', { status: 403 }), 403, "This Google Drive file isn't shared publicly."],
    [async () => new Response('<html>sign in</html>', { status: 200, headers: { 'content-type': 'text/html' } }), 403, "This Google Drive file isn't shared publicly."],
    [async () => { throw new TypeError('fetch failed'); }, 502, 'Google Drive could not be reached. Try again.'],
  ];
  for (const [impl, status, message] of cases) {
    const mocked = t.mock.method(globalThis, 'fetch', impl);
    const res = await request(app).get(`/api/public/notes/${note._id}/file`);
    mocked.mock.restore();
    assert.equal(res.status, status);
    assert.equal(res.body.message, message);
  }
});

const DRIVE_TEST_KEY = 'drive-test-key-never-in-replies';
const driveId = (name) => name.padEnd(28, '0');
const DRIVE_FOLDER = 'application/vnd.google-apps.folder';

// Fake Drive API v3 for googleapis.com: `items` by id for files/<id>, `children` by parent id
// for files?q=, paged `pageSize` at a time. Records every request URL.
function mockDriveApi(t, { items, children = {}, pageSize = 1000 }) {
  const calls = [];
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, 'www.googleapis.com');
    calls.push(url);
    if (url.pathname === '/drive/v3/files') {
      const parent = url.searchParams.get('q').match(/'([^']+)' in parents/)[1];
      const start = Number(url.searchParams.get('pageToken') || 0);
      const list = children[parent] || [];
      const next = start + pageSize < list.length ? { nextPageToken: String(start + pageSize) } : {};
      return reply(200, { files: list.slice(start, start + pageSize), ...next });
    }
    const item = items[url.pathname.split('/').pop()];
    return item ? reply(200, item) : reply(404, { error: { code: 404, errors: [{ reason: 'notFound' }] } });
  });
  return calls;
}

test('Drive folder links list nested files with paths, mark unsupported types and cap at 100', async (t) => {
  process.env.GOOGLE_API_KEY = DRIVE_TEST_KEY;
  t.after(() => { process.env.GOOGLE_API_KEY = ''; });
  const root = { id: driveId('root'), name: 'Test Folder', mimeType: DRIVE_FOLDER };
  const rag = { id: driveId('rag'), name: 'RAG', mimeType: DRIVE_FOLDER };
  const file = (id, name, mimeType, size) => ({ id: driveId(id), name, mimeType, ...(size ? { size: String(size) } : {}) });
  const calls = mockDriveApi(t, {
    items: { [root.id]: root },
    children: {
      [root.id]: [rag, file('a', 'Guide.pdf', 'application/pdf', 2048), file('doc', 'Plan', 'application/vnd.google-apps.document'),
        file('short', 'Link', 'application/vnd.google-apps.shortcut'), file('pic', 'Chart.png', 'image/png', 99), file('zip', 'All.zip', 'application/zip', 5)],
      [rag.id]: [file('b', 'RAG Beginner Guide.pdf', 'application/pdf', 10), file('slash', 'a/b.pdf', 'application/pdf', 1)],
    },
    pageSize: 2,
  });

  const link = `https://drive.google.com/drive/folders/${root.id}?usp=share_link`;
  const res = await request(app).get('/api/notes/drive-info').query({ link }).set(auth(ownerToken));
  assert.equal(res.status, 200);
  assert.equal(res.body.kind, 'folder');
  assert.equal(res.body.name, 'Test Folder');
  assert.equal(res.body.truncated, false);
  assert.deepEqual(res.body.files.map((item) => [item.path, item.supported]), [
    ['Test Folder/Guide.pdf', true],
    ['Test Folder/Plan', false],
    ['Test Folder/Link', false],
    ['Test Folder/Chart.png', true],
    ['Test Folder/All.zip', false],
    ['Test Folder/RAG/RAG Beginner Guide.pdf', true],
    ['Test Folder/RAG/a-b.pdf', true],
  ]);
  const byName = Object.fromEntries(res.body.files.map((item) => [item.name, item]));
  assert.equal(byName['Guide.pdf'].size, 2048);
  assert.equal(byName['Guide.pdf'].link, `https://drive.google.com/file/d/${driveId('a')}/view`);
  assert.match(byName.Plan.reason, /export them as PDF/);
  assert.match(byName.Link.reason, /Shortcuts/);
  assert.match(byName['All.zip'].reason, /PDFs are allowed/);
  assert.ok(calls.some((url) => url.searchParams.get('pageToken')), 'follows nextPageToken');
  assert.ok(calls.every((url) => url.searchParams.get('key') === DRIVE_TEST_KEY));
  assert.ok(!JSON.stringify(res.body).includes(DRIVE_TEST_KEY));

  t.mock.restoreAll();
  const big = { id: driveId('big'), name: 'Big', mimeType: DRIVE_FOLDER };
  mockDriveApi(t, {
    items: { [big.id]: big },
    children: { [big.id]: Array.from({ length: 105 }, (_, index) => file(`f${index}`, `${index}.pdf`, 'application/pdf', 1)) },
  });
  const capped = await request(app).get('/api/notes/drive-info').query({ link: `https://drive.google.com/drive/folders/${big.id}` }).set(auth(ownerToken));
  assert.equal(capped.body.files.length, 100);
  assert.equal(capped.body.truncated, true);
});

test('Drive link lookups explain missing setup, sharing and bad links', async (t) => {
  const link = `https://drive.google.com/drive/folders/${driveId('gone')}`;
  const notSetUp = await request(app).get('/api/notes/drive-info').query({ link }).set(auth(ownerToken));
  assert.equal(notSetUp.status, 503);
  assert.match(notSetUp.body.message, /isn't set up/);

  process.env.GOOGLE_API_KEY = DRIVE_TEST_KEY;
  t.after(() => { process.env.GOOGLE_API_KEY = ''; });
  mockDriveApi(t, { items: {} });
  const missing = await request(app).get('/api/notes/drive-info').query({ link }).set(auth(ownerToken));
  assert.equal(missing.status, 404);
  assert.match(missing.body.message, /Anyone with the link/);
  assert.ok(!JSON.stringify(missing.body).includes(DRIVE_TEST_KEY));

  for (const bad of ['https://docs.google.com/document/d/1234567890123456789012345/edit', 'https://example.com/drive/folders/1234567890123456789012345', '']) {
    const res = await request(app).get('/api/notes/drive-info').query({ link: bad }).set(auth(ownerToken));
    assert.equal(res.status, 400);
  }
  assert.equal((await request(app).get('/api/notes/drive-info').query({ link })).status, 401);
});

test('saving a Drive link rejects folders and, with an API key, stores the file details', async (t) => {
  const folderLink = `https://drive.google.com/drive/folders/${driveId('folder')}?usp=sharing`;
  const fileLink = (id) => `https://drive.google.com/file/d/${driveId(id)}/view?usp=sharing`;

  const noKeyFolder = await request(app).post('/api/notes').set(auth(ownerToken)).send({ title: 'Folder', driveLink: folderLink });
  assert.equal(noKeyFolder.status, 400);
  assert.match(noKeyFolder.body.message, /folder link/);
  const noKeyFile = await request(app).post('/api/notes').set(auth(ownerToken)).send({ title: 'Plain', driveLink: fileLink('plain') });
  assert.equal(noKeyFile.status, 201);
  assert.equal(noKeyFile.body.originalName, 'Drive File');

  process.env.GOOGLE_API_KEY = DRIVE_TEST_KEY;
  t.after(() => { process.env.GOOGLE_API_KEY = ''; });
  mockDriveApi(t, {
    items: {
      [driveId('pdf')]: { id: driveId('pdf'), name: 'Guide.pdf', mimeType: 'application/pdf', size: '2048' },
      [driveId('png')]: { id: driveId('png'), name: 'Chart.png', mimeType: 'image/png', size: '99' },
      [driveId('doc')]: { id: driveId('doc'), name: 'Plan', mimeType: 'application/vnd.google-apps.document' },
      [driveId('dir')]: { id: driveId('dir'), name: 'Sneaky folder', mimeType: DRIVE_FOLDER },
    },
  });
  const pdf = await request(app).post('/api/notes').set(auth(ownerToken)).send({ title: 'Guide', driveLink: fileLink('pdf') });
  assert.equal(pdf.status, 201);
  assert.deepEqual([pdf.body.originalName, pdf.body.mimeType, pdf.body.size], ['Guide.pdf', 'application/pdf', 2048]);
  const png = await request(app).post('/api/notes').set(auth(ownerToken)).send({ title: 'Chart', driveLink: fileLink('png') });
  assert.equal(png.body.mimeType, 'image/png');
  const storage = await request(app).get('/api/notes/storage').set(auth(ownerToken));
  assert.equal(storage.body.usedBytes, 0, 'Drive notes stay outside the storage quota');

  const doc = await request(app).post('/api/notes').set(auth(ownerToken)).send({ title: 'Plan', driveLink: fileLink('doc') });
  assert.equal(doc.status, 400);
  assert.match(doc.body.message, /export them as PDF/);
  const disguised = await request(app).post('/api/notes').set(auth(ownerToken)).send({ title: 'Dir', driveLink: `https://drive.google.com/open?id=${driveId('dir')}` });
  assert.equal(disguised.status, 400);
  assert.equal((await request(app).post('/api/notes').set(auth(ownerToken)).send({ title: 'Folder', driveLink: folderLink })).status, 400);

  const edited = await request(app).put(`/api/notes/${pdf.body._id}`).set(auth(ownerToken)).send({ driveLink: folderLink });
  assert.equal(edited.status, 400);
  const unchanged = await Note.findById(pdf.body._id).lean();
  assert.equal(unchanged.driveLink, fileLink('pdf'));
  const switched = await request(app).put(`/api/notes/${pdf.body._id}`).set(auth(ownerToken)).send({ driveLink: fileLink('png') });
  assert.equal(switched.status, 200);
  assert.deepEqual([switched.body.originalName, switched.body.mimeType], ['Chart.png', 'image/png']);
});

test('public note files may be cached by the CDN for 5 minutes; private and owner replies may not', async (t) => {
  const driveLink = 'https://drive.google.com/file/d/1234567890123456789012345/view';
  const publicNote = await makeNote({ isPublic: true, driveLink });
  const privateNote = await makeNote({ isPublic: false, driveLink });
  t.mock.method(globalThis, 'fetch', async () => new Response('%PDF-1.4 test', { status: 200, headers: { 'content-type': 'application/pdf' } }));

  const shared = await request(app).get(`/api/public/notes/${publicNote._id}/file`);
  assert.equal(shared.status, 200);
  assert.equal(shared.headers['cache-control'], 'public, max-age=0, s-maxage=300');

  const hidden = await request(app).get(`/api/public/notes/${privateNote._id}/file`);
  assert.equal(hidden.status, 404);
  assert.doesNotMatch(hidden.headers['cache-control'] || '', /s-maxage/);

  const own = await request(app).get(`/api/notes/${publicNote._id}/file`).set(auth(ownerToken));
  assert.equal(own.status, 200);
  assert.doesNotMatch(own.headers['cache-control'] || '', /s-maxage/);
});

test("replies about other people's notes never reveal where the file lives", async () => {
  const shared = { isPublic: true, listedOnExplore: true, communitySpaceId: space._id, communityTopic: 'General', status: 'approved' };
  const driveNote = await makeNote({ ...shared, title: 'Hidden Location Drive', driveLink: 'https://drive.google.com/file/d/1234567890123456789012345/view' });
  const uploadNote = await makeNote({ ...shared, title: 'Hidden Location Upload', fileName: 'notes/abc123', fileUrl: 'https://res.cloudinary.com/demo/raw/upload/notes/abc123' });
  const isDrive = { [driveNote._id]: true, [uploadNote._id]: false };
  const hidesLocation = (note, where) => {
    for (const field of ['driveLink', 'fileUrl', 'fileName']) assert.equal(note[field], undefined, `${where}: ${field}`);
    assert.equal(note.isDrive, isDrive[note._id], `${where}: isDrive`);
  };
  const ids = `${driveNote._id},${uploadNote._id}`;

  for (const note of [driveNote, uploadNote]) {
    hidesLocation((await request(app).get(`/api/public/notes/${note._id}`)).body, 'public note');
    hidesLocation((await request(app).get(`/api/community-spaces/notes/${note._id}`)).body, 'community note');
  }
  const lists = {
    profile: (await request(app).get(`/api/public/profile/${owner._id}`)).body.notes,
    community: (await request(app).get(`/api/community-spaces/${space._id}/notes?topic=General&page=1&limit=20`)).body.notes,
    search: (await request(app).get('/api/community-spaces/search?q=Hidden Location')).body.notes,
    bookmarks: (await request(app).get(`/api/notes/bookmarks?ids=${ids}`).set(auth(viewerToken))).body,
  };
  for (const [where, notes] of Object.entries(lists)) {
    assert.equal(notes.length, 2, where);
    notes.forEach((note) => hidesLocation(note, where));
  }

  const ownBookmarks = (await request(app).get(`/api/notes/bookmarks?ids=${ids}`).set(auth(ownerToken))).body;
  assert.equal(ownBookmarks.find((note) => String(note._id) === String(driveNote._id)).driveLink, driveNote.driveLink);
  const own = await request(app).get(`/api/notes/${driveNote._id}`).set(auth(ownerToken));
  assert.equal(own.body.driveLink, driveNote.driveLink, 'Edit Note still gets its own link');
});

test("file replies use the note's own type and can't run as a page", async (t) => {
  const driveLink = 'https://drive.google.com/file/d/1234567890123456789012345/view';
  const pdfNote = await makeNote({ isPublic: true, driveLink, mimeType: 'application/pdf' });
  const oddNote = await makeNote({ isPublic: true, driveLink, mimeType: 'text/html' });
  // Drive's text/html replies are already refused as sign-in pages; an SVG with a script is not.
  t.mock.method(globalThis, 'fetch', async () => new Response('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } }));
  const safe = (res, type, where) => {
    assert.equal(res.status, 200, where);
    assert.equal(res.headers['content-type'], type, where);
    assert.equal(res.headers['x-content-type-options'], 'nosniff', where);
    assert.match(res.headers['content-security-policy'] || '', /sandbox/, where);
  };

  safe(await request(app).get(`/api/public/notes/${pdfNote._id}/file`), 'application/pdf', 'public');
  safe(await request(app).get(`/api/notes/${pdfNote._id}/file`).set(auth(ownerToken)), 'application/pdf', 'owner');
  safe(await request(app).get(`/api/admin/notes/${pdfNote._id}/file`).set(auth(adminToken)), 'application/pdf', 'admin');
  safe(await request(app).get(`/api/public/notes/${oddNote._id}/file`), 'application/octet-stream', 'type not allowed');

  const local = await makeNote({ isPublic: true, fileName: FILE_NAME, mimeType: 'image/svg+xml' });
  safe(await request(app).get(`/api/public/notes/${local._id}/file`), 'application/octet-stream', 'local svg');

  const json = await request(app).get(`/api/public/notes/${pdfNote._id}`);
  assert.equal(json.headers['x-frame-options'], 'DENY');
  assert.equal(json.headers['x-content-type-options'], 'nosniff');
});

test('malformed ids in route params return 404 JSON', async () => {
  for (const [url, headers] of [
    ['/api/notes/notanid', auth(ownerToken)],
    ['/api/public/profile/notanid', {}],
    ['/api/public/notes/notanid', {}],
    ['/api/admin/users/notanid', auth(adminToken)],
  ]) {
    const response = await request(app).get(url).set(headers);
    assert.equal(response.status, 404, url);
    assert.match(response.headers['content-type'], /application\/json/, url);
  }
});

test('admins can move Community notes to another space or topic and remove them; nobody else can', async () => {
  const target = await CommunitySpace.create({ name: 'Target', code: 'TGT', topics: ['2025', '2024'], adminId: admin._id });
  const first = await makeNote({ title: 'First', communitySpaceId: space._id, communityTopic: 'General', status: 'approved' });
  const second = await makeNote({ title: 'Second', communitySpaceId: space._id, communityTopic: 'General', status: 'approved' });
  const personal = await makeNote({ title: 'Personal' });
  const move = (token, body) => request(app).put('/api/admin/community-notes/move').set(auth(token)).send(body);
  const feedTitles = async (spaceId, topic) => {
    const res = await request(app).get(`/api/community-spaces/${spaceId}/notes?topic=${topic}&page=1&limit=10`).set(auth(viewerToken));
    return res.body.notes.map((note) => note.title).sort();
  };

  assert.equal((await move(ownerToken, { noteIds: [first._id], communitySpaceId: target._id, communityTopic: '2025' })).status, 403);
  assert.equal((await move(adminToken, { noteIds: [first._id], communitySpaceId: target._id, communityTopic: 'Nope' })).status, 400);
  assert.equal((await move(adminToken, { noteIds: [first._id], communitySpaceId: 'not-an-id', communityTopic: '2025' })).status, 400);
  assert.equal((await move(adminToken, { noteIds: [], communitySpaceId: target._id, communityTopic: '2025' })).status, 400);

  const moved = await move(adminToken, { noteIds: [first._id, second._id, personal._id, 'bad-id'], communitySpaceId: target._id, communityTopic: '2025' });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.count, 2);
  assert.deepEqual(await feedTitles(target._id, '2025'), ['First', 'Second']);
  assert.deepEqual(await feedTitles(space._id, 'General'), []);
  assert.equal((await Note.findById(personal._id).lean()).communitySpaceId, null);

  const removeAsOwner = await request(app).put('/api/admin/community-notes/remove').set(auth(ownerToken)).send({ noteIds: [first._id] });
  assert.equal(removeAsOwner.status, 403);
  const removed = await request(app).put('/api/admin/community-notes/remove').set(auth(adminToken)).send({ noteIds: [first._id] });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.count, 1);
  const removedNote = await Note.findById(first._id).lean();
  assert.equal(removedNote.communitySpaceId, null);
  assert.equal(removedNote.status, 'approved');
  assert.equal(String(removedNote.userId), String(owner._id));
  assert.equal(removedNote.deletedAt, null);
  assert.deepEqual(await feedTitles(target._id, '2025'), ['Second']);
});

test('Community topic lists sort by newest, oldest, name or views; unknown sorts fall back to newest', async () => {
  const community = { communitySpaceId: space._id, communityTopic: 'General', status: 'approved' };
  const banana = await makeNote({ ...community, title: 'banana', viewCount: 5 });
  const apple = await makeNote({ ...community, title: 'Apple', viewCount: 1 });
  const cherry = await makeNote({ ...community, title: 'cherry', viewCount: 9 });
  await Note.updateOne({ _id: banana._id }, { $set: { createdAt: new Date('2026-01-01') } }, { timestamps: false });
  await Note.updateOne({ _id: apple._id }, { $set: { createdAt: new Date('2026-02-01') } }, { timestamps: false });
  await Note.updateOne({ _id: cherry._id }, { $set: { createdAt: new Date('2026-03-01') } }, { timestamps: false });
  const titles = async (sort) => {
    const query = sort ? `&sort=${sort}` : '';
    const res = await request(app).get(`/api/community-spaces/${space._id}/notes?topic=General&page=1&limit=10${query}`);
    assert.equal(res.status, 200);
    return res.body.notes.map((note) => note.title);
  };

  assert.deepEqual(await titles(), ['cherry', 'Apple', 'banana']);
  assert.deepEqual(await titles('newest'), ['cherry', 'Apple', 'banana']);
  assert.deepEqual(await titles('oldest'), ['banana', 'Apple', 'cherry']);
  assert.deepEqual(await titles('name'), ['Apple', 'banana', 'cherry']);
  assert.deepEqual(await titles('views'), ['cherry', 'banana', 'Apple']);
  assert.deepEqual(await titles('bogus'), ['cherry', 'Apple', 'banana']);
});
