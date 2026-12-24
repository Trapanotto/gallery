/**
 * The cabinet beside the lift: a small room in which visitors hang their own choice of eight.
 * Own frame: x 0..8 from west to east, y up from the floor, z 0..7 from the far wall to the door.
 * No three.js here: the bake (tools/bake/cabinet.mjs), the navigation and the mesh share the numbers.
 */
export const CABINET = { x: 0.3, y: -9, z: 10.2, w: 8, d: 7, h: 3.7 } as const;
/** Opening towards the storage, in the south wall, 0.4 m deep. */
export const DOOR = { x0: 6.1, x1: 7.5, h: 2.35, deep: 0.4 } as const;
/** The laylight: a luminous ceiling in a shaft. */
export const LAYLIGHT = { x0: 2.3, x1: 5.7, z0: 2.2, z1: 4.8, y: 4.05 } as const;
export const HUNG = { size: 1.3, y: 1.62 } as const;

/** Places on the walls, in the order one walks them from the door; n points into the room. */
export const PLACES: Array<{ x: number; z: number; n: [number, number] }> = [
  { x: 8, z: 4.9, n: [-1, 0] }, { x: 8, z: 2.1, n: [-1, 0] },
  { x: 6.5, z: 0, n: [0, 1] }, { x: 4.0, z: 0, n: [0, 1] }, { x: 1.5, z: 0, n: [0, 1] },
  { x: 0, z: 2.1, n: [1, 0] }, { x: 0, z: 4.9, n: [1, 0] },
  { x: 1.75, z: 7, n: [0, -1] },
];
/** One spot on the track for each place, and where it points. */
export const SPOTS = PLACES.map(({ x, z, n }) => ({
  at: [x + n[0] * 1.35, 3.46, z + n[1] * 1.35] as [number, number, number],
  to: [x, HUNG.y - 0.05, z] as [number, number, number],
}));

export const CSURF = { oak: 0, wall: 1, white: 2, lamp: 3, timber: 4, brass: 5, cloth: 6 } as const;
export interface CabinetBrush { x: [number, number]; z: [number, number]; y: [number, number, number, number]; mat: number; density?: number; color: number; ghost?: boolean }

