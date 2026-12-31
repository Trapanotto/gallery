// The building. One description feeds the renderer, the collision code and the offline light baker,
// so lightmap coordinates always match. Metres, y up, north = -z.
import { ROOMS, type Room } from './rooms.ts';
import { cross, normalize, type V3 } from './math.ts';

export const MAT = { plaster: 0, parquet: 1, stone: 2, slate: 3, wood: 4, metal: 5, deck: 6, light: 7, frame: 8 } as const;
export type Mat = (typeof MAT)[keyof typeof MAT];

/** A lightmapped rectangle: origin + s*u + t*v, with (s,t) in 0..1 spanning its chart. */
export interface Face {
  cell: number; o: V3; u: V3; v: V3; n: V3;
  mat: Mat; col: V3; emit: V3 | null;
  holes: [number, number, number, number][];
  /** Texels: x, y, w, h inside the atlas. */
  chart: [number, number, number, number];
}
export interface Painting {
  id: string; room: number; cell: number;
  /** Centre of the canvas, wall normal and edge length. */
  p: V3; n: V3; size: number; wall: Face;
}
export interface Portal { a: number; b: number; min: V3; max: V3 }
export interface Place { model: string; cell: number; p: V3; yaw: number; scale: number }
export interface Label { text: string; p: V3; n: V3; h: number; col: V3; cell: number }
export interface Cell {
  min: V3; max: V3; atlas: number; room: number;
  /** floor, ceiling, -x, +x, -z, +z. Used for the cheap reflections. */
  box: (Face | null)[];
  /** Sunlight is evaluated live here. */
  sun: boolean;
}

export const ATRIUM = 20, TERRACE = 21;
export const EYE = 1.62;
export const SUN: V3 = normalize([-0.72, 0.62, 0.3]);
/** Sunlight as irradiance / pi. */
export const SUN_POWER: V3 = [4.7, 3.95, 2.95];
export const ATLAS_WIDTH = 1024;
const RX = 12, WALL = 0.6, DEPTH = 13, HALF = 11, HEIGHT = 5.2, HALL = 9.5;
const DOOR = 2.6, DOOR_H = 3.4;
export const LAKE = -7;

const hex = (s: string): V3 => [1, 3, 5].map(i => (parseInt(s.slice(i, i + 2), 16) / 255) ** 2.2) as V3;
const STONE: V3 = [0.6, 0.56, 0.48], WHITE: V3 = [0.8, 0.79, 0.76], OAK: V3 = [0.5, 0.31, 0.16], DARK: V3 = [0.045, 0.045, 0.05], BRASS: V3 = [0.62, 0.42, 0.2];
const FLOOR = {
  parquet: [MAT.parquet, [0.36, 0.215, 0.115]], slate: [MAT.slate, [0.075, 0.08, 0.09]], stone: [MAT.stone, STONE],
} as const;

export const faces: Face[] = [];
export const cells: Cell[] = [];
export const paintings: Painting[] = [];
export const portals: Portal[] = [];
export const places: Place[] = [];
export const labels: Label[] = [];
/** Obstacles seen from above: x0, z0, x1, z1. */
export const solids: [number, number, number, number][] = [];
export const pool = { x0: -3.4, z0: -5.2, x1: 3.4, z1: 1.6, y: -0.06 };

function face(cell: number, o: V3, u: V3, v: V3, mat: Mat, col: V3, holes: Face['holes'] = [], emit: V3 | null = null): Face {
  const f: Face = { cell, o, u, v, n: normalize(cross(u, v)), mat, col, emit, holes, chart: [0, 0, 0, 0] };
  faces.push(f);
  return f;
}
type Side = 'x-' | 'x+' | 'y-' | 'y+' | 'z-' | 'z+';
/** Outward faces of a box. */
function box(cell: number, a: V3, b: V3, mat: Mat, col: V3, skip: Side[] = []) {
  const [x0, y0, z0] = a, [x1, y1, z1] = b, dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  const sides: [Side, V3, V3, V3][] = [
    ['x-', [x0, y0, z0], [0, 0, dz], [0, dy, 0]], ['x+', [x1, y0, z1], [0, 0, -dz], [0, dy, 0]],
    ['z-', [x1, y0, z0], [-dx, 0, 0], [0, dy, 0]], ['z+', [x0, y0, z1], [dx, 0, 0], [0, dy, 0]],
    ['y+', [x0, y1, z1], [dx, 0, 0], [0, 0, -dz]], ['y-', [x0, y0, z0], [dx, 0, 0], [0, 0, dz]],
  ];
  for (const [s, o, u, v] of sides) if (!skip.includes(s)) face(cell, o, u, v, mat, col);
}

