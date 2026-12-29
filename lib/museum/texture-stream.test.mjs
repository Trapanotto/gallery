import test from 'node:test';
import assert from 'node:assert/strict';
import { Texture } from 'three';
import { TextureStream, within } from './texture-stream.ts';

test('reset cancels downloads, rejects waiters and discards a late bitmap', async (t) => {
  const stream = new TextureStream();
  const signals = [];
  globalThis.ImageData = class {};
  t.after(() => { delete globalThis.ImageData; delete globalThis.createImageBitmap; });
  t.mock.method(globalThis, 'fetch', async (_, { signal }) => {
    signals.push(signal);
    return { ok: true, blob: async () => new Blob() };
  });
  let resolve;
  const bitmap = new Promise((done) => { resolve = done; });
  globalThis.createImageBitmap = () => bitmap;
  stream.get('stone', { priority: 0 });
  const ready = assert.rejects(stream.ready('stone', true), /stone/);
  stream.start();
  const painting = assert.rejects(stream.load('/art'), { name: 'AbortError' });
  const upload = assert.rejects(stream.uploadAll([new Texture({ width: 2, data: [] })]), { name: 'AbortError' });
  await new Promise(setImmediate);
  stream.reset();
  assert.equal(signals.length, 2);
  assert.ok(signals.every((s) => s.aborted));
  let closed = 0;
  resolve({ close() { closed++; } });
  await Promise.all([painting, upload, ready]);
  assert.equal(closed, 2);
  assert.equal(stream.progress(), 1);
  assert.equal(stream.uploadTime, 0);
});

const block = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };

test('a page that was blocked does not throw away what arrived meanwhile', async () => {
  const job = within(120, new Promise((r) => { setTimeout(() => r('picture'), 60); }), 'picture');
  block(300);
  assert.equal(await job, 'picture');
});
test('a request that never answers still ends', async () => {
  await assert.rejects(within(60, new Promise(() => {}), 'picture'), /timed out/);
});
