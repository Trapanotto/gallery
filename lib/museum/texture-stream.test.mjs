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

test('mobile starts with entrance surfaces and streams terrain after the first frame', async (t) => {
  const stream = new TextureStream();
  const requests = [];
  globalThis.ImageData = class {};
  globalThis.createImageBitmap = async () => ({ close() {} });
  t.after(() => { delete globalThis.ImageData; delete globalThis.createImageBitmap; });
  t.mock.method(globalThis, 'fetch', (url) => {
    requests.push(url);
    return Promise.resolve({ ok: true, blob: async () => new Blob() });
  });
  stream.configure({ initTexture() {}, capabilities: { getMaxAnisotropy: () => 2 } }, 'mobile', 2);
  stream.get('/terrain.webp', { priority: 1 });
  stream.get('/door.webp', { priority: 0 });
  stream.get('/interior.webp', { priority: 2 });
  stream.start();
  assert.deepEqual(requests, ['/door.webp']);
  stream.warmExterior();
  assert.deepEqual(requests, ['/door.webp', '/terrain.webp']);
  await new Promise(setImmediate);
  stream.warmInterior();
  stream.enter();
  stream.pump();
  assert.deepEqual(requests, ['/door.webp', '/terrain.webp', '/interior.webp']);
  stream.reset();
});

test('a quality change during decode upgrades in place without dropping the current material', async t => {
  const stream = new TextureStream();
  const requests = [], released = [];
  globalThis.ImageData = class {};
  globalThis.createImageBitmap = async () => {
    const id = requests.length;
    return { id, close() { released.push(id); } };
  };
  t.after(() => { delete globalThis.ImageData; delete globalThis.createImageBitmap; });
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    return { ok: true, blob: async () => new Blob() };
  });
  stream.configure({ initTexture() {}, capabilities: { getMaxAnisotropy: () => 16 } }, 'mobile', 2);
  const one = stream.get('concrete_normal', { priority: 0 });
  const two = stream.get('concrete_normal');
  stream.get('/terrain.webp', { priority: 1 });
  stream.start();
  stream.setQuality('ultra', 16);
  await new Promise(setImmediate);
  stream.pump();
  assert.equal(one.image.id, 1);
  assert.equal(one.image, two.image);
  assert.deepEqual(released, []);
  await new Promise(setImmediate);
  stream.pump();
  assert.equal(two.image.id, 2);
  assert.deepEqual(released, [1]);
  stream.setQuality('mobile', 2);
  assert.deepEqual(requests, ['/tex/512/concrete_normal.webp', '/tex/2k/concrete_normal.webp']);
  stream.reset();
  assert.deepEqual(released, [1, 2]);
});