/** The six inward faces of a cell. Holes are given in world coordinates along the wall and height. */
function shell(cell: number, min: V3, max: V3, look: { wall: V3; wallMat: Mat; floor: [Mat, V3]; ceil: V3 },
  holes: { floor?: number[][]; ceil?: number[][]; xm?: number[][]; xp?: number[][]; zm?: number[][] | null; zp?: number[][] }, noCeiling = false) {
  const [x0, y0, z0] = min, [x1, y1, z1] = max, dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  const flat = (list: number[][] = []): Face['holes'] => list.map(([a, c, b, d]) => [(a! - x0) / dx, (z1 - d!) / dz, (b! - x0) / dx, (z1 - c!) / dz]);
  const under = (list: number[][] = []): Face['holes'] => list.map(([a, c, b, d]) => [(a! - x0) / dx, (c! - z0) / dz, (b! - x0) / dx, (d! - z0) / dz]);
  const side = (list: number[][] = [], from: number, len: number, flip: boolean): Face['holes'] =>
    list.map(([a, c, b, d]) => { const s = (a! - from) / len, e = (b! - from) / len; return [flip ? 1 - e : s, (c! - y0) / dy, flip ? 1 - s : e, (d! - y0) / dy]; });
  return [
    face(cell, [x0, y0, z1], [dx, 0, 0], [0, 0, -dz], look.floor[0], look.floor[1], flat(holes.floor)),
    noCeiling ? null : face(cell, [x0, y1, z0], [dx, 0, 0], [0, 0, dz], MAT.plaster, look.ceil, under(holes.ceil)),
    face(cell, [x0, y0, z1], [0, 0, -dz], [0, dy, 0], look.wallMat, look.wall, side(holes.xm, z0, dz, true)),
    face(cell, [x1, y0, z0], [0, 0, dz], [0, dy, 0], look.wallMat, look.wall, side(holes.xp, z0, dz, false)),
    holes.zm === null ? null : face(cell, [x0, y0, z0], [dx, 0, 0], [0, dy, 0], look.wallMat, look.wall, side(holes.zm, x0, dx, false)),
    face(cell, [x1, y0, z1], [-dx, 0, 0], [0, dy, 0], look.wallMat, look.wall, side(holes.zp, x0, dx, true)),
  ];
}

/** Recess in the ceiling that ends in a luminous panel. */
function skylight(cell: number, x0: number, z0: number, x1: number, z1: number, power: number, depth = 0.7, bars = 0) {
  const y = HEIGHT, dx = x1 - x0, dz = z1 - z0;
  face(cell, [x0, y, z1], [0, 0, -dz], [0, depth, 0], MAT.plaster, WHITE);
  face(cell, [x1, y, z0], [0, 0, dz], [0, depth, 0], MAT.plaster, WHITE);
  face(cell, [x0, y, z0], [dx, 0, 0], [0, depth, 0], MAT.plaster, WHITE);
  face(cell, [x1, y, z1], [-dx, 0, 0], [0, depth, 0], MAT.plaster, WHITE);
  face(cell, [x0, y + depth, z0], [dx, 0, 0], [0, 0, dz], MAT.light, WHITE, [], [power, power * 0.985, power * 0.95]);
  for (let i = 1; i <= bars; i++) {
    const x = x0 + dx * i / (bars + 1), z = z0 + dz * i / (bars + 1);
    box(cell, [x - 0.04, y + depth - 0.16, z0], [x + 0.04, y + depth, z1], MAT.metal, WHITE, ['y+', 'z-', 'z+']);
    box(cell, [x0, y + depth - 0.16, z - 0.04], [x1, y + depth, z + 0.04], MAT.metal, WHITE, ['y+', 'x-', 'x+']);
  }
}

