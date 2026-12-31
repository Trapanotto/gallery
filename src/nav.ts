// Collision and path finding on the ground plane.
import { EYE, cells, faces, paintings, solids, type Painting } from './world.ts';
import type { V3 } from './math.ts';

export const RADIUS = 0.34;
export type P2 = [number, number];

// Obstacles sorted into 2 m tiles so every query only looks at its surroundings
const B = 2, BX = -80, BZ = -30, BW = 80, BH = 30, tiles: (typeof solids)[] = Array.from({ length: BW * BH }, () => []);
for (const s of solids) {
  const at = (v: number, o: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor((v - o) / B)));
  for (let j = at(s[1] - 0.5, BZ, BH); j <= at(s[3] + 0.5, BZ, BH); j++) for (let i = at(s[0] - 0.5, BX, BW); i <= at(s[2] + 0.5, BX, BW); i++) tiles[j * BW + i]!.push(s);
}
const around = (x: number, z: number) => tiles[Math.min(BH - 1, Math.max(0, Math.floor((z - BZ) / B))) * BW + Math.min(BW - 1, Math.max(0, Math.floor((x - BX) / B)))]!;

export function blocked(x: number, z: number, r = RADIUS): boolean {
  for (const [x0, z0, x1, z1] of around(x, z)) {
    const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}
/** Moves a circle and slides along whatever it touches. */
export function move(x: number, z: number, dx: number, dz: number): P2 {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.15));
  for (let i = 0; i < n; i++) {
    x += dx / n; z += dz / n;
    for (let pass = 0; pass < 3; pass++) {
      let hit = false;
      for (const [x0, z0, x1, z1] of around(x, z)) {
        const px = Math.min(x1, Math.max(x0, x)), pz = Math.min(z1, Math.max(z0, z)), ex = x - px, ez = z - pz, d = Math.hypot(ex, ez);
        if (d >= RADIUS - 1e-7) continue;
        hit = true;
        if (d > 1e-6) { x = px + ex / d * RADIUS; z = pz + ez / d * RADIUS; }
        else { // centre inside: leave through the closest side
          const s = [x - x0, x1 - x, z - z0, z1 - z], k = s.indexOf(Math.min(...s));
          if (k === 0) x = x0 - RADIUS; else if (k === 1) x = x1 + RADIUS; else if (k === 2) z = z0 - RADIUS; else z = z1 + RADIUS;
        }
      }
      if (!hit) break;
    }
  }
  return [x, z];
}
function clear(a: P2, b: P2): boolean {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(d / 0.2));
  for (let i = 0; i <= n; i++) if (blocked(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, RADIUS + 0.02)) return false;
  return true;
}

const S = 0.5, X0 = -75, Z0 = -23, W = 301, H = 73;
let grid: Uint8Array | null = null;
const free = () => {
  if (!grid) { grid = new Uint8Array(W * H); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) grid[j * W + i] = blocked(X0 + i * S, Z0 + j * S, RADIUS + 0.05) ? 0 : 1; }
  return grid;
};
function nearest(x: number, z: number): number {
  const g = free(), ci = Math.round((x - X0) / S), cj = Math.round((z - Z0) / S);
  let best = -1, dist = Infinity;
  for (let j = Math.max(0, cj - 5); j <= Math.min(H - 1, cj + 5); j++) for (let i = Math.max(0, ci - 5); i <= Math.min(W - 1, ci + 5); i++) {
    const d = (X0 + i * S - x) ** 2 + (Z0 + j * S - z) ** 2;
    if (g[j * W + i] && d < dist && clear([X0 + i * S, Z0 + j * S], [X0 + i * S, Z0 + j * S])) { dist = d; best = j * W + i; }
  }
  return best;
}
/** Way points from a to b without a itself, or null if there is no way. */
export function route(a: P2, b: P2): P2[] | null {
  if (!blocked(b[0], b[1]) && clear(a, b)) return [b];
  const g = free(), from = nearest(...a), to = nearest(...b);
  if (from < 0 || to < 0) return null;
  const cost = new Float32Array(W * H).fill(Infinity), prev = new Int32Array(W * H).fill(-1), heap: [number, number][] = [];
  const push = (e: [number, number]) => { let i = heap.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p]![0] <= heap[i]![0]) break; [heap[p], heap[i]] = [heap[i]!, heap[p]!]; i = p; } };
  const pop = () => { const t = heap[0]!, l = heap.pop()!; if (heap.length) { heap[0] = l; for (let i = 0; ;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1]![0] < heap[c]![0]) c++; if (heap[i]![0] <= heap[c]![0]) break; [heap[c], heap[i]] = [heap[i]!, heap[c]!]; i = c; } } return t; };
  const ti = to % W, tj = Math.floor(to / W);
  cost[from] = 0; push([0, from]);
  while (heap.length) {
    const [, n] = pop();
    if (n === to) break;
    const i = n % W, j = (n - i) / W;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const x = i + di, y = j + dj, m = y * W + x;
      if ((!di && !dj) || x < 0 || y < 0 || x >= W || y >= H || !g[m] || (di && dj && (!g[j * W + x] || !g[y * W + i]))) continue;
      const c = cost[n]! + (di && dj ? 1.4142 : 1);
      if (c < cost[m]! - 1e-6) { cost[m] = c; prev[m] = n; push([c + Math.hypot(x - ti, y - tj), m]); }
    }
  }
  if (from !== to && prev[to]! < 0) return null;
  const raw: P2[] = [];
  for (let n = to; n >= 0; n = prev[n]!) raw.push([X0 + (n % W) * S, Z0 + Math.floor(n / W) * S]);
  raw.reverse();
  if (!blocked(b[0], b[1]) && clear(raw[raw.length - 1]!, b)) raw.push(b);
  // Pull the path straight
  const out: P2[] = []; let at: P2 = a;
  for (let i = 0; i < raw.length;) { let k = Math.min(raw.length - 1, i + 90); while (k > i && !clear(at, raw[k]!)) k--; at = raw[k]!; out.push(at); i = k + 1; }
  return out;
}

