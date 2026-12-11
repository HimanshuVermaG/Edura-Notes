import test from 'node:test';
import assert from 'node:assert/strict';
import { joinDownload } from '../src/utils/sharedDownload.js';

// A download that finishes when the test says so, recording how often it started.
function controllable() {
  const state = { starts: 0, signal: null, emit: null, finish: null, fail: null };
  state.start = (signal, emit) => {
    state.starts += 1;
    state.signal = signal;
    state.emit = emit;
    return new Promise((resolve, reject) => {
      state.finish = resolve;
      state.fail = reject;
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  };
  return state;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('callers asking for the same file share one download and its progress', async () => {
  const dl = controllable();
  const seenA = [];
  const seenB = [];
  const a = joinDownload('same', dl.start, { onProgress: (p) => seenA.push(p), keepAlive: true });
  const b = joinDownload('same', dl.start, { onProgress: (p) => seenB.push(p) });
  await tick();
  dl.emit(40);
  dl.finish('blob');
  assert.deepEqual(await Promise.all([a, b]), ['blob', 'blob']);
  assert.equal(dl.starts, 1);
  assert.deepEqual(seenA, [40]);
  assert.deepEqual(seenB, [40]);
});

test('aborting the only caller stops the download', async () => {
  const dl = controllable();
  const controller = new AbortController();
  const waiting = joinDownload('alone', dl.start, { signal: controller.signal });
  await tick();
  controller.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  assert.equal(dl.signal.aborted, true);
});

test('leaving the viewer keeps a prefetch-started download going', async () => {
  const dl = controllable();
  const prefetch = joinDownload('kept', dl.start, { keepAlive: true });
  const controller = new AbortController();
  const viewer = joinDownload('kept', dl.start, { signal: controller.signal });
  await tick();
  controller.abort();
  await assert.rejects(viewer, { name: 'AbortError' });
  assert.equal(dl.signal.aborted, false);
  dl.finish('blob');
  assert.equal(await prefetch, 'blob');
});

test('a failed download reaches every caller and the next request starts over', async () => {
  const dl = controllable();
  const a = joinDownload('flaky', dl.start);
  const b = joinDownload('flaky', dl.start);
  await tick();
  dl.fail(new Error('Drive could not be reached'));
  await assert.rejects(a, /Drive could not be reached/);
  await assert.rejects(b, /Drive could not be reached/);
  const retry = joinDownload('flaky', dl.start);
  await tick();
  assert.equal(dl.starts, 2);
  dl.finish('blob');
  assert.equal(await retry, 'blob');
});

test('an already-aborted signal never starts a download', async () => {
  const dl = controllable();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(joinDownload('never', dl.start, { signal: controller.signal }), { name: 'AbortError' });
  await tick();
  assert.equal(dl.starts, 0);
});