function buildRoom(index: number, room: Room) {
  const slot = index % 10, west = room.wing === 'helvetia', dir = west ? -1 : 1;
  const column = slot < 5 ? slot : 9 - slot, south = slot < 5;
  const near = HALF + WALL + column * (RX + WALL), far = near + RX;
  const x0 = Math.min(dir * near, dir * far), x1 = x0 + RX;
  const z0 = south ? WALL / 2 : -DEPTH, z1 = south ? DEPTH : -WALL / 2;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, end = column === 4;
  const col = hex(room.wall);
  const doorZ = [cz - DOOR / 2, 0, cz + DOOR / 2, DOOR_H], doorX = [cx - DOOR / 2, 0, cx + DOOR / 2, DOOR_H];
  // Walls with a doorway carry two works, full walls three: always ten.
  const inner = [doorZ], outer = end ? [] : [doorZ];
  const wells: number[][] = [];
  const w = (x: number, z: number, hx: number, hz: number) => wells.push([cx + x - hx, cz + z - hz, cx + x + hx, cz + z + hz]);
  if (room.ceiling === 'laylight') w(0, 0, 3.4, 3.6);
  else if (room.ceiling === 'slots') { w(-3, 0, 0.75, 4.6); w(0, 0, 0.75, 4.6); w(3, 0, 0.75, 4.6); }
  else if (room.ceiling === 'coffers') for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) w(i * 3, j * 3.2, 1.05, 1.05);
  else if (room.ceiling === 'quad') for (const i of [-1, 1]) for (const j of [-1, 1]) w(i * 2.3, j * 2.5, 1.5, 1.6);
  else w(0, 0, 0.5, 3.2);
  const shade: V3 = room.ceiling === 'dark' ? [col[0] * 0.8, col[1] * 0.8, col[2] * 0.8] : WHITE;
  const [fm, fc] = FLOOR[room.floor];
  const sides = shell(index, [x0, 0, z0], [x1, HEIGHT, z1], { wall: col, wallMat: MAT.plaster, floor: [fm, [...fc]], ceil: shade }, {
    ceil: wells, xm: west ? outer : inner, xp: west ? inner : outer,
    zm: end && south ? [doorX] : [], zp: end && !south ? [doorX] : [],
  });
  cells[index] = { min: [x0, 0, z0], max: [x1, HEIGHT, z1], atlas: west ? 1 : 2, room: index, box: sides, sun: false };
  const area = wells.reduce((s, a) => s + (a[2]! - a[0]!) * (a[3]! - a[1]!), 0);
  for (const a of wells) skylight(index, a[0]!, a[1]!, a[2]!, a[3]!, room.ceiling === 'dark' ? 3 : Math.min(7.5, 105 / area), room.ceiling === 'laylight' ? 0.9 : 0.6, room.ceiling === 'laylight' ? 2 : 0);

  // Skirting
  const trim: V3 = room.frame === 'white' ? WHITE : DARK, k = 0.025, hgt = 0.11;
  const runs = (list: number[][], a: number, b: number) => list.length ? [[a, list[0]![0]!], [list[0]![2]!, b]] : [[a, b]];
  for (const [a, b] of runs(west ? outer : inner, z0, z1)) box(index, [x0, 0, a!], [x0 + k, hgt, b!], MAT.metal, trim, ['x-', 'y-', 'z-', 'z+']);
  for (const [a, b] of runs(west ? inner : outer, z0, z1)) box(index, [x1 - k, 0, a!], [x1, hgt, b!], MAT.metal, trim, ['x+', 'y-', 'z-', 'z+']);
  for (const [a, b] of runs(end && south ? [doorX] : [], x0, x1)) box(index, [a!, 0, z0], [b!, hgt, z0 + k], MAT.metal, trim, ['z-', 'y-', 'x-', 'x+']);
  for (const [a, b] of runs(end && !south ? [doorX] : [], x0, x1)) box(index, [a!, 0, z1 - k], [b!, hgt, z1], MAT.metal, trim, ['z+', 'y-', 'x-', 'x+']);

  // Works, clockwise from the entrance door
  let n = 0;
  const hang = (wall: Face, x: number, z: number, size: number) => {
    const y = 0.92 + size / 2;
    paintings.push({ id: `${index}-${n++}`, room: index, cell: index, p: [x + wall.n[0] * 0.055, y, z + wall.n[2] * 0.055], n: wall.n, size, wall });
  };
  const flank = (DOOR / 2 + DEPTH / 2) / 2 - 0.05, flankX = (DOOR / 2 + RX / 2) / 2;
  const xWall = (wall: Face, x: number, door: boolean) => {
    const s = wall.n[0];
    if (door) for (const d of [-1, 1]) hang(wall, x, cz + d * s * flank, 2.15);
    else for (const d of [-1, 0, 1]) hang(wall, x, cz + d * s * 3.85, d ? 2 : 2.4);
  };
  const zWall = (wall: Face, z: number, door: boolean) => {
    const s = -wall.n[2];
    if (door) for (const d of [-1, 1]) hang(wall, cx + d * s * flankX, z, 2.15);
    else for (const d of [-1, 0, 1]) hang(wall, cx + d * s * 3.7, z, d ? 2 : 2.4);
  };
  xWall(sides[west ? 3 : 2]!, west ? x1 : x0, true);
  zWall(sides[4]!, z0, end && south);
  xWall(sides[west ? 2 : 3]!, west ? x0 : x1, !end);
  zWall(sides[5]!, z1, end && !south);

  // Centre piece or benches
  if (room.model) {
    const r = 0.65, h = room.model === 'fern' || room.model === 'calathea' ? 0.32 : room.model === 'wc' ? 0.25 : 0.72;
    box(index, [cx - r, 0, cz - r], [cx + r, h, cz + r], MAT.plaster, room.ceiling === 'dark' ? DARK : WHITE, ['y-']);
    places.push({ model: room.model, cell: index, p: [cx, h, cz], yaw: dir * -Math.PI / 2, scale: room.model === 'wc' ? 0.8 : 1 });
    solids.push([cx - r, cz - r, cx + r, cz + r]);
  } else for (const d of [-1, 1]) bench(index, cx, cz + d * 1.1, 1.3, 0.32);
}

