/**
 * The lake pavilion: one picture alone in a small gabled room on an island. Everything the
 * bake (tools/bake/pavilion.mjs) and the museum itself must agree on; no three.js in here.
 * Local frame: floor at y 0, the front with the door and the quay towards +z.
 */
export const ISLAND = { x: 34, z: -112, turn: Math.atan2(-34, 49), floorY: -0.42, radius: 13 } as const;

export const MAT = { stone: 0, larch: 1, plaster: 2, oak: 3, lining: 4, shingle: 5, bronze: 6, lamp: 7, picture: 8, paper: 9, ground: 10 } as const;

/** Six-sided piece: a box whose top and bottom may slope along x. y = [bottom at x0, bottom at x1, top at x0, top at x1] */
export interface Brush { x: [number, number]; z: [number, number]; y: [number, number, number, number]; mat: number; density?: number }

const RIDGE = 5.0;
export const SLOPE = 2.3 / 2.9;
/** Underside of the roof. */
export const roofAt = (x: number) => RIDGE - SLOPE * Math.abs(x);

export const PICTURE = { w: 1.72, h: 1.72, y: 1.78, z: -3.9 } as const;
export const DOOR = { x: [0.75, 2.15] as [number, number], h: 2.3 };
export const WINDOW = { z: [-2.5, 1.7] as [number, number], y: [0.72, 1.52] as [number, number] };
export const LAMP = { x: [-1.5, 1.5] as [number, number], y: 3.16, z: -3.1 } as const;
export const LANTERN = [0.42, 1.95, 3.52] as const;
export const SLOT = [-3.9, -3.25] as const;

/** Stepping slabs from the house to the quay, each a hand's breadth clear of the ground. */
const PATH = [0, 1, 2, 3, 4].map((i) => {
  const x0 = 0.1 + (i % 2) * 0.12, x1 = 2.3 - (i % 3) * 0.1, z0 = 6.05 + i * 0.95, z1 = z0 + 0.85;
  return { x0, x1, z0, z1, top: Math.max(-0.64, islandHeight(x0, z0) + 0.05, islandHeight(x1, z0) + 0.05) };
});

