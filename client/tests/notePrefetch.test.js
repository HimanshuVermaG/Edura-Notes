import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldPrefetch } from '../src/utils/notePrefetch.js';

const DRIVE = 'https://drive.google.com/file/d/1234567890123456789012345/view';

test('only Drive notes up to 10 MB with a known size are prefetched', () => {
  assert.equal(shouldPrefetch({ driveLink: DRIVE, size: 953332 }), true, 'own note');
  assert.equal(shouldPrefetch({ isDrive: true, size: 953332 }), true, "someone else's note");
  assert.equal(shouldPrefetch({ isDrive: true, size: 10 * 1024 * 1024 }), true);
  assert.equal(shouldPrefetch({ fileName: 'notes/abc', size: 1000 }), false, 'uploaded files are left alone');
  assert.equal(shouldPrefetch({ isDrive: false, size: 1000 }), false, 'uploaded file seen by someone else');
  assert.equal(shouldPrefetch({ driveLink: DRIVE, size: null }), false, 'older Drive notes have no size');
  assert.equal(shouldPrefetch({ isDrive: true, size: 10 * 1024 * 1024 + 1 }), false);
  assert.equal(shouldPrefetch(null), false);
});