function bench(cell: number, x: number, z: number, hx: number, hz: number) {
  box(cell, [x - hx, 0.36, z - hz], [x + hx, 0.45, z + hz], MAT.wood, OAK);
  for (const s of [-1, 1]) box(cell, [x + s * (Math.max(hx, hz) === hx ? hx - 0.3 : 0) - 0.04, 0, z - hz + 0.05], [x + s * (hx - 0.3) + 0.04, 0.36, z + hz - 0.05], MAT.metal, DARK, ['y+', 'y-']);
  solids.push([x - hx, z - hz, x + hx, z + hz]);
}

function doorway(a: number, b: number, min: V3, max: V3, alongX: boolean) {
  portals.push({ a, b, min, max });
  const [x0, , z0] = min, [x1, y1, z1] = max, dx = x1 - x0, dz = z1 - z0, col: V3 = [0.1, 0.085, 0.07];
  if (alongX) { // passage runs east-west
    face(a, [x0, 0, z0], [dx, 0, 0], [0, y1, 0], MAT.metal, col);
    face(a, [x1, 0, z1], [-dx, 0, 0], [0, y1, 0], MAT.metal, col);
  } else {
    face(a, [x0, 0, z1], [0, 0, -dz], [0, y1, 0], MAT.metal, col);
    face(a, [x1, 0, z0], [0, 0, dz], [0, y1, 0], MAT.metal, col);
  }
  face(a, [x0, y1, z0], [dx, 0, 0], [0, 0, dz], MAT.metal, col);
  face(a, [x0, 0, z1], [dx, 0, 0], [0, 0, -dz], MAT.metal, [0.2, 0.17, 0.14]);
}