export const BRUSHES: Brush[] = (() => {
  const out: Brush[] = [];
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: number, density?: number) =>
    out.push({ x: [x0, x1], z: [z0, z1], y: [y0, y0, y1, y1], mat, density });
  /** A piece of wall up to the slope of the roof, split at the ridge. */
  const gable = (x0: number, x1: number, y0: number, z0: number, z1: number, mat: number, over = 0) => {
    for (const [a, b] of x0 < 0 && x1 > 0 ? [[x0, 0], [0, x1]] : [[x0, x1]]) out.push({ x: [a, b], z: [z0, z1], y: [y0, y0, roofAt(a) + over, roofAt(b) + over], mat });
  };
  const M = MAT;
  // Plinth, floor, steps and the quay
  box(-3.55, 3.55, -0.75, -0.03, -4.5, 4.9, M.stone, 8);
  box(-2.9, 2.9, -0.03, 0, -3.9, 3.1, M.oak);
  box(-0.5, 2.9, -0.75, -0.2, 4.9, 5.35, M.stone, 10);
  box(-0.5, 2.9, -0.9, -0.36, 5.35, 5.8, M.stone, 10);
  for (const s of PATH) box(s.x0, s.x1, -1.4, s.top, s.z0, s.z1, M.stone, 10);
  box(-0.3, 2.7, -3.2, -0.66, 10.9, 14.1, M.stone, 8);

  // Walls: boards outside, lime plaster inside
  for (const [leaf, a, b, over] of [[M.plaster, 0, 0.16, 0], [M.larch, 0.16, 0.26, 0]] as const) {
    // north, solid, taller than the light slot in front of it
    gable(-2.9 - b * (leaf === M.larch ? 1 : 0), 2.9 + b * (leaf === M.larch ? 1 : 0), 0, -3.9 - b, -3.9 - a, leaf, 0.2 + over);
    // south, with the door
    gable(-2.9, DOOR.x[0], 0, 3.1 + a, 3.1 + b, leaf);
    gable(DOOR.x[1], 2.9, 0, 3.1 + a, 3.1 + b, leaf);
    gable(DOOR.x[0], DOOR.x[1], DOOR.h, 3.1 + a, 3.1 + b, leaf);
    const top = roofAt(2.9);
    const end = leaf === M.larch ? 0.26 : 0;
    // east, solid
    box(2.9 + a, 2.9 + b, 0, top - SLOPE * a, -3.9 - end, 3.1 + end, leaf);
    // west, with the long low window
    box(-2.9 - b, -2.9 - a, 0, WINDOW.y[0], -3.9 - end, 3.1 + end, leaf);
    box(-2.9 - b, -2.9 - a, WINDOW.y[1], top - SLOPE * a, -3.9 - end, 3.1 + end, leaf);
    box(-2.9 - b, -2.9 - a, WINDOW.y[0], WINDOW.y[1], -3.9 - end, WINDOW.z[0], leaf);
    box(-2.9 - b, -2.9 - a, WINDOW.y[0], WINDOW.y[1], WINDOW.z[1], 3.1 + end, leaf);
  }
  // Roof: boards below, shingles above; open over the picture wall
  for (const s of [-1, 1]) {
    const slab = (z0: number, z1: number, lo: number, hi: number, reach: number, mat: number) => {
      const e = roofAt(reach), x: [number, number] = s < 0 ? [-reach, 0] : [0, reach];
      out.push({ x, z: [z0, z1], y: s < 0 ? [e + lo, RIDGE + lo, e + hi, RIDGE + hi] : [RIDGE + lo, e + lo, RIDGE + hi, e + hi], mat });
    };
    slab(SLOT[1], 4.75, 0, 0.09, 3.52, M.lining);
    slab(SLOT[1], 4.8, 0.09, 0.24, 3.6, M.shingle);
    // posts of the porch
    box(s * 3.3 - 0.06, s * 3.3 + 0.06, 0, roofAt(3.24) - 0.02, 4.5, 4.62, M.oak, 12);
  }
  // Frames: window, door, light slot
  const [wz0, wz1] = WINDOW.z, [wy0, wy1] = WINDOW.y;
  box(-3.18, -2.86, wy0, wy0 + 0.04, wz0, wz1, M.oak, 16);
  box(-3.18, -2.86, wy1 - 0.04, wy1, wz0, wz1, M.oak, 16);
  for (const z of [wz0, wz1 - 0.04]) box(-3.18, -2.86, wy0 + 0.04, wy1 - 0.04, z, z + 0.04, M.oak, 16);
  for (const x of [DOOR.x[0], DOOR.x[1] - 0.05]) box(x, x + 0.05, 0, DOOR.h, 3.06, 3.4, M.oak, 16);
  box(DOOR.x[0] + 0.05, DOOR.x[1] - 0.05, DOOR.h - 0.05, DOOR.h, 3.06, 3.4, M.oak, 16);
  // The picture and its frame
  const { w, h, y, z } = PICTURE;
  box(-w / 2, w / 2, y - h / 2, y + h / 2, z, z + 0.035, M.picture, 24);
  for (const s of [-1, 1]) {
    box(s * (w / 2 + 0.02) - 0.02, s * (w / 2 + 0.02) + 0.02, y - h / 2 - 0.04, y + h / 2 + 0.04, z, z + 0.05, M.oak, 20);
    box(-w / 2, w / 2, y + s * (h / 2 + 0.02) - 0.02, y + s * (h / 2 + 0.02) + 0.02, z, z + 0.05, M.oak, 20);
  }
  box(1.32, 1.56, 1.12, 1.27, -3.9, -3.885, M.paper, 40);
  // A bench to sit on, one outside under the eaves, the guest book by the door
  box(-1.1, 1.1, 0.41, 0.47, 0.1, 0.54, M.oak, 24);
  for (const s of [-1, 1]) box(s * 0.86 - 0.04, s * 0.86 + 0.04, 0, 0.41, 0.14, 0.5, M.oak, 24);
  box(-2.5, -0.1, 0.38, 0.44, 3.45, 3.85, M.oak, 20);
  for (const x of [-2.3, -0.36]) box(x, x + 0.07, 0, 0.38, 3.48, 3.82, M.oak, 20);
  box(-2.5, -2.44, 0, 0.94, 2.05, 2.75, M.oak, 24);
  box(-1.86, -1.8, 0, 0.94, 2.05, 2.75, M.oak, 24);
  box(-2.52, -1.78, 0.94, 0.985, 2.0, 2.8, M.oak, 30);
  box(-2.4, -1.9, 0.985, 1.012, 2.2, 2.56, M.paper, 60);
  // Lamps: a slim tube before the picture wall, a lantern by the door
  box(LAMP.x[0], LAMP.x[1], LAMP.y - 0.02, LAMP.y + 0.02, LAMP.z - 0.02, LAMP.z + 0.02, M.lamp, 12);
  for (const x of LAMP.x) box(x - 0.006, x + 0.006, LAMP.y + 0.02, roofAt(x), LAMP.z - 0.006, LAMP.z + 0.006, M.bronze, 12);
  const [lx, ly, lz] = LANTERN;
  box(lx - 0.045, lx + 0.045, ly - 0.09, ly + 0.09, lz - 0.045, lz + 0.045, M.lamp, 12);
  box(lx - 0.055, lx + 0.055, ly + 0.09, ly + 0.11, lz - 0.16, lz + 0.055, M.bronze, 12);
  // Mooring posts
  for (const [px, pz] of [[-0.02, 11.3], [-0.02, 13.7], [2.42, 13.7]]) box(px - 0.09, px + 0.09, -0.66, -0.2, pz - 0.09, pz + 0.09, M.oak, 12);
  return out;
})();

