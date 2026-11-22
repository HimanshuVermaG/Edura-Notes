import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatBytes, getStoragePercent } from '../src/utils/storage.js';

test('storage usage percent handles zero limits and stays in range', () => {
  assert.equal(getStoragePercent(0, 0), 0);
  assert.equal(getStoragePercent(1, 0), 100);
  assert.equal(getStoragePercent(120, 100), 100);
  assert.equal(getStoragePercent(25, 100), 25);
});

test('storage bytes use readable units', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(41948), '41.0 KB');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(1048576), '1.0 MB');
});