function buildAtrium() {
  const c = ATRIUM, zc = (DEPTH + WALL / 2) / 2;
  const doors = [-zc, zc].map(z => [z - DOOR / 2, 0, z + DOOR / 2, DOOR_H]);
  const sides = shell(c, [-HALF, 0, -DEPTH], [HALF, HALL, DEPTH], { wall: STONE, wallMat: MAT.stone, floor: [MAT.stone, STONE], ceil: WHITE },
    { floor: [[pool.x0, pool.z0, pool.x1, pool.z1]], xm: doors, xp: doors, zm: null }, true);
  cells[c] = { min: [-HALF, 0, -DEPTH], max: [HALF, HALL, DEPTH], atlas: 0, room: -1, box: sides, sun: true };
  // Pool: dark basin and a flush metal rim
  const { x0, z0, x1, z1 } = pool, d = 0.45;
  face(c, [x0, -d, z1], [x1 - x0, 0, 0], [0, 0, z0 - z1], MAT.slate, [0.05, 0.07, 0.075]);
  face(c, [x0, -d, z1], [0, 0, z0 - z1], [0, d, 0], MAT.slate, [0.07, 0.08, 0.085]);
  face(c, [x1, -d, z0], [0, 0, z1 - z0], [0, d, 0], MAT.slate, [0.07, 0.08, 0.085]);
  face(c, [x0, -d, z0], [x1 - x0, 0, 0], [0, d, 0], MAT.slate, [0.07, 0.08, 0.085]);
  face(c, [x1, -d, z1], [x0 - x1, 0, 0], [0, d, 0], MAT.slate, [0.07, 0.08, 0.085]);
  const r = 0.16;
  box(c, [x0 - r, 0, z0 - r], [x1 + r, 0.05, z0], MAT.metal, DARK, ['y-']); box(c, [x0 - r, 0, z1], [x1 + r, 0.05, z1 + r], MAT.metal, DARK, ['y-']);
  box(c, [x0 - r, 0, z0], [x0, 0.05, z1], MAT.metal, DARK, ['y-', 'z-', 'z+']); box(c, [x1, 0, z0], [x1 + r, 0.05, z1], MAT.metal, DARK, ['y-', 'z-', 'z+']);
  solids.push([x0 - r, z0 - r, x1 + r, z1 + r]);
  // Island for the tree
  const m = (z0 + z1) / 2;
  box(c, [-0.8, -d, m - 0.8], [0.8, 0.1, m + 0.8], MAT.slate, [0.09, 0.085, 0.08], ['y-']);
  places.push({ model: 'tree', cell: c, p: [0, 0.08, m], yaw: 0.6, scale: 1.18 });
  // Timber roof beams with glass between them
  for (let i = 0; i <= 8; i++) {
    const z = -DEPTH + 0.14 + i * (2 * DEPTH - 0.28) / 8;
    box(c, [-HALF, HALL - 0.75, z - 0.13], [HALF, HALL, z + 0.13], MAT.wood, OAK, ['x-', 'x+']);
  }
  for (const x of [-7.3, -3.65, 0, 3.65, 7.3]) box(c, [x - 0.05, HALL - 0.06, -DEPTH], [x + 0.05, HALL + 0.06, DEPTH], MAT.metal, DARK, ['z-', 'z+']);
  // Oak fins above the doorways
  for (const s of [-1, 1]) {
    for (let i = 0; i < 19; i++) {
      const z = -DEPTH + 1 + i * (2 * DEPTH - 2) / 18, a = s * HALF, b = s * (HALF - 0.38);
      box(c, [Math.min(a, b), 4.7, z - 0.06], [Math.max(a, b), HALL - 0.75, z + 0.06], MAT.wood, OAK, s < 0 ? ['x-', 'y+'] : ['x+', 'y+']);
    }
  }
  // Lake facade: slender steel, the middle bay open
  const z = -DEPTH;
  const post = (x: number, y0: number, y1: number) => box(c, [x - 0.05, y0, z - 0.14], [x + 0.05, y1, z + 0.04], MAT.metal, DARK, ['y+', 'y-']);
  for (const x of [-10.95, -7.7, -4.6, -1.5, 1.5, 4.6, 7.7, 10.95]) { post(x, 0, HALL); solids.push([x - 0.06, z - 0.3, x + 0.06, z + 0.1]); }
  box(c, [-HALF, 3.35, z - 0.14], [HALF, 3.45, z + 0.04], MAT.metal, DARK, ['x-', 'x+']);
  box(c, [-HALF, HALL - 0.1, z - 0.3], [HALF, HALL + 0.25, z], MAT.metal, DARK, ['x-', 'x+']);
  solids.push([-HALF, z - 0.3, -1.5, z + 0.12], [1.5, z - 0.3, HALF, z + 0.12]);
  portals.push({ a: ATRIUM, b: TERRACE, min: [-HALF, 0, z - WALL], max: [HALF, HALL, z] });
  // Entrance doors in the south wall and benches facing the lake
  for (const s of [-1, 1]) box(c, [s < 0 ? -1.24 : 0.02, 0, DEPTH - 0.05], [s < 0 ? -0.02 : 1.24, 3.1, DEPTH], MAT.wood, [0.3, 0.17, 0.085], ['z+', 'y-']);
  for (const s of [-1, 1]) box(c, [s * 0.14 - 0.02, 0.8, DEPTH - 0.12], [s * 0.14 + 0.02, 2.2, DEPTH - 0.08], MAT.metal, BRASS);
  for (const s of [-1, 1]) bench(c, s * 6.6, -9.9, 1.5, 0.34);

  for (const wing of [0, 10]) {
    const s = wing ? 1 : -1, a = s * HALF, b = s * (HALF + WALL);
    for (const [slot, zz] of [[0, zc], [9, -zc]] as const)
      doorway(c, wing + slot, [Math.min(a, b), 0, zz - DOOR / 2], [Math.max(a, b), DOOR_H, zz + DOOR / 2], true);
    for (let i = 0; i < 4; i++) for (const [p, q, zz] of [[i, i + 1, zc], [9 - i, 8 - i, -zc]] as const) {
      const n = s * (HALF + WALL + (i + 1) * (RX + WALL)), e = n - s * WALL;
      doorway(wing + p, wing + q, [Math.min(n, e), 0, zz - DOOR / 2], [Math.max(n, e), DOOR_H, zz + DOOR / 2], true);
    }
    const mid = s * (HALF + WALL + 4 * (RX + WALL) + RX / 2);
    doorway(wing + 4, wing + 5, [mid - DOOR / 2, 0, -WALL / 2], [mid + DOOR / 2, DOOR_H, WALL / 2], false);
  }
}

