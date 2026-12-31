import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameClock } from './frame-clock.ts';

test('only an active walk or a capture advances time, never a covered canvas', () => {
  const clock = new FrameClock();
  const view = { entered: false };
  assert.equal(clock.advance(1, view), 0);
  view.manualCam = true;
  assert.equal(clock.advance(500, view), 1 / 60);
  view.entered = true;
  view.manualCam = false;
  assert.equal(clock.advance(530, view), 0.03);
  let now = 530;
  for (const key of ['inspecting', 'minimap', 'search', 'catalogOpen']) {
    assert.equal(clock.advance(now += 10, { ...view, [key]: true }), 0);
    assert.equal(clock.advance(now += 10000, view), 1 / 60);
  }
  clock.pause();
  assert.equal(clock.advance(now + 60000, view), 1 / 60);
});
