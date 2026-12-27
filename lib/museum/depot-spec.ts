import { CABINET, DOOR, cabinetFloor } from './cabinet-spec.ts';

/**
 * The open storage under the entrance hall and the conservation studio at its far end.
 * Own frame: x from the studio (0) to the lift (22), y up from the floor, z across. No three.js
 * here: the bake (tools/bake/depot.mjs), the navigation and the mesh all read the same numbers.
 */
export const DEPOT = { x: -13.7, y: -9, z: 17.6, w: 22, d: 11, h: 4.2 } as const;
export const isBelow = (y: number) => y < -5;

export const SURF = { concrete: 0, resin: 1, steel: 2, dark: 3, wood: 4, lamp: 5, ply: 6, card: 7, wall: 8, drawer: 9, slab: 10 } as const;
export interface DepotBrush { x: [number, number]; z: [number, number]; y: [number, number, number, number]; mat: number; density?: number; color: number; ghost?: boolean }

/** Light strips hanging along x; group 0 lights the storage, group 1 the studio. */
export const STRIPS: Array<{ x0: number; x1: number; y: number; z: number; group: 0 | 1 }> = [
  ...[8.6, 11.3, 14.0, 16.7, 19.4].map((x0) => ({ x0, x1: x0 + 1.8, y: 3.86, z: 5.35, group: 0 as const })),
  ...[8.9, 12.6, 16.3].map((x0) => ({ x0, x1: x0 + 1.8, y: 3.5, z: 9.35, group: 0 as const })),
  ...[3.3, 7.7].flatMap((z) => [0.9, 4.0].map((x0) => ({ x0, x1: x0 + 2.2, y: 3.5, z, group: 1 as const }))),
];

/** Sliding racks: grids across the hall, each pulled out into the aisle along z. */
export const RACK = { count: 14, x: (i: number) => 8.25 + i * 0.66, z0: 0.3, z1: 3.7, y0: 0.2, y1: 3.35, out: 2.75 } as const;
export const EASEL = { x: 0.95, y: 1.62, z: 5.2, size: 1.5, lean: 0.1 } as const;
export const LIFT = { z: 5.8, w: 1.3, h: 2.25 } as const;
/** The same lift in the entrance hall. */
export const LIFT_ABOVE = { x: 8.32, y: 0, z: 23.4 } as const;
export const PARTITION = 7.3;
const OPENING = [3.95, 6.45] as const;
/** The way into the cabinet, in the north wall. */
export const CABINET_DOOR = [CABINET.x + DOOR.x0 - DEPOT.x, CABINET.x + DOOR.x1 - DEPOT.x] as const;

const seeded = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