function buildTerrace() {
  const c = TERRACE, x = 15, z0 = -22, z1 = -DEPTH - 0.3, out = 74.6, h = 6.4;
  const floor = face(c, [-x, 0, z1 + 0.3], [2 * x, 0, 0], [0, 0, z0 - z1 - 0.3], MAT.deck, [0.33, 0.235, 0.16]);
  cells[c] = { min: [-x, 0, z0], max: [x, HALL, z1], atlas: 0, room: -1, box: [floor, null, null, null, null, null], sun: true };
  box(c, [-x, -0.35, z0 - 0.06], [x, 0.02, z0], MAT.metal, DARK, ['y-']);
  // Facade of both wings and the hall above them
  for (const s of [-1, 1]) {
    const a = s < 0 ? out * s : HALF, b = s < 0 ? -HALF : out;
    face(c, [b, -6, z1], [a - b, 0, 0], [0, h + 6, 0], MAT.stone, STONE);
  }
  // Glass balustrade
  const rail = (a: V3, b: V3) => box(c, a, b, MAT.metal, BRASS);
  rail([-x, 1.02, z0 + 0.02], [x, 1.07, z0 + 0.08]); rail([-x + 0.02, 1.02, z0 + 0.08], [-x + 0.08, 1.07, z1]); rail([x - 0.08, 1.02, z0 + 0.08], [x - 0.02, 1.07, z1]);
  for (let i = 0; i <= 10; i++) { const px = -x + 0.05 + i * (2 * x - 0.1) / 10; box(c, [px - 0.02, 0, z0 + 0.03], [px + 0.02, 1.02, z0 + 0.07], MAT.metal, DARK, ['y-', 'y+']); }
  solids.push([-x - 1, z0 - 1, x + 1, z0 + 0.15], [-x - 1, z0, -x + 0.15, z1 + 1], [x - 0.15, z0, x + 1, z1 + 1], [-x, z1, -HALF, -DEPTH + 0.3], [HALF, z1, x, -DEPTH + 0.3]);
  for (const s of [-1, 1]) bench(c, s * 6, -18.4, 1.5, 0.34);
}

