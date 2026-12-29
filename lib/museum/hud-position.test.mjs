import test from 'node:test';
import assert from 'node:assert/strict';
import { createHudPosition, mapFloor } from './hud-position.ts';

test('map and trail readers receive the latest pose independently, including after reopening', () => {
  const position = createHudPosition();
  const marker = [], hints = [];
  const hide = position.subscribe(() => marker.push(position.snapshot()));
  const stop = position.subscribe(() => hints.push(position.snapshot()));
  const first = { x: 0, y: 0, z: 0, yaw: 1 };
  const second = { ...first, yaw: 2 };
  position.update(first);
  hide();
  position.update(second);
  stop();
  assert.deepEqual(marker, [first]);
  assert.deepEqual(hints, [first, second]);
  position.update({ ...second, z: -10 });
  assert.equal(position.snapshot().z, -10);
  assert.equal(position.snapshot(), position.snapshot());
  assert.equal(hints.length, 2);
});

test('floor snapshots distinguish basement, upper floor and outdoor flight', () => {
  const upper = { x: -22, y: 5.6, z: 0, yaw: 0 };
  assert.equal(mapFloor(upper, false), 1);
  assert.equal(mapFloor({ ...upper, y: -9 }, false), -1);
  assert.equal(mapFloor({ ...upper, y: 0 }, false), 0);
  assert.equal(mapFloor({ ...upper, z: 65 }, false), 0);
  assert.equal(mapFloor({ ...upper, z: 65 }, true), 1);
});