export const DEPOT_BRUSHES: DepotBrush[] = (() => {
  const out: DepotBrush[] = [];
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: number, color = 0xffffff, density?: number) =>
    out.push({ x: [x0, x1], z: [z0, z1], y: [y0, y0, y1, y1], mat, color, density });
  /** Shades the bake but is drawn by something else. */
  const ghost = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
    out.push({ x: [x0, x1], z: [z0, z1], y: [y0, y0, y1, y1], mat: SURF.dark, color: 0x555555, ghost: true });
  const S = SURF, { w: W, d: D, h: H } = DEPOT;
  // Shell
  box(-0.3, W + 0.3, -0.3, 0, -0.3, D + 0.3, S.resin, 0xffffff, 9);
  box(-0.3, W + 0.3, H, H + 0.3, -0.3, D + 0.3, S.concrete, 0xd8d6d0, 6);
  box(-0.3, 0, 0, H, -0.3, D + 0.3, S.wall, 0xf2efe8, 12);
  box(W, W + 0.3, 0, H, -0.3, D + 0.3, S.concrete, 0xffffff, 10);
  box(0, CABINET_DOOR[0], 0, H, -0.3, 0, S.concrete, 0xffffff, 6);
  box(CABINET_DOOR[1], W, 0, H, -0.3, 0, S.concrete, 0xffffff, 12);
  box(CABINET_DOOR[0], CABINET_DOOR[1], DOOR.h, H, -0.3, 0, S.concrete, 0xffffff, 10);
  box(0, W, 0, H, D, D + 0.3, S.concrete, 0xffffff, 6);
  for (const x of [PARTITION, 14.9]) {
    box(x - 0.2, x + 0.2, 0, H, 7.0, 7.4, S.concrete, 0xffffff, 10);
    box(x - 0.17, x + 0.17, 3.95, H, 0, D, S.concrete, 0xffffff, 8);
  }
  // Glass wall of the studio: steel bars, the panes are drawn apart
  const p = PARTITION, bar = (z: number) => box(p - 0.03, p + 0.03, 0, 3.95, z - 0.025, z + 0.025, S.dark, 0x2b2d30, 10);
  for (const z of [0.025, 1.3, 2.62, OPENING[0], OPENING[1], 8.6, 9.8, D - 0.025]) bar(z);
  for (const y of [0.02, 2.5]) for (const [a, b] of [[0.05, OPENING[0] - 0.025], [OPENING[1] + 0.025, D - 0.05]]) box(p - 0.028, p + 0.028, y, y + 0.05, a, b, S.dark, 0x2b2d30, 8);
  box(p - 0.03, p + 0.03, 2.5, 2.55, OPENING[0] + 0.025, OPENING[1] - 0.025, S.dark, 0x2b2d30, 8);
  // Services under the ceiling
  box(0.6, 21.4, 3.5, 3.86, 7.45, 7.95, S.steel, 0xb9bcbd, 7);
  box(9.6, 10.1, 3.6, 3.82, 7.95, 10.98, S.steel, 0xb9bcbd, 7);
  box(8.0, W, 3.93, 3.99, 6.35, 6.65, S.steel, 0x8f9394, 7);
  for (const x of [2.4, 5.4, 9, 12.2, 17.6, 20.6]) for (const z of [7.44, 7.96]) box(x - 0.012, x + 0.012, 3.5, H, z - 0.012, z + 0.012, S.dark, 0x3a3c3e, 6);
  for (const s of STRIPS) {
    box(s.x0, s.x1, s.y, s.y + 0.07, s.z - 0.09, s.z + 0.09, S.dark, 0xd9dad8, 8);
    box(s.x0 + 0.02, s.x1 - 0.02, s.y - 0.008, s.y, s.z - 0.07, s.z + 0.07, S.lamp, 0xffffff, 4);
  }
  // Racks: posts and beams that carry them, the grids themselves are drawn moving
  const r0 = RACK.x(0) - 0.33, r1 = RACK.x(RACK.count - 1) + 0.33;
  for (const z of [0.12, 3.86]) {
    box(r0, r1, 3.5, 3.62, z - 0.05, z + 0.05, S.steel, 0xe4e2da, 8);
    for (const x of [r0, (r0 + r1) / 2, r1]) box(x - 0.04, x + 0.04, 0, 3.5, z - 0.04, z + 0.04, S.steel, 0xe4e2da, 10);
  }
  box(r0, r1, 3.5, 3.62, 6.5, 6.6, S.steel, 0xe4e2da, 8);
  for (const x of [r0, r1]) box(x - 0.04, x + 0.04, 3.62, H, 6.51, 6.59, S.steel, 0xe4e2da, 8);
  for (let i = 0; i < RACK.count; i++) {
    const x = RACK.x(i);
    box(x - 0.03, x + 0.03, 3.42, 3.5, 0.1, 6.58, S.steel, 0xe4e2da, 5);
    ghost(x - 0.02, x + 0.02, RACK.y0, RACK.y1, RACK.z0, RACK.z1);
  }

  // Heavy shelves along the south wall, filled
  const rnd = seeded(4711);
  const bays = [8.2, 10.95, 13.7, 16.45, 19.2], levels = [0.14, 0.95, 1.76, 2.57];
  for (const x of bays) for (const z of [10.02, 10.9]) box(x - 0.035, x + 0.035, 0, 3.2, z - 0.035, z + 0.035, S.steel, 0x3f5c66, 8);
  for (let b = 0; b < bays.length - 1; b++) for (const y of levels) {
    const x0 = bays[b] + 0.035, x1 = bays[b + 1] - 0.035;
    box(x0, x1, y - 0.05, y, 10.0, 10.92, S.ply, 0xffffff, 8);
    box(x0, x1, y - 0.14, y - 0.05, 9.98, 10.02, S.steel, 0xb8602f, 7);
    const tall = y > 2.5 ? 0.62 : 0.6;
    let x = x0 + 0.06 + rnd() * 0.15;
    const kind = (b * 3 + levels.indexOf(y) * 2) % 5;
    while (x < x1 - 0.32) {
      const depth = rnd() * 0.12;
      if (kind === 0 || kind === 3) { // archive boxes, stacked
        const w = 0.36, n = 1 + Math.floor(rnd() * 2.6), tone = [0x7f8a86, 0x6f7c84, 0x8f8a7c, 0x59676d][Math.floor(rnd() * 4)];
        if (x + w > x1) break;
        for (let k = 0; k < n; k++) box(x, x + w, y + k * 0.185, y + k * 0.185 + 0.178, 10.06 + depth * 0.4, 10.62, S.card, tone, 9);
        x += w + 0.03 + (rnd() < 0.2 ? 0.3 : 0);
      } else if (kind === 1 || kind === 4) { // crates
        const w = Math.min(0.55 + rnd() * 0.8, x1 - x - 0.03), h = 0.3 + rnd() * (tall - 0.32);
        if (w < 0.4) break;
        box(x, x + w, y + 0.05, y + h, 10.04 + depth, 10.86, S.ply, [0xffffff, 0xf0dcb8, 0xb9c7d0][Math.floor(rnd() * 3)], 9);
        for (const s of [0.06, w - 0.12]) box(x + s, x + s + 0.06, y, y + 0.05, 10.06 + depth, 10.84, S.ply, 0xd8c09a, 6);
        x += w + 0.08 + rnd() * 0.16;
      } else break; // left to busts and rolls
    }
  }
  // Plan chests in front of the shelves
  for (const [x0, x1] of [[9.4, 10.75], [10.78, 12.13]]) {
    box(x0, x1, 0.06, 0.92, 7.95, 8.85, S.drawer, 0x44565c, 12);
    box(x0 - 0.01, x1 + 0.01, 0.92, 0.955, 7.93, 8.87, S.wood, 0xffffff, 14);
    box(x0 + 0.04, x1 - 0.04, 0, 0.06, 8.0, 8.8, S.dark, 0x222426, 6);
  }
  // Crates that came in last, on a pallet and on the floor by the lift
  for (const z of [8.3, 8.72, 9.14]) box(19.7, 21.0, 0, 0.1, z, z + 0.1, S.ply, 0xe0c8a0, 8);
  box(19.7, 21.0, 0.1, 0.125, 8.26, 9.28, S.ply, 0xe0c8a0, 9);
  box(19.78, 20.94, 0.125, 1.12, 8.32, 9.2, S.ply, 0xffffff, 12);
  box(19.95, 20.7, 1.12, 1.52, 8.45, 9.05, S.ply, 0xb9c7d0, 12);
  box(17.75, 18.95, 0.04, 1.5, 0.16, 0.46, S.ply, 0xffffff, 12);
  box(17.95, 19.35, 0.04, 1.15, 0.5, 0.74, S.ply, 0xf0dcb8, 12);
  // Lift: a frame of brushed steel in the end wall, the leaves a little back
  const l = LIFT;
  for (const s of [-1, 1]) box(W - 0.05, W, 0, l.h + 0.14, l.z + s * (l.w / 2 + 0.07) - 0.07, l.z + s * (l.w / 2 + 0.07) + 0.07, S.steel, 0xa9a49a, 12);
  box(W - 0.05, W, l.h, l.h + 0.14, l.z - l.w / 2, l.z + l.w / 2, S.steel, 0xa9a49a, 12);
  for (const s of [0, 1]) box(W - 0.02, W, 0.01, l.h, l.z - l.w / 2 + (s * l.w) / 2 + 0.003, l.z + (s * l.w) / 2 - 0.003, S.steel, 0xc3beb3, 12);
  // Bench by the lift
  box(17.9, 19.5, 0.4, 0.45, 2.1, 2.5, S.wood, 0xffffff, 14);
  for (const x of [18.1, 19.24]) box(x, x + 0.06, 0, 0.4, 2.14, 2.46, S.dark, 0x2b2d30, 10);

  // ---- Studio
  // big table
  box(2.5, 5.0, 0.88, 0.93, 6.75, 7.95, S.wood, 0xffffff, 16);
  for (const x of [2.62, 4.8]) for (const z of [6.87, 7.75]) box(x, x + 0.08, 0, 0.88, z, z + 0.08, S.steel, 0xe4e2da, 10);
  box(2.7, 4.8, 0.3, 0.33, 6.95, 7.75, S.ply, 0xffffff, 8);
  // work bench on the north wall with drawers under it
  box(0.7, 6.5, 0.86, 0.9, 0.02, 0.78, S.slab, 0xe9e6de, 14);
  for (const [a, b] of [[0.75, 1.7], [3.3, 4.2], [5.5, 6.45]]) box(a, b, 0.05, 0.86, 0.05, 0.74, S.drawer, 0xd9d5ca, 10);
  box(0.75, 6.45, 1.55, 1.58, 0.01, 0.28, S.wood, 0xffffff, 12);
  // shelves for pigments on the south wall
  for (let i = 0; i < 6; i++) box(0.6, 6.4, 0.9 + i * 0.36, 0.925 + i * 0.36, 10.76, 10.99, S.wood, 0xffffff, 12);
  for (const x of [0.6, 3.5, 6.36]) box(x, x + 0.03, 0.86, 2.95, 10.76, 10.99, S.wood, 0xffffff, 10);
  box(0.6, 6.4, 0.05, 0.84, 10.4, 10.98, S.drawer, 0xd9d5ca, 10);
  box(0.58, 6.42, 0.84, 0.88, 10.36, 10.99, S.slab, 0xe9e6de, 14);
  // things others draw: easel with its painting, monitor, microscope, trolley
  ghost(0.72, 0.84, 0.85, 2.4, EASEL.z - 0.72, EASEL.z + 0.72);
  ghost(1.9, 2.75, 1.05, 1.52, 0.24, 0.3);
  ghost(1.85, 2.45, 0.05, 0.8, 7.2, 7.6);
  return out;
})();