/** Pack all charts into one 1024 texel wide atlas per area. */
export const atlasHeight: number[] = [0, 0, 0];
function pack() {
  for (let atlas = 0; atlas < 3; atlas++) {
    const list = faces.filter(f => cells[f.cell]!.atlas === atlas);
    for (const f of list) {
      const lu = Math.hypot(...f.u), lv = Math.hypot(...f.v);
      const d = f.emit ? 0 : lu > 40 ? 3 : f.cell >= ATRIUM ? 10 : 12, size = (l: number, other: number) => Math.max(2, Math.min(420, Math.round(l * (Math.min(l, other) < 0.5 ? 4 : d)) + 1));
      f.chart = [0, 0, size(lu, lv), size(lv, lu)];
    }
    let x = 0, y = 0, row = 0;
    for (const f of [...list].sort((a, b) => b.chart[3] - a.chart[3] || b.chart[2] - a.chart[2])) {
      const [, , w, h] = f.chart;
      if (x + w + 2 > ATLAS_WIDTH) { x = 0; y += row; row = 0; }
      f.chart[0] = x + 1; f.chart[1] = y + 1; x += w + 2; row = Math.max(row, h + 2);
    }
    atlasHeight[atlas] = Math.ceil((y + row) / 8) * 8;
  }
}

function buildSolids() {
  const zc = (DEPTH + WALL / 2) / 2, d = DOOR / 2, end = HALF + 5 * (RX + WALL);
  solids.push([-end - 2, DEPTH, end + 2, DEPTH + 2], [-end - 2, -DEPTH - 0.3, -HALF, -DEPTH], [HALF, -DEPTH - 0.3, end + 2, -DEPTH]);
  for (const s of [-1, 1]) {
    const at = (a: number, z0: number, b: number, z1: number) => solids.push([Math.min(s * a, s * b), z0, Math.max(s * a, s * b), z1]);
    at(end, -DEPTH, end + 2, DEPTH);
    const mid = end - RX / 2;
    at(HALF, -WALL / 2, mid - d, WALL / 2); at(mid + d, -WALL / 2, end, WALL / 2);
    for (let i = 0; i < 5; i++) {
      const x = HALF + i * (RX + WALL);
      at(x, -DEPTH, x + WALL, -zc - d); at(x, -zc + d, x + WALL, zc - d); at(x, zc + d, x + WALL, DEPTH);
    }
  }
}

