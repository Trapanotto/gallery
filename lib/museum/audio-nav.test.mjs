import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getCurrentZone, getFloorHeight, getSurfaceType, resolveMovement, settleJumpLanding } from './navigation.ts';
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

test('getCurrentZone distinguishes terrace, pier, open lake, and island pavilion', () => {
  assert.equal(getCurrentZone(0, 0, -42).id, 'terrace');
  assert.equal(getCurrentZone(0, 0, -42).title, 'See-Terrasse');

  assert.equal(getCurrentZone(0, -0.8, -56).id, 'terrace');
  assert.equal(getCurrentZone(0, -0.8, -56).title, 'Holzsteg am Alpensee');

  assert.equal(getCurrentZone(16, -0.9, -78).id, 'lake');
  assert.equal(getCurrentZone(16, -0.9, -78).title, 'Alpensee');

  assert.equal(getCurrentZone(34, -0.4, -112).id, 'pavilion');
  assert.equal(getCurrentZone(34, -0.4, -112).title, 'Seepavillon');
});

test('Oneiric mirror pool blocks walking, allows jumping in/out, and settles curb landings', () => {
  // Walking against south railing is blocked
  assert.equal(getFloorHeight(36, 1.1, 0, 0.42, { jumpOffset: 0 }), null);
  // Jumping clears the railing onto curb and down into the shallow basin
  assert.equal(getFloorHeight(36, 1.1, 0, 0.42, { jumpOffset: 0.65 }), 0);
  const entered = resolveMovement(36, 0, 0.8, 36, 0.2, 0.42, { jumpOffset: 0.65 });
  assert.equal(entered.y, -0.18);
  assert.equal(getSurfaceType(entered.x, entered.y, entered.z), 'water');
  assert.equal(getCurrentZone(entered.x, entered.y, entered.z).id, 'oneiric-pool');
  // Cannot walk out against the railing without jumping
  assert.equal(getFloorHeight(36, 0.85, -0.18, 0.42, { jumpOffset: 0 }), null);
  // Jumping exits cleanly back to gallery floor
  assert.equal(getFloorHeight(36, 1.1, -0.18, 0.42, { jumpOffset: 0.65 }), 0);
  // Curb landing settler always yields a walkable position
  const settled = settleJumpLanding(36, 0, 0.95, 0.42);
  assert.notEqual(getFloorHeight(settled.x, settled.z, settled.y, 0.42, { jumpOffset: 0 }), null);
  // Suspended clock blocks wading through its center
  assert.equal(getFloorHeight(36, -6, -0.18, 0.42, { jumpOffset: 0 }), null);
});

test('Rotunda reflecting pool and mezzanine balcony railings allow jump-over while keeping glass courtyard sealed', () => {
  // Rotunda reflecting pool: blocked walking, jump-in to -0.10 water
  assert.equal(getFloorHeight(0, 5.1, 0, 0.42, { jumpOffset: 0 }), null);
  assert.equal(getFloorHeight(0, 5.1, 0, 0.42, { jumpOffset: 0.65 }), 0);
  assert.equal(getFloorHeight(0, 3.6, 0, 0.42, { jumpOffset: 0 }), -0.1);
  assert.equal(getSurfaceType(0, -0.1, 3.6), 'water');
  // Alpen-Skybridge south railing: walking blocked, jumping drops to Belvedere ground floor
  const walkStop = resolveMovement(0, 5.6, -22.5, 0, -21.6, 0.42, { jumpOffset: 0 });
  assert.equal(walkStop.y, 5.6);
  const leapDrop = resolveMovement(0, 5.6, -22.5, 0, -21.6, 0.42, { jumpOffset: 0.65 });
  assert.equal(leapDrop.y, 0);
  // Rotunda South Mezzanine Balcony: jumping drops into Rotunda
  const balDrop = resolveMovement(0, 5.6, 12.6, 0, 11.7, 0.42, { jumpOffset: 0.65 });
  assert.equal(balDrop.y, 0);
  // Oneiric OG atrium railing: jumping drops into mirror pool
  const ogDrop = resolveMovement(36, 5.6, 1.5, 36, 0.4, 0.42, { jumpOffset: 0.65 });
  assert.equal(ogDrop.y, -0.18);
  // Helvetia OG floor-to-ceiling glass courtyard stays sealed even when jumping
  const glassStop = resolveMovement(-36, 5.6, 1.5, -36, 0.4, 0.42, { jumpOffset: 0.65 });
  assert.equal(glassStop.y, 5.6);
});

test('audio triggerEffect guards against mute and routes every effect through masterGain', () => {
  const src = readFileSync(new URL('./audio.ts', import.meta.url), 'utf8');
  const start = src.indexOf('const triggerEffect =');
  const end = src.indexOf('return {', start);
  const body = src.slice(start, end);
  assert.match(body, /if \(!enabled \|\| !ensureInit\(\)/);
  assert.doesNotMatch(body, /ctx\.destination/);
});
