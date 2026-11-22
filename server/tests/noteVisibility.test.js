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
import Annotation from '../models/Annotation.js';
import Comment from '../models/Comment.js';
import CommunitySpace from '../models/CommunitySpace.js';
import Folder from '../models/Folder.js';
import Note from '../models/Note.js';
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

test('Explore, profile note lists, and sitemap omit trashed notes', async () => {
  const listed = await makeNote({ title: 'Visibility Listed Search', listedOnExplore: true });
  const rejectedListed = await makeNote({ title: 'Visibility Listed Rejected', communitySpaceId: space._id, status: 'rejected', listedOnExplore: true });
  const directPublic = await makeNote({ isPublic: true });
  const trashedListed = await makeNote({ listedOnExplore: true, deletedAt: new Date() });
  const trashedPublic = await makeNote({ isPublic: true, deletedAt: new Date() });

  const explore = await request(app).get('/api/public/explore/notes?search=Listed');
  assert.equal(explore.status, 200);
  assert.deepEqual(
    explore.body.notes.map((note) => String(note._id)).sort(),
    [String(listed._id), String(rejectedListed._id)].sort(),
  );

  const profile = await request(app).get(`/api/public/profile/${owner._id}`);
  assert.equal(profile.status, 200);
  const profileIds = profile.body.notes.map((note) => String(note._id));
  assert.ok(profileIds.includes(String(listed._id)));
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
  const approvedCommunity = await makeNote({ communitySpaceId: space._id, status: 'approved' });
  const pendingPublic = await makeNote({ communitySpaceId: space._id, status: 'pending', isPublic: true });
  const trashedApproved = await makeNote({ communitySpaceId: space._id, status: 'approved', deletedAt: new Date() });

  const bookmarks = await request(app)
    .get(`/api/notes/bookmarks?ids=${ownedPrivate._id},${approvedCommunity._id},${pendingPublic._id},${trashedApproved._id}`)
    .set(auth(viewerToken));
  assert.equal(bookmarks.status, 200);
  assert.deepEqual(
    bookmarks.body.map((note) => String(note._id)).sort(),
    [String(approvedCommunity._id), String(pendingPublic._id)].sort(),
  );

  const spaces = await request(app).get('/api/community-spaces');
  assert.equal(spaces.status, 200);
  const feedIds = spaces.body.flatMap((item) => item.topics.flatMap((topic) => topic.notes.map((note) => String(note._id))));
  assert.deepEqual(feedIds, [String(approvedCommunity._id)]);

  const vote = await request(app).post('/api/community-spaces/vote').set(auth(viewerToken)).send({ noteId: trashedApproved._id, value: 1 });
  assert.equal(vote.status, 404);
  const comments = await request(app).get(`/api/community-spaces/notes/${trashedApproved._id}/comments`);
  assert.equal(comments.status, 404);
  const activeComments = await request(app).get(`/api/community-spaces/notes/${approvedCommunity._id}/comments`);
  assert.equal(activeComments.status, 200);
  const adminNotes = await request(app)
    .get(`/api/admin/community-spaces/${space._id}/notes`)
    .set(auth(adminToken));
  assert.equal(adminNotes.status, 200);
  assert.deepEqual(adminNotes.body.map((note) => String(note._id)), [String(approvedCommunity._id)]);
  const activeVote = await request(app).post('/api/community-spaces/vote').set(auth(viewerToken)).send({ noteId: approvedCommunity._id, value: 1 });
  assert.equal(activeVote.status, 200);
  const activeComment = await request(app)
    .post(`/api/community-spaces/notes/${approvedCommunity._id}/comments`)
    .set(auth(viewerToken))
    .send({ text: 'Visible community note comment' });
  assert.equal(activeComment.status, 201);
  assert.equal((await request(app)
    .delete(`/api/community-spaces/comments/${activeComment.body._id}`)
    .set(auth(viewerToken))).status, 200);

  const trashedComment = await Comment.create({
    noteId: trashedApproved._id,
    userId: viewer._id,
    text: 'Comment on a trashed note',
  });
  assert.equal((await request(app)
    .delete(`/api/community-spaces/comments/${trashedComment._id}`)
    .set(auth(viewerToken))).status, 404);

  const contributors = await request(app).get('/api/community-spaces/top-contributors');
  assert.equal(contributors.status, 200);
  assert.equal(contributors.body.find((entry) => String(entry._id) === String(owner._id)).contributions, 1);
});

test('annotations require an active note visible to the requesting owner or public viewer', async () => {
  const privateNote = await makeNote({ isPublic: false });
  const publicNote = await makeNote({ isPublic: true });
  const trashedNote = await makeNote({ isPublic: true, deletedAt: new Date() });

  const annotations = await request(app).get(`/api/annotations/${privateNote._id}`).set(auth(ownerToken));
  assert.equal(annotations.status, 200);
  assert.equal((await request(app).get(`/api/annotations/${privateNote._id}`).set(auth(viewerToken))).status, 404);
  assert.equal((await request(app).get(`/api/annotations/${publicNote._id}`).set(auth(viewerToken))).status, 200);
  assert.equal((await request(app).get(`/api/annotations/${trashedNote._id}`).set(auth(ownerToken))).status, 404);
  const created = await request(app).post('/api/annotations').set(auth(ownerToken)).send({
    noteId: privateNote._id,
    pageNumber: 1,
    x: 0.2,
    y: 0.3,
    text: 'Visible active note annotation',
  });
  assert.equal(created.status, 201);
  assert.equal((await request(app).put(`/api/annotations/${created.body._id}`).set(auth(ownerToken)).send({ text: 'Updated' })).status, 200);
  assert.equal((await request(app).delete(`/api/annotations/${created.body._id}`).set(auth(ownerToken))).status, 200);
  assert.equal((await request(app).post('/api/annotations').set(auth(ownerToken)).send({
    noteId: trashedNote._id,
    pageNumber: 1,
    x: 0.2,
    y: 0.3,
    text: 'Should not attach to trash',
  })).status, 404);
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