function buildLabels() {
  // Above every doorway: the name of the room it leads to.
  const ink = (cell: number): V3 => {
    if (cell >= ATRIUM) return [0.16, 0.13, 0.1];
    const [r, g, b] = hex(ROOMS[cell]!.wall);
    return 0.2 * r + 0.7 * g + 0.1 * b > 0.22 ? [0.05, 0.05, 0.055] : [0.8, 0.76, 0.68];
  };
  for (const p of portals) {
    if (p.b === TERRACE) continue;
    const alongX = p.max[0] - p.min[0] < 1;
    for (const [here, there] of [[p.a, p.b], [p.b, p.a]] as const) {
      const c = cells[here]!, m: V3 = [(p.min[0] + p.max[0]) / 2, here === ATRIUM ? 4.05 : 4.1, (p.min[2] + p.max[2]) / 2];
      const k = alongX ? 0 : 2, side = m[k] > (c.min[k] + c.max[k]) / 2 ? 1 : -1, n: V3 = [0, 0, 0];
      n[k] = -side; m[k] = (side > 0 ? c.max[k] : c.min[k]) - side * 0.006;
      labels.push({ text: there === ATRIUM ? 'Lichthof' : ROOMS[there]!.name, p: m, n, h: 0.42, col: ink(here), cell: here });
    }
  }
  labels.push({ text: 'Kunsthalle Trapanotto', p: [0, 5.4, DEPTH - 0.006], n: [0, 0, -1], h: 1.25, col: [0.16, 0.13, 0.1], cell: ATRIUM });
}

ROOMS.forEach((r, i) => buildRoom(i, r));
buildAtrium();
buildTerrace();
pack();
buildSolids();
buildLabels();

/** Lightmap position of (s,t) on a face, in texels. */
export const lightUv = (f: Face, s: number, t: number): [number, number] =>
  [f.chart[0] + 0.5 + s * (f.chart[2] - 1), f.chart[1] + 0.5 + t * (f.chart[3] - 1)];

export function cellAt(x: number, z: number): number {
  let best = ATRIUM, dist = Infinity;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]!, dx = Math.max(c.min[0] - x, x - c.max[0], 0), dz = Math.max(c.min[2] - z, z - c.max[2], 0), d = dx + dz;
    if (d < dist) { dist = d; best = i; }
  }
  return best;
}

/** Split a face around its holes. Yields s0, t0, s1, t1. */
export function pieces(f: Face): [number, number, number, number][] {
  if (!f.holes.length) return [[0, 0, 1, 1]];
  const cuts = (i: number, j: number) => [...new Set([0, 1, ...f.holes.flatMap(h => [h[i]!, h[j]!])])].map(v => Math.min(1, Math.max(0, v))).sort((a, b) => a - b).filter((v, k, l) => !k || v - l[k - 1]! > 1e-6);
  const S = cuts(0, 2), T = cuts(1, 3), out: [number, number, number, number][] = [];
  for (let i = 0; i + 1 < S.length; i++) for (let j = 0; j + 1 < T.length; j++) {
    const s = (S[i]! + S[i + 1]!) / 2, t = (T[j]! + T[j + 1]!) / 2;
    if (!f.holes.some(h => s > h[0] && s < h[2] && t > h[1] && t < h[3])) out.push([S[i]!, T[j]!, S[i + 1]!, T[j + 1]!]);
  }
  return out;
}

/** Glass panes: origin, edges, normal. */
export const HALLGLASS: [V3, V3, V3, V3][] = [
  ...[[-10.95, -7.7], [-7.7, -4.6], [-4.6, -1.5], [1.5, 4.6], [4.6, 7.7], [7.7, 10.95]].map(([a, b]): [V3, V3, V3, V3] => [[a!, 0, -DEPTH - 0.05], [b! - a!, 0, 0], [0, 3.35, 0], [0, 0, 1]]),
  ...[-10.95, -7.7, -4.6, -1.5, 1.5, 4.6, 7.7].map((a, i, l): [V3, V3, V3, V3] => [[a, 3.45, -DEPTH - 0.05], [(l[i + 1] ?? 10.95) - a, 0, 0], [0, HALL - 3.45, 0], [0, 0, 1]]),
  [[-15, 0.04, -21.95], [30, 0, 0], [0, 0.96, 0], [0, 0, 1]],
  [[-14.95, 0.04, -21.95], [0, 0, 8.6], [0, 0.96, 0], [1, 0, 0]],
  [[14.95, 0.04, -21.95], [0, 0, 8.6], [0, 0.96, 0], [1, 0, 0]],
];
