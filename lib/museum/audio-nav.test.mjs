import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getSurfaceType } from './navigation.ts';
import { cabinetAt } from './cabinet-spec.ts';
import { depotAt } from './depot-spec.ts';
import { ISLAND, toWorld } from './pavilion-spec.ts';

test('getSurfaceType distinguishes cabinet oak, depot concrete, pavilion wood, and pier planks', () => {
  const [cx, cy, cz] = cabinetAt(4.0, 2.5);
  assert.equal(getSurfaceType(cx, cy, cz), 'wood');

  const [dx, dy, dz] = depotAt(12.0, 5.5);
  assert.equal(getSurfaceType(dx, dy, dz), 'stone');

  const [px, pz] = toWorld(0, 0);
  assert.equal(getSurfaceType(px, ISLAND.floorY, pz), 'wood');

  assert.equal(getSurfaceType(0, -0.85, -56), 'pier');
});

test('audio triggerEffect guards against mute and routes every effect through masterGain', () => {
  const src = readFileSync(new URL('./audio.ts', import.meta.url), 'utf8');
  const start = src.indexOf('const triggerEffect =');
  const end = src.indexOf('return {', start);
  const body = src.slice(start, end);
  assert.match(body, /if \(!enabled \|\| !ensureInit\(\)/);
  assert.doesNotMatch(body, /ctx\.destination/);
});
