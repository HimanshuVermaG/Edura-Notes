import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadErrorMessage } from '../src/utils/loadError.js';
import { manageInitialTab } from '../src/utils/manageTab.js';
import { noteShareData } from '../src/utils/share.js';

test('load errors explain 404s, network failures, and server messages', () => {
  const notFound = Object.assign(new Error('Note not found'), { status: 404 });
  assert.equal(loadErrorMessage(notFound, 'This folder no longer exists.'), 'This folder no longer exists.');
  assert.equal(loadErrorMessage(new TypeError('Failed to fetch')), "Can't reach the server. Check your connection and try again.");
  const serverError = Object.assign(new Error('Database is down'), { status: 500 });
  assert.equal(loadErrorMessage(serverError), 'Database is down');
});

test('share data links to the public viewer for the note', () => {
  assert.deepEqual(noteShareData({ _id: 'abc123', title: 'OS notes' }, 'https://example.test'), {
    title: 'OS notes',
    text: 'OS notes',
    url: 'https://example.test/view/note/abc123',
  });
});

test('Manage opens on the notes pane for folder links and on upload otherwise', () => {
  assert.equal(manageInitialTab(new URLSearchParams('folderId=f1')), 'notes');
  assert.equal(manageInitialTab(new URLSearchParams('view=all')), 'notes');
  assert.equal(manageInitialTab(new URLSearchParams('')), 'upload');
});