export type Hit = { t: number; work?: Painting; floor?: P2 };
/** What lies under the finger? */
export function pick(o: V3, d: V3): Hit | null {
  let t = Infinity;
  for (const f of faces) {
    const dn = f.n[0] * d[0] + f.n[1] * d[1] + f.n[2] * d[2];
    if (dn >= -1e-6) continue;
    const q = (f.n[0] * (f.o[0] - o[0]) + f.n[1] * (f.o[1] - o[1]) + f.n[2] * (f.o[2] - o[2])) / dn;
    if (q <= 0 || q >= t) continue;
    const p = [0, 1, 2].map(k => o[k]! + d[k]! * q - f.o[k]!), dot = (v: V3) => (p[0]! * v[0] + p[1]! * v[1] + p[2]! * v[2]) / (v[0] ** 2 + v[1] ** 2 + v[2] ** 2), s = dot(f.u), r = dot(f.v);
    if (s < 0 || s > 1 || r < 0 || r > 1 || f.holes.some(h => s > h[0] && s < h[2] && r > h[1] && r < h[3])) continue;
    t = q;
  }
  for (const p of paintings) {
    const dn = p.n[0] * d[0] + p.n[2] * d[2]; if (dn >= -1e-6) continue;
    const q = (p.n[0] * (p.p[0] - o[0]) + p.n[2] * (p.p[2] - o[2])) / dn; if (q <= 0 || q > t + 0.01) continue;
    const x = o[0] + d[0] * q - p.p[0], y = o[1] + d[1] * q - p.p[1], z = o[2] + d[2] * q - p.p[2], h = p.size / 2 + 0.05;
    if (Math.abs(y) < h && Math.hypot(x, z) < h) return { t: q, work: p };
  }
  if (t === Infinity) return null;
  const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
  return Math.abs(y) < 0.12 ? { t, floor: [x, z] } : { t };
}

/** Where to stand so a work fills the free part of the screen. */
export function viewpoint(p: Painting, fov: number, aspect: number): { p: V3; yaw: number; pitch: number } {
  const t = Math.tan(fov / 2), fit = p.size * 1.14, d = Math.min(5.5, Math.max(1.3, Math.max(fit / 2 / (t * 0.8), fit / 2 / (t * aspect * 0.94))));
  let dist = d; // step back only as far as the room allows
  while (dist > 1 && blocked(p.p[0] + p.n[0] * dist, p.p[2] + p.n[2] * dist, 0.2)) dist -= 0.1;
  const y = p.p[1] - (aspect < 1 ? 0.1 : 0.12) * dist * t;
  return { p: [p.p[0] + p.n[0] * dist, y, p.p[2] + p.n[2] * dist], yaw: Math.atan2(p.n[0], p.n[2]), pitch: 0 };
}
/** Arrival point in a room, looking at its best wall. */
export function arrival(cell: number): { p: V3; yaw: number; pitch: number } {
  const c = cells[cell]!;
  if (cell >= cells.length - 2) return { p: [0, EYE, cell === cells.length - 1 ? -15 : 11.4], yaw: 0, pitch: 0.03 };
  const west = c.max[0] < 0, x = west ? c.max[0] - 1.2 : c.min[0] + 1.2;
  return { p: [x, EYE, (c.min[2] + c.max[2]) / 2 + 1.9], yaw: (west ? 1 : -1) * Math.PI / 2, pitch: 0 };
}
