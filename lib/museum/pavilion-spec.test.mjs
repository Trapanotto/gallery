import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMovement } from './navigation.ts';
import { ISLAND, ISLAND_TREES, MOORING, PAVILION_BENCHES, islandHeight, pavilionFloor, toLocal, toWorld } from './pavilion-spec.ts';

test('one can walk in small steps from the quay to the picture and back', () => {
  let p = { x: MOORING.step[0], y: -1.08, z: MOORING.step[1] };
  const route = [toWorld(1.2, 9), toWorld(1.55, 3.9), toWorld(1.75, 2), toWorld(1.8, -1), toWorld(0.6, -2.2), toWorld(1.8, -1), toWorld(1.75, 2), toWorld(1.55, 3.9), toWorld(1.2, 9), toWorld(1.2, 13)];
  for (const [tx, tz] of route) {
    for (let i = 0; i < 700 && Math.hypot(tx - p.x, tz - p.z) > 0.08; i++) {
      const d = Math.hypot(tx - p.x, tz - p.z);
      p = resolveMovement(p.x, p.y, p.z, p.x + ((tx - p.x) / d) * 0.05, p.z + ((tz - p.z) / d) * 0.05);
    }
    assert.ok(Math.hypot(tx - p.x, tz - p.z) < 0.1, `stuck at ${toLocal(p.x, p.z).map((v) => v.toFixed(2))} on the way to ${toLocal(tx, tz).map((v) => v.toFixed(2))}`);
  }
});

test('nobody walks on water', () => {
  for (let a = 0; a < 6.28; a += 0.05) for (let r = 0; r < 20; r += 0.3) {
    const x = ISLAND.x + Math.sin(a) * r, z = ISLAND.z + Math.cos(a) * r, h = pavilionFloor(x, z, 0.35);
    if (h !== null) assert.ok(h + ISLAND.floorY > -1.45, `under water at ${x}, ${z}`);
  }
});

test('trees stand on dry land and benches inside the island', () => {
  for (const t of ISLAND_TREES) assert.ok(islandHeight(t.x, t.z) + ISLAND.floorY > -1.5);
  for (const b of PAVILION_BENCHES) assert.ok(Math.hypot(b.x - ISLAND.x, b.z - ISLAND.z) < 6);
});
