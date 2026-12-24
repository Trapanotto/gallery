import * as THREE from 'three';

export interface Brush { x: [number, number]; z: [number, number]; y: [number, number, number, number]; mat: number; color?: number }

/**
 * Every visible face of a set of boxes in one mesh, in the order tools/bake/boxes.mjs works them
 * out. `aTexel` points into the baked light, `aKind` is the material, plus the axis timber runs along.
 */
export function bakedBoxes(brushes: readonly Brush[], charts: number[][]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], texel: number[] = [], uvs: number[] = [], kind: number[] = [], tint: number[] = [], index: number[] = [];
  const chart = new Map(charts.map(([id, ...rest]) => [id, rest]));
  const color = new THREE.Color();
  brushes.forEach((b, i) => {
    const [x0, x1] = b.x, [z0, z1] = b.z, [b0, b1, t0, t1] = b.y;
    const along = x1 - x0 >= Math.max(z1 - z0, t0 - b0) ? 0 : t0 - b0 >= z1 - z0 ? 0.15 : 0.3;
    const k = (t1 - t0) / (x1 - x0), kb = (b1 - b0) / (x1 - x0), l = Math.hypot(1, k), lb = Math.hypot(1, kb);
    const faces: Array<[number[][], number[]]> = [
      [[[x0, t0, z1], [x1, t1, z1], [x1, t1, z0], [x0, t0, z0]], [-k / l, 1 / l, 0]],
      [[[x0, b0, z0], [x1, b1, z0], [x1, b1, z1], [x0, b0, z1]], [kb / lb, -1 / lb, 0]],
      [[[x0, b0, z1], [x1, b1, z1], [x1, t1, z1], [x0, t0, z1]], [0, 0, 1]],
      [[[x1, b1, z0], [x0, b0, z0], [x0, t0, z0], [x1, t1, z0]], [0, 0, -1]],
      [[[x1, b1, z1], [x1, b1, z0], [x1, t1, z0], [x1, t1, z1]], [1, 0, 0]],
      [[[x0, b0, z0], [x0, b0, z1], [x0, t0, z1], [x0, t0, z0]], [-1, 0, 0]],
    ];
    color.set(b.color ?? 0xffffff);
    faces.forEach(([corners, n], side) => {
      const at = chart.get(i * 6 + side);
      if (!at) return;
      const [ax, ay, w, h] = at, base = pos.length / 3;
      corners.forEach((c, q) => {
        const u = q === 1 || q === 2 ? 1 : 0, v = q > 1 ? 1 : 0;
        pos.push(...c); nor.push(...n); uvs.push(u, v); kind.push(b.mat + along); tint.push(color.r, color.g, color.b);
        texel.push(ax + u * (w - 1), ay + v * (h - 1));
      });
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aTexel', new THREE.Float32BufferAttribute(texel, 2));
  geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  if (brushes.some((b) => b.color !== undefined)) geo.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 3));
  geo.setIndex(index);
  return geo;
}
