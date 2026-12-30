import assert from 'node:assert/strict';
import test from 'node:test';
import { DetailWork } from './detail-work.ts';

test('terrain and reflection jobs share time fairly and include partial final chunks', async () => {
  let now = 0;
  const work = new DetailWork(() => now);
  const log = [];
  const task = name => work.chunks(5, 2, (a, b) => { log.push([name, a, b]); now++; });
  const a = task('terrain'), b = task('sky');
  assert.equal(log.length, 0);
  for (let i = 0; i < 4; i++) {
    assert.ok(work.pump(2));
    await Promise.resolve();
  }
  assert.deepEqual(await Promise.all([a, b]), [true, true]);
  assert.deepEqual(log, [
    ['terrain', 0, 2], ['terrain', 2, 4], ['sky', 0, 2], ['sky', 2, 4],
    ['terrain', 4, 5], ['sky', 4, 5],
  ]);
  assert.equal(work.pump(1), false);
});

test('scene disposal cancels pending work and ignores late downloads', async () => {
  const work = new DetailWork();
  const pending = work.chunks(8, 1, () => assert.fail('disposed'));
  work.dispose();
  assert.equal(await pending, false);
  assert.equal(await work.next(), false);
  assert.equal(work.pump(1), false);
});

test('background conversions progress even when no new animation frame arrives', async () => {
  const work = new DetailWork();
  const seen = [];
  assert.equal(await work.chunks(3, 1, i => seen.push(i)), true);
  assert.deepEqual(seen, [0, 1, 2]);
  work.dispose();
});
