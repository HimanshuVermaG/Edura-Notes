import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadErrorMessage } from '../src/utils/loadError.js';
import { titleFromFileName, validateUploadFile } from '../src/utils/uploadFile.js';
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

test('upload checks size and type and prefills the title from the file name', () => {
  assert.equal(validateUploadFile({ name: 'notes.pdf', size: 1024, type: 'application/pdf' }), null);
  assert.equal(validateUploadFile({ name: 'big.pdf', size: 11 * 1024 * 1024, type: 'application/pdf' }), 'File must be 10 MB or smaller');
  assert.equal(validateUploadFile({ name: 'run.exe', size: 10, type: 'application/x-msdownload' }), 'Only images (JPEG, PNG, GIF, WebP) and PDFs are allowed');
  assert.equal(validateUploadFile(null), 'Please select a file');
  assert.equal(titleFromFileName('Chapter 4.final.pdf'), 'Chapter 4.final');
});
