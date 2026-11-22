import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getBookmarkStorageKey,
  normalizeBookmarkIds,
  parseBookmarkIds,
  readBookmarks,
  toggleBookmarkId,
  writeBookmarks,
} from '../src/utils/bookmarks.js';

test('bookmark ids are normalized, unique, and scoped to each user', () => {
  assert.deepEqual(normalizeBookmarkIds(['note-a', '', 'note-a', 7]), ['note-a', '7']);
  assert.deepEqual(parseBookmarkIds('["note-a","note-b"]'), ['note-a', 'note-b']);
  assert.deepEqual(parseBookmarkIds('{bad json'), []);
  assert.equal(getBookmarkStorageKey('user-a'), 'community_bookmarks_user-a');
  assert.notEqual(getBookmarkStorageKey('user-a'), getBookmarkStorageKey('user-b'));
});

test('bookmark toggles add and remove notes without changing saved order', () => {
  assert.deepEqual(toggleBookmarkId(['first', 'second'], 'third'), ['first', 'second', 'third']);
  assert.deepEqual(toggleBookmarkId(['first', 'second', 'third'], 'second'), ['first', 'third']);
});

test('bookmark persistence stays isolated per user and publishes same-tab changes', () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousCustomEvent = Object.getOwnPropertyDescriptor(globalThis, 'CustomEvent');
  const values = new Map();
  const events = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
      },
      dispatchEvent: (event) => events.push(event),
    },
  });
  Object.defineProperty(globalThis, 'CustomEvent', {
    configurable: true,
    value: class CustomEvent {
      constructor(type, options = {}) {
        this.type = type;
        this.detail = options.detail;
      }
    },
  });

  try {
    writeBookmarks('user-a', ['note-a']);
    writeBookmarks('user-b', ['note-b']);
    assert.deepEqual(readBookmarks('user-a'), ['note-a']);
    assert.deepEqual(readBookmarks('user-b'), ['note-b']);
    assert.equal(events.length, 2);
    assert.equal(events[0].detail.storageKey, getBookmarkStorageKey('user-a'));
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
    if (previousCustomEvent) Object.defineProperty(globalThis, 'CustomEvent', previousCustomEvent);
    else delete globalThis.CustomEvent;
  }
});