/** Where one can stand, in world coordinates; `pulled` is the rack that is out, if any. */
export function depotFloor(wx: number, wz: number, pad = 0, pulled = -1): number | null {
  const x = wx - DEPOT.x, z = wz - DEPOT.z;
  const hit = (x0: number, x1: number, z0: number, z1: number) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad;
  if (z < pad) return cabinetFloor(wx, wz, pad);
  if (x < pad || x > DEPOT.w - pad || z > DEPOT.d - pad) return null;
  if (hit(PARTITION - 0.04, PARTITION + 0.04, 0, OPENING[0]) || hit(PARTITION - 0.04, PARTITION + 0.04, OPENING[1], DEPOT.d)) return null;
  if (hit(RACK.x(0) - 0.35, RACK.x(RACK.count - 1) + 0.35, 0, 3.75)) return null;
  if (pulled >= 0 && hit(RACK.x(pulled) - 0.16, RACK.x(pulled) + 0.16, 3.5, RACK.z1 + RACK.out)) return null;
  if (hit(8.1, 19.3, 9.95, 11) || hit(9.38, 12.15, 7.92, 8.88) || hit(19.7, 21.0, 8.26, 9.28) || hit(17.7, 19.4, 0, 0.8) || hit(17.9, 19.5, 2.1, 2.5)) return null;
  if (hit(14.7, 15.1, 7.0, 7.4) || hit(7.1, 7.5, 7.0, 7.4)) return null;
  if (hit(17.50, 18.0, 9.25, 9.95)) return null;
  if (hit(2.5, 5.0, 6.75, 7.95) || hit(0.7, 6.5, 0, 0.78) || hit(0.6, 6.4, 10.36, 11) || hit(0, 1.35, EASEL.z - 0.75, EASEL.z + 0.75) || hit(1.85, 2.45, 7.2, 7.6)) return null;
  return DEPOT.y;
}
export const depotAt = (x: number, z: number): [number, number, number] => [DEPOT.x + x, DEPOT.y, DEPOT.z + z];
/** Light is also known in the open room, for whatever is not part of the bake: a coarse grid, six directions. */
export const GRID = { nx: 45, ny: 10, nz: 23 } as const;
