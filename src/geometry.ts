// Turns the building description into vertex buffers. Every cell is one draw call.
import { HALLGLASS, MAT, cells, faces, labels, lightUv, paintings, pieces, type Face } from './world.ts';
import { ROOMS } from './rooms.ts';
import { cross, type V3 } from './math.ts';

export const STRIDE = 32;
export type Range = [first: number, count: number];

export function buildStatic() {
  const cap = 40000, buf = new ArrayBuffer(cap * STRIDE), F = new Float32Array(buf), U8 = new Uint8Array(buf), I8 = new Int8Array(buf), U16 = new Uint16Array(buf);
  const index: number[] = [], ranges: Range[] = [];
  let v = 0;
  const vert = (p: V3, n: V3, mat: number, col: V3, l: [number, number], u: number, w: number) => {
    const f = v * 8, b = v * STRIDE;
    F[f] = p[0]; F[f + 1] = p[1]; F[f + 2] = p[2];
    I8[b + 12] = n[0] * 127; I8[b + 13] = n[1] * 127; I8[b + 14] = n[2] * 127; U8[b + 15] = mat;
    for (let k = 0; k < 3; k++) U8[b + 16 + k] = Math.min(255, Math.sqrt(col[k]!) * 255);
    U16[v * 16 + 10] = l[0] * 32; U16[v * 16 + 11] = l[1] * 32;
    F[f + 6] = u; F[f + 7] = w;
    return v++;
  };
  const quad = (a: number) => index.push(a, a + 1, a + 2, a, a + 2, a + 3);
  const put = (f: Face, k: number) => {
    const lu = Math.hypot(...f.u), lv = Math.hypot(...f.v), turn = (f.mat === MAT.wood || f.mat === MAT.deck) === (lu > lv), shift = f.mat === MAT.wood ? (k * 0.37) % 1 : 0;
    for (const [s0, t0, s1, t1] of pieces(f)) {
      const a = v;
      for (const [s, t] of [[s0, t0], [s1, t0], [s1, t1], [s0, t1]] as const) {
        const p = [0, 1, 2].map(i => f.o[i]! + s * f.u[i]! + t * f.v[i]!) as V3;
        // Ceilings reach a little into the walls, so no light shines through where their corners do not meet
        if (f.n[1] < -0.5 && lu > 3 && lv > 3) for (let i = 0; i < 3; i++) p[i]! += (s === 0 ? -1 : s === 1 ? 1 : 0) * f.u[i]! / lu * 0.006 + (t === 0 ? -1 : t === 1 ? 1 : 0) * f.v[i]! / lv * 0.006;
        const x = s * lu + shift, y = t * lv + shift;
        vert(p, f.n, f.mat, f.col, lightUv(f, s, t), turn ? y : x, turn ? x : y);
      }
      quad(a);
    }
  };
  const FRAMES: Record<string, [V3, number, number]> = { oak: [[0.42, 0.25, 0.12], 0.06, 0.075], black: [[0.02, 0.02, 0.022], 0.045, 0.085], brass: [[0.55, 0.36, 0.14], 0.05, 0.07], white: [[0.75, 0.74, 0.7], 0.055, 0.08] };
  for (let c = 0; c < cells.length; c++) {
    const first = index.length;
    faces.forEach((f, k) => { if (f.cell === c) put(f, k); });
    for (const p of paintings) {
      if (p.cell !== c) continue;
      const [col, w, d] = FRAMES[ROOMS[p.room]!.frame]!, f = p.wall, h = p.size / 2, U = f.u.map(x => x / Math.hypot(...f.u)) as V3;
      const wall = (k: number) => p.p[k]! - p.n[k]! * 0.055;
      const at = (x: number, y: number, z: number): V3 => [wall(0) + U[0] * x + p.n[0] * z, p.p[1] + y, wall(2) + U[2] * x + p.n[2] * z];
      const light = (q: V3) => { const lu = Math.hypot(...f.u); return lightUv(f, ((q[0] - f.o[0]) * U[0] + (q[2] - f.o[2]) * U[2]) / lu, (q[1] - f.o[1]) / f.v[1]); };
      const bar = (a: V3, b: V3, e: V3, g: V3, n: V3) => { const s = v; for (const q of [a, b, e, g]) vert(q, n, MAT.frame, col, light(q), 0, 0); quad(s); };
      const o = h + w;
      // Around the canvas: right, top, left, bottom. Front, outer and inner faces.
      for (const [ax, ay] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
        const q = (r: number, s: number, z: number) => at(ax * r - ay * s, ay * r + ax * s, z);
        const n: V3 = [U[0] * ax, ay, U[2] * ax], m: V3 = [-n[0], -n[1], -n[2]];
        bar(q(h, -h, d), q(o, -o, d), q(o, o, d), q(h, h, d), p.n);
        bar(q(o, -o, d), q(o, -o, 0), q(o, o, 0), q(o, o, d), n);
        bar(q(h, -h, 0.05), q(h, -h, d), q(h, h, d), q(h, h, 0.05), m);
      }
    }
    ranges.push([first, index.length - first]);
  }
  return { data: new Uint8Array(buf, 0, v * STRIDE), index: v < 65536 ? new Uint16Array(index) : new Uint32Array(index), ranges };
}

/** Lettering and soft shadows share one ink texture and one draw call per cell. */
export function buildDecals(row: (text: string) => { v0: number; v1: number; aspect: number; u1: number }, soft: [number, number, number, number]) {
  const data: number[] = [], ranges: Range[] = [];
  let n = 0;
  const quad = (c: V3, x: V3, y: V3, uv: readonly number[], col: V3, a: number) => {
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
      data.push(c[0] + x[0] * s + y[0] * t, c[1] + x[1] * s + y[1] * t, c[2] + x[2] * s + y[2] * t, s < 0 ? uv[0]! : uv[2]!, t < 0 ? uv[1]! : uv[3]!, ...col.map(Math.sqrt), a);
      n++;
    }
  };
  for (let c = 0; c < cells.length; c++) {
    const first = n;
    for (const p of paintings) if (p.cell === c) {
      const u = cross([0, 1, 0], p.n), k = p.size / 2 + 0.24;
      quad([p.p[0] - p.n[0] * 0.05, p.p[1] - 0.09, p.p[2] - p.n[2] * 0.05], [u[0] * k, 0, u[2] * k], [0, k, 0], soft, [0, 0, 0], 0.55);
    }
    for (const l of labels) if (l.cell === c) {
      const r = row(l.text), u = cross([0, 1, 0], l.n), w = l.h * r.aspect / 2;
      quad(l.p, [u[0] * w, 0, u[2] * w], [0, l.h / 2, 0], [0, r.v1, r.u1, r.v0], l.col, 1);
    }
    ranges.push([first, n - first]);
  }
  return { data: new Float32Array(data), ranges };
}

/** Panes of the lake facade and the balustrade. */
export function buildGlass() {
  const data: number[] = [];
  for (const [o, u, v, n] of HALLGLASS) for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] as const)
    data.push(o[0] + u[0] * s + v[0] * t, o[1] + u[1] * s + v[1] * t, o[2] + u[2] * s + v[2] * t, ...n);
  return new Float32Array(data);
}
