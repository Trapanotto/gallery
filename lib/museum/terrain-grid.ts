import * as THREE from 'three';
import { TERRAIN } from './outdoor-shading.ts';
import { ISLAND, islandHeight, toLocal } from './pavilion-spec.ts';

const { size: SIZE, x0: X0, z0: Z0 } = TERRAIN;

/** Only samples within 24 metres can be raised by the pavilion island. */
export function raiseIsland(data: Float32Array, n: number) {
  const radius = 24;
  const column = (x: number) => (x - X0) / SIZE * n - 0.5;
  const row = (z: number) => (z - Z0) / SIZE * n - 0.5;
  const left = Math.max(0, Math.ceil(column(ISLAND.x - radius)));
  const right = Math.min(n - 1, Math.floor(column(ISLAND.x + radius)));
  const top = Math.max(0, Math.ceil(row(ISLAND.z - radius)));
  const bottom = Math.min(n - 1, Math.floor(row(ISLAND.z + radius)));
  for (let j = top; j <= bottom; j++) {
    const z = Z0 + ((j + 0.5) / n) * SIZE;
    for (let i = left; i <= right; i++) {
      const x = X0 + ((i + 0.5) / n) * SIZE;
      const away = Math.hypot(x - ISLAND.x, z - ISLAND.z);
      if (away >= radius) continue;
      const floor = ISLAND.floorY + islandHeight(...toLocal(x, z));
      const index = j * n + i;
      data[index] = Math.max(data[index], floor - 0.16 - Math.max(0, away - 11) * 0.5);
    }
  }
}

/** Grid that is about 2 m wide at the museum and coarser towards the border. */
export function fillTerrainPositions(field: { at: (x: number, z: number) => number }, n: number, pos: Float32Array, start = 0, end = n + 1) {
  const cx = 0;
  const cz = -60;
  const warp = (t: number, center: number, lo: number, hi: number) => {
    const u = t * 2 - 1;
    const s = Math.abs(u);
    const w = 0.42 * s + 0.58 * Math.pow(s, 2.3);
    return center + (u < 0 ? -(center - lo) * w : (hi - center) * w);
  };
  // Retain double precision until height sampling, as in the navigation grid.
  const columns = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) columns[i] = warp(i / n, cx, X0, X0 + SIZE);
  for (let j = start, k = start * (n + 1) * 3; j < end; j++) {
    const z = warp(j / n, cz, Z0, Z0 + SIZE);
    for (let i = 0; i <= n; i++, k += 3) {
      const x = columns[i];
      pos[k] = x;
      pos[k + 1] = field.at(x, z);
      pos[k + 2] = z;
    }
  }
}

export function terrainGeometry(field: { at: (x: number, z: number) => number }, n: number): THREE.BufferGeometry {
  const pos = new Float32Array((n + 1) * (n + 1) * 3);
  fillTerrainPositions(field, n, pos);
  // Reserve 0xffff for primitive restart in WebGL 2.
  const Index = (n + 1) ** 2 <= 65535 ? Uint16Array : Uint32Array;
  const idx = new Index(n * n * 6);
  for (let j = 0, k = 0; j < n; j++) {
    for (let i = 0; i < n; i++, k += 6) {
      const a = j * (n + 1) + i;
      const b = a + 1;
      const c = a + n + 1;
      const d = c + 1;
      const odd = (i + j) % 2;
      idx[k] = a;
      idx[k + 1] = c;
      idx[k + 2] = odd ? b : d;
      idx[k + 3] = odd ? b : a;
      idx[k + 4] = odd ? c : d;
      idx[k + 5] = odd ? d : b;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
