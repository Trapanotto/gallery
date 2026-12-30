import assert from 'node:assert/strict';
import test from 'node:test';
import { TERRAIN } from './outdoor-shading.ts';
import { ISLAND, islandHeight, toLocal } from './pavilion-spec.ts';
import { fillTerrainPositions, raiseIsland, terrainGeometry } from './terrain-grid.ts';

test('bounded island update matches the full navigation height map', () => {
  const n = 512;
  const expected = new Float32Array(n * n).fill(-20);
  const actual = expected.slice();
  raiseIsland(actual, n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = TERRAIN.x0 + ((i + 0.5) / n) * TERRAIN.size;
      const z = TERRAIN.z0 + ((j + 0.5) / n) * TERRAIN.size;
      const distance = Math.hypot(x - ISLAND.x, z - ISLAND.z);
      if (distance < 24) {
        expected[j * n + i] = ISLAND.floorY + islandHeight(...toLocal(x, z)) - 0.16 - Math.max(0, distance - 11) * 0.5;
      }
    }
  }
  assert.deepEqual(actual, expected);
});

test('terrain uses compact indices only where every vertex fits below the restart index', () => {
  for (const n of [200, 255, 340]) {
    const geometry = terrainGeometry({ at: (x, z) => x + z }, n);
    const indices = geometry.index.array;
    assert.equal(indices.constructor, n === 200 ? Uint16Array : Uint32Array);
    assert.equal(indices.length, n * n * 6);
    assert.deepEqual([...indices.slice(0, 12)], [0, n+1, n+2, 0, n+2, 1, 1, n+2, 2, 2, n+2, n+3]);
    assert.equal(indices.at(-2), (n + 1) ** 2 - 1);
    geometry.dispose();
  }
});

test('sliced terrain matches every coordinate of the complete mesh', () => {
  const field = { at: (x, z) => Math.sin(x) * Math.cos(z) };
  for (const n of [200, 340]) {
    const expected = terrainGeometry(field, n);
    const staged = new Float32Array((n + 1) ** 2 * 3);
    for (let row = 0; row <= n; row += 8)
      fillTerrainPositions(field, n, staged, row, Math.min(row + 8, n + 1));
    assert.deepEqual(staged, expected.getAttribute('position').array);
    expected.dispose();
  }
});