function bump(x: number, z: number) { return Math.sin(x * 0.61 + 1.3) * Math.sin(z * 0.53 - 0.7) * 0.5 + Math.sin(x * 1.37 - z * 0.9 + 2.1) * 0.24 + Math.sin(x * 0.4 + z * 1.71) * 0.2; }
/** Height of the island in its own frame (so relative to the floor). */
export function islandHeight(x: number, z: number): number {
  const a = Math.atan2(x, z);
  const shore = 9.6 + 1.0 * Math.sin(a * 2 + 0.6) + 0.7 * Math.sin(a * 3 + 2.2) + 0.45 * Math.sin(a * 7 + 0.4);
  const r = Math.hypot(x, z - 0.6) / shore; // 1 at the waterline
  const k = Math.min(Math.max((r - 0.62) / 0.75, 0), 1);
  const fall = k * k * (3 - 2 * k);
  // Level around the house and along the path, lumpy elsewhere
  const house = Math.max(Math.abs(x) - 3.6, Math.abs(z) - 5, 0);
  const path = Math.max(Math.abs(x - 1.2) - 1.3, 0);
  const calm = Math.min(1, Math.min(house, z > 0 ? path : 9) / 2.2);
  return -0.52 + bump(x, z) * 0.34 * calm * (1 - fall * 0.5) - fall * 2.6;
}

/** Trees as the bake sees them: trunk foot, crown centre height, crown radius, kind for the planting. */
export const ISLAND_TREES: Array<{ x: number; z: number; crown: number; r: number; kind: number; s: number }> = [
  { x: -5.8, z: -4.6, crown: 5.4, r: 2.1, kind: 4, s: 0.82 },
  { x: -7.2, z: -1.6, crown: 4.4, r: 1.7, kind: 4, s: 0.66 },
  { x: 6.2, z: -3.4, crown: 5.8, r: 2.3, kind: 4, s: 0.9 },
];

export const toWorld = (x: number, z: number): [number, number] => {
  const c = Math.cos(ISLAND.turn), s = Math.sin(ISLAND.turn);
  return [ISLAND.x + x * c + z * s, ISLAND.z - x * s + z * c];
};
export const toLocal = (wx: number, wz: number): [number, number] => {
  const c = Math.cos(ISLAND.turn), s = Math.sin(ISLAND.turn), dx = wx - ISLAND.x, dz = wz - ISLAND.z;
  return [dx * c - dz * s, dx * s + dz * c];
};

/** Where one can stand: height above the floor, or null. */
export function pavilionFloor(wx: number, wz: number, pad = 0): number | null {
  if (Math.hypot(wx - ISLAND.x, wz - ISLAND.z) > 17) return null;
  const [x, z] = toLocal(wx, wz), p = pad * 0.8;
  const inside = (x0: number, x1: number, z0: number, z1: number) => x > x0 && x < x1 && z > z0 && z < z1;
  if (inside(-1.1 - p, 1.1 + p, 0.1 - p * 0.6, 0.54 + p * 0.6)) return null; // bench
  if (inside(-2.6 - p, -1.7 + p, 1.95 - p, 2.85 + p)) return null; // guest book
  if (inside(-2.5 - p, -0.1 + p, 3.3, 3.85 + p * 0.6)) return null;
  if (inside(-2.9 + p, 2.9 - p, -3.9 + p, 3.1 - p)) return 0;
  if (inside(DOOR.x[0] + p * 0.35, DOOR.x[1] - p * 0.35, 2.5, 4.05)) return 0;
  if (inside(-3.4, 3.4, 3.36 + p, 4.9)) return Math.abs(Math.abs(x) - 3.3) < 0.1 + p && z > 4.4 - p ? null : 0;
  if (inside(-3.3 - p, 3.3 + p, -4.3 - p, 3.5 + p)) return null; // walls
  if (inside(-0.5, 2.9, 4.8, 5.4)) return -0.2;
  if (inside(-0.5, 2.9, 5.3, 5.9)) return -0.36;
  if (inside(-0.3 + p * 0.5, 2.7 - p * 0.5, 10.6, 14.1 - p * 0.5)) return -0.66;
  for (const s of PATH) if (inside(s.x0, s.x1, s.z0 - 0.06, s.z1 + 0.06)) return s.top;
  for (const t of ISLAND_TREES) if (Math.hypot(x - t.x, z - t.z) < 0.3 + p) return null;
  for (const [px, pz] of [[-0.02, 11.3], [-0.02, 13.7], [2.42, 13.7]]) if (Math.hypot(x - px, z - pz) < 0.11 + p * 0.4) return null;
  const h = islandHeight(x, z);
  if (h < -0.98) return null; // wet feet
  if (inside(-3.55, 3.55, -4.5, 4.9)) return 0;
  return h;
}

/** Benches to sit on, in the shape the museum's own ones have. */
export const PAVILION_BENCHES = [toWorld(0, 0.32), toWorld(-1.3, 3.65)].map(([x, z]) => ({ x, y: ISLAND.floorY, z }));
/** The open guest book. */
export const GUEST_BOOK = { x: -2.15, y: 1.0, z: 2.38 } as const;

/** Where the boat ties up, and where its rower steps ashore. */
export const MOORING = { boat: toWorld(3.75, 12.6), yaw: ISLAND.turn + Math.PI, step: toWorld(1.3, 12.3), reach: 6.5 } as const;