export const CABINET_BRUSHES: CabinetBrush[] = (() => {
  const out: CabinetBrush[] = [], S = CSURF, { w: W, d: D, h: H } = CABINET, L = LAYLIGHT, T = 0.1;
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: number, density?: number, color = 0xffffff, ghost?: boolean) =>
    out.push({ x: [x0, x1], z: [z0, z1], y: [y0, y0, y1, y1], mat, color, density, ghost });
  box(-T, W + T, -0.2, 0, -T, D + DOOR.deep, S.oak, 14);
  box(-T, 0, 0, H, -T, D + T, S.wall, 11);
  box(W, W + T, 0, H, -T, D + T, S.wall, 11);
  box(0, W, 0, H, -T, 0, S.wall, 11);
  box(0, DOOR.x0, 0, H, D, D + T, S.wall, 11);
  box(DOOR.x1, W, 0, H, D, D + T, S.wall, 11);
  box(DOOR.x0, DOOR.x1, DOOR.h, H, D, D + T, S.wall, 11);
  // Ceiling round the shaft of the laylight
  box(-T, L.x0, H, H + T, -T, D + T, S.white, 8);
  box(L.x1, W + T, H, H + T, -T, D + T, S.white, 8);
  box(L.x0, L.x1, H, H + T, -T, L.z0, S.white, 8);
  box(L.x0, L.x1, H, H + T, L.z1, D + T, S.white, 8);
  box(L.x0 - T, L.x0, H + T, L.y + 0.2, L.z0 - T, L.z1 + T, S.white, 14);
  box(L.x1, L.x1 + T, H + T, L.y + 0.2, L.z0 - T, L.z1 + T, S.white, 14);
  box(L.x0, L.x1, H + T, L.y + 0.2, L.z0 - T, L.z0, S.white, 14);
  box(L.x0, L.x1, H + T, L.y + 0.2, L.z1, L.z1 + T, S.white, 14);
  box(L.x0, L.x1, L.y, L.y + 0.05, L.z0, L.z1, S.lamp, 3);
  for (const x of [1, 2, 3]) box(L.x0 + (x * (L.x1 - L.x0)) / 4 - 0.02, L.x0 + (x * (L.x1 - L.x0)) / 4 + 0.02, L.y - 0.07, L.y, L.z0, L.z1, S.brass, 8);
  for (const z of [1, 2]) box(L.x0, L.x1, L.y - 0.07, L.y, L.z0 + (z * (L.z1 - L.z0)) / 3 - 0.02, L.z0 + (z * (L.z1 - L.z0)) / 3 + 0.02, S.brass, 8);
  // Skirting and picture rail
  for (const [y0, y1, t, mat] of [[0, 0.16, 0.022, S.timber], [3.12, 3.15, 0.03, S.brass]]) {
    box(0, t, y0, y1, 0, D, mat, 9); box(W - t, W, y0, y1, 0, D, mat, 9); box(t, W - t, y0, y1, 0, t, mat, 9);
    box(t, y0 ? W - t : DOOR.x0 - 0.09, y0, y1, D - t, D, mat, 9);
    if (!y0) box(DOOR.x1 + 0.09, W - t, y0, y1, D - t, D, mat, 9);
  }
  // Timber lining of the passage, standing a little proud on both sides
  for (const [a, b] of [[DOOR.x0 - 0.09, DOOR.x0], [DOOR.x1, DOOR.x1 + 0.09]]) box(a, b, 0, DOOR.h + 0.09, D - 0.03, D + DOOR.deep + 0.03, S.timber, 14);
  box(DOOR.x0, DOOR.x1, DOOR.h, DOOR.h + 0.09, D - 0.03, D + DOOR.deep + 0.03, S.timber, 14);
  // Track with the spots
  for (const [a, b, c, d] of [[1.35, 6.65, 1.335, 1.365], [1.35, 6.65, 5.635, 5.665]]) box(a, b, H - 0.03, H, c, d, S.timber, 6);
  for (const x of [1.35, 6.65]) box(x - 0.015, x + 0.015, H - 0.03, H, 1.365, 5.635, S.timber, 6);
  // Console by the door for the wall colours and the list of works
  box(3.5, 5.3, 0.80, 0.85, D - 0.42, D - 0.03, S.timber, 18);
  for (const x of [3.6, 5.14]) box(x, x + 0.06, 0, 0.80, D - 0.38, D - 0.1, S.timber, 14);
  // The upholstered bench, drawn by the mesh
  box(3.0, 5.0, 0.12, 0.44, 3.05, 3.95, S.cloth, 1, 0xffffff, true);
  return out;
})();

/** Standing height in the cabinet or its passage, in the frame of the room; null inside something. */
export function cabinetFloor(wx: number, wz: number, pad = 0): number | null {
  const x = wx - CABINET.x, z = wz - CABINET.z, { w, d } = CABINET;
  if (z > d - pad - 0.03) return x > DOOR.x0 + pad && x < DOOR.x1 - pad && z < d + DOOR.deep + 1 ? CABINET.y : null;
  if (x < pad + 0.05 || x > w - pad - 0.05 || z < pad + 0.05) return null;
  if (x > 3.0 - pad && x < 5.0 + pad && z > 3.05 - pad && z < 3.95 + pad) return null;
  if (x > 3.5 - pad && x < 5.3 + pad && z > d - 0.42 - pad) return null;
  return CABINET.y;
}
export const inCabinet = (wx: number, wz: number) => wz < CABINET.z + CABINET.d + 0.2 && wx > CABINET.x - 0.2 && wx < CABINET.x + CABINET.w + 0.2;
export const cabinetAt = (x: number, z: number): [number, number, number] => [CABINET.x + x, CABINET.y, CABINET.z + z];
/** Light in the open room: a coarse grid, six directions. */
export const CGRID = { nx: 17, ny: 8, nz: 15 } as const;
