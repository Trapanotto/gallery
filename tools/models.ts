// Packs the source GLBs (sources/models) into the runtime's ".km" format and
// generates the atrium tree. Reproducible: `node tools/models.ts [name ...]`.
//
// .km = gzip of (little endian)
//   u32 magic 0x00314D4B, vertexCount, indexCount, flags (1 textured, 2 foliage)
//   f32x3 min, f32x3 max
//   position u16x4 | normal i8x4 | colour u8x4 | light u8x4 | uv u16x2 | index u16
// colour.rgb is sRGB encoded base colour x baked ambient occlusion (multiplied
// in linear light), colour.a roughness, light.a metalness.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { bleed, buildTree, noise2, treeTexture } from './tree.ts';

export type V3 = [number, number, number];
export type Mesh = {
  pos: number[]; nor: number[]; uv: number[];
  /** linear r, g, b, roughness, metalness */
  mat: number[];
  /** smoothing/adjacency group, one number per vertex */
  part: number[];
  idx: number[];
};
type Part = { name: string; material: string; mesh: Mesh; image: number };
type Loaded = { parts: Part[]; images: Buffer[]; names: string[] };
type Material = [r: number, g: number, b: number, rough: number, metal: number];

const SRC = new URL('../sources/models/', import.meta.url);
const OUT = new URL('../public/models/', import.meta.url);

export const empty = (): Mesh => ({ pos: [], nor: [], uv: [], mat: [], part: [], idx: [] });
export const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const toSrgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const clamp = (v: number, a = 0, b = 1): number => (v < a ? a : v > b ? b : v);
const hex = (s: string, rough: number, metal: number): Material => [
  toLinear(parseInt(s.slice(0, 2), 16) / 255), toLinear(parseInt(s.slice(2, 4), 16) / 255),
  toLinear(parseInt(s.slice(4, 6), 16) / 255), rough, metal,
];

/* ------------------------------------------------------------------ glTF */

const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPED = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array } as const;
const NORM: Record<number, number> = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

function trs(n: any): number[] {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const s = n.scale ?? [1, 1, 1];
  const t = n.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}
function mul(a: number[], b: number[]): number[] {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

async function load(file: string): Promise<Loaded> {
  const glb = await readFile(new URL(file, SRC));
  const jsonLength = glb.readUInt32LE(12);
  const g = JSON.parse(glb.subarray(20, 20 + jsonLength).toString());
  const bin = glb.subarray(28 + jsonLength);
  const views = new Map<number, { data: Uint8Array; stride: number }>();
  const view = (i: number) => {
    let v = views.get(i);
    if (v) return v;
    const b = g.bufferViews[i];
    const c = b.extensions?.EXT_meshopt_compression;
    if (c) {
      const data = new Uint8Array(c.count * c.byteStride);
      MeshoptDecoder.decodeGltfBuffer(data, c.count, c.byteStride, bin.subarray(c.byteOffset ?? 0, (c.byteOffset ?? 0) + c.byteLength), c.mode, c.filter);
      v = { data, stride: c.mode === 'ATTRIBUTES' ? c.byteStride : 0 };
    } else {
      v = { data: new Uint8Array(bin.subarray(b.byteOffset ?? 0, (b.byteOffset ?? 0) + b.byteLength)), stride: b.byteStride ?? 0 };
    }
    views.set(i, v);
    return v;
  };
  const accessor = (i: number): Float64Array => {
    const a = g.accessors[i];
    const n = SIZE[a.type];
    const T = TYPED[a.componentType as keyof typeof TYPED];
    const { data, stride } = view(a.bufferView);
    const step = stride || n * T.BYTES_PER_ELEMENT;
    const out = new Float64Array(a.count * n);
    const cell = new T(n);
    const bytes = new Uint8Array(cell.buffer);
    for (let k = 0; k < a.count; k++) {
      const at = (a.byteOffset ?? 0) + k * step;
      bytes.set(data.subarray(at, at + bytes.length));
      for (let c = 0; c < n; c++) out[k * n + c] = a.normalized ? Math.max(-1, cell[c] / NORM[a.componentType]) : cell[c];
    }
    return out;
  };
  const parts: Part[] = [];
  const visit = (i: number, parent: number[]): void => {
    const node = g.nodes[i];
    const m = mul(parent, trs(node));
    if (node.mesh !== undefined) {
      for (const p of g.meshes[node.mesh].primitives) {
        const P = accessor(p.attributes.POSITION);
        const N = accessor(p.attributes.NORMAL);
        const T = p.attributes.TEXCOORD_0 === undefined ? null : accessor(p.attributes.TEXCOORD_0);
        const I = accessor(p.indices);
        const mt = g.materials[p.material];
        const pbr = mt.pbrMetallicRoughness ?? {};
        const f = pbr.baseColorFactor ?? [1, 1, 1, 1];
        // cofactor matrix: correct for the squashed (non-uniformly scaled) parts
        const cof = [
          m[5] * m[10] - m[6] * m[9], m[6] * m[8] - m[4] * m[10], m[4] * m[9] - m[5] * m[8],
          m[9] * m[2] - m[10] * m[1], m[10] * m[0] - m[8] * m[2], m[8] * m[1] - m[9] * m[0],
          m[1] * m[6] - m[2] * m[5], m[2] * m[4] - m[0] * m[6], m[0] * m[5] - m[1] * m[4],
        ];
        const mesh = empty();
        const id = parts.length;
        for (let v = 0; v < P.length / 3; v++) {
          const [x, y, z] = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
          mesh.pos.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
          const [a, b, c] = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]];
          const n: V3 = [cof[0] * a + cof[3] * b + cof[6] * c, cof[1] * a + cof[4] * b + cof[7] * c, cof[2] * a + cof[5] * b + cof[8] * c];
          const l = Math.hypot(...n) || 1;
          mesh.nor.push(n[0] / l, n[1] / l, n[2] / l);
          mesh.uv.push(T ? T[v * 2] : 0, T ? T[v * 2 + 1] : 0);
          mesh.mat.push(f[0], f[1], f[2], pbr.roughnessFactor ?? 1, pbr.metallicFactor ?? 1);
          mesh.part.push(id);
        }
        mesh.idx = Array.from(I);
        const tex = pbr.baseColorTexture?.index;
        parts.push({ name: node.name ?? '', material: mt.name, mesh, image: tex === undefined ? -1 : (g.textures[tex].source ?? g.textures[tex].extensions?.EXT_texture_webp?.source) });
      }
    }
    for (const c of node.children ?? []) visit(c, m);
  };
  for (const n of g.scenes[g.scene ?? 0].nodes) visit(n, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const images = (g.images ?? []).map((i: any) => {
    const b = g.bufferViews[i.bufferView];
    return Buffer.from(bin.subarray(b.byteOffset ?? 0, (b.byteOffset ?? 0) + b.byteLength));
  });
  return { parts, images, names: (g.images ?? []).map((i: any) => i.name ?? '') };
}

/* --------------------------------------------------------------- geometry */

export function append(to: Mesh, from: Mesh): void {
  const base = to.pos.length / 3;
  const partBase = to.part.reduce((a, b) => Math.max(a, b), -1) + 1;
  for (const k of ['pos', 'nor', 'uv', 'mat'] as const) for (const v of from[k]) to[k].push(v);
  for (const p of from.part) to.part.push(p + partBase);
  for (const i of from.idx) to.idx.push(i + base);
}
const join = (list: Mesh[]): Mesh => { const m = empty(); for (const l of list) append(m, l); return m; };

/** Orders triangles counter-clockwise as seen from the side the normals face. */
function orient(m: Mesh): void {
  const { pos: p, nor: n, idx: I } = m;
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
    const f = cross(sub(p, b, a), sub(p, c, a));
    if (f[0] * (n[a] + n[b] + n[c]) + f[1] * (n[a + 1] + n[b + 1] + n[c + 1]) + f[2] * (n[a + 2] + n[b + 2] + n[c + 2]) < 0) { I[t + 1] = c / 3; I[t + 2] = b / 3; }
  }
}
/** Some source parts are closed but inside out: turn those around. */
function rightSideOut(m: Mesh): void {
  const key = (i: number) => [0, 1, 2].map((k) => Math.round(m.pos[i * 3 + k] * 1e5)).join();
  const keys = m.part.map((_, i) => key(i));
  const edges = new Set<string>();
  let volume = 0;
  const o = m.pos.slice(0, 3);
  for (let t = 0; t < m.idx.length; t += 3) {
    const [a, b, c] = [m.idx[t] * 3, m.idx[t + 1] * 3, m.idx[t + 2] * 3];
    const f = cross(sub(m.pos, b, a), sub(m.pos, c, a));
    volume += f[0] * (m.pos[a] - o[0]) + f[1] * (m.pos[a + 1] - o[1]) + f[2] * (m.pos[a + 2] - o[2]);
    for (let k = 0; k < 3; k++) if (keys[m.idx[t + k]] !== keys[m.idx[t + ((k + 1) % 3)]]) edges.add(`${keys[m.idx[t + k]]}|${keys[m.idx[t + ((k + 1) % 3)]]}`);
  }
  if (volume >= 0) return;
  for (const e of edges) { const [a, b] = e.split('|'); if (!edges.has(`${b}|${a}`)) return; }
  for (let i = 0; i < m.nor.length; i++) m.nor[i] = -m.nor[i];
  for (let t = 0; t < m.idx.length; t += 3) [m.idx[t + 1], m.idx[t + 2]] = [m.idx[t + 2], m.idx[t + 1]];
}
const sub = (p: ArrayLike<number>, a: number, b: number): V3 => [p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function bounds(m: Mesh): { lo: V3; hi: V3 } {
  const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9];
  for (const i of m.idx) for (let c = 0; c < 3; c++) { const v = m.pos[i * 3 + c]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
  return { lo, hi };
}
/** Rotates about y, scales uniformly and rests the mesh on y = 0, centred on x/z. */
function place(m: Mesh, yaw: number, size: (w: number, h: number, d: number) => number): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const a of [m.pos, m.nor]) for (let i = 0; i < a.length; i += 3) { const x = a[i], z = a[i + 2]; a[i] = c * x + s * z; a[i + 2] = c * z - s * x; }
  const { lo, hi } = bounds(m);
  const k = size(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  for (let i = 0; i < m.pos.length; i += 3) {
    m.pos[i] = (m.pos[i] - (lo[0] + hi[0]) / 2) * k;
    m.pos[i + 1] = (m.pos[i + 1] - lo[1]) * k;
    m.pos[i + 2] = (m.pos[i + 2] - (lo[2] + hi[2]) / 2) * k;
  }
}
/** Merges equal vertices and drops unused ones and degenerate triangles. */
function weld(m: Mesh, step = 1e-5): Mesh {
  const seen = new Map<string, number>();
  const out = empty();
  const q = (v: number, s: number) => Math.round(v / s);
  const remap = new Int32Array(m.pos.length / 3).fill(-1);
  const get = (i: number): number => {
    if (remap[i] >= 0) return remap[i];
    const key = [q(m.pos[i * 3], step), q(m.pos[i * 3 + 1], step), q(m.pos[i * 3 + 2], step), q(m.nor[i * 3], 0.02), q(m.nor[i * 3 + 1], 0.02), q(m.nor[i * 3 + 2], 0.02), q(m.uv[i * 2], 1e-4), q(m.uv[i * 2 + 1], 1e-4), ...m.mat.slice(i * 5, i * 5 + 5).map((v) => q(v, 1e-3)), m.part[i]].join();
    let n = seen.get(key);
    if (n === undefined) { n = out.part.length; seen.set(key, n); copyVertex(m, i, out); }
    remap[i] = n;
    return n;
  };
  for (let t = 0; t < m.idx.length; t += 3) {
    const a = get(m.idx[t]), b = get(m.idx[t + 1]), c = get(m.idx[t + 2]);
    if (a !== b && b !== c && c !== a) out.idx.push(a, b, c);
  }
  return out;
}
function copyVertex(m: Mesh, i: number, out: Mesh): number {
  out.pos.push(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]);
  out.nor.push(m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2]);
  out.uv.push(m.uv[i * 2], m.uv[i * 2 + 1]);
  for (let k = 0; k < 5; k++) out.mat.push(m.mat[i * 5 + k]);
  return out.part.push(m.part[i]) - 1;
}
/** Area and angle weighted vertex normals with a crease limit: flat faces stay flat, bevels carry the roundness. */
function smoothNormals(m: Mesh, creaseDegrees: number): Mesh {
  const limit = Math.cos((creaseDegrees * Math.PI) / 180);
  const at = new Map<string, number[]>();
  const face: V3[] = [];
  const area: number[] = [];
  const key = (i: number) => `${m.part[i]}:${Math.round(m.pos[i * 3] * 2e4)},${Math.round(m.pos[i * 3 + 1] * 2e4)},${Math.round(m.pos[i * 3 + 2] * 2e4)}`;
  const keys = m.part.map((_, i) => key(i));
  const corner: number[] = [];
  for (let t = 0; t < m.idx.length / 3; t++) {
    const I = [m.idx[t * 3], m.idx[t * 3 + 1], m.idx[t * 3 + 2]];
    const n = cross(sub(m.pos, I[1] * 3, I[0] * 3), sub(m.pos, I[2] * 3, I[0] * 3));
    const l = Math.hypot(...n) || 1e-12;
    face.push([n[0] / l, n[1] / l, n[2] / l]);
    area.push(l);
    for (let c = 0; c < 3; c++) {
      const u = sub(m.pos, I[(c + 1) % 3] * 3, I[c] * 3), v = sub(m.pos, I[(c + 2) % 3] * 3, I[c] * 3);
      corner.push(Math.acos(clamp((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v) || 1), -1, 1)));
      const k = keys[I[c]];
      const list = at.get(k);
      if (list) list.push(t * 3 + c); else at.set(k, [t * 3 + c]);
    }
  }
  // corners sharing a position form one smoothing group when a chain of faces under the crease angle links them
  const normal: V3[] = new Array(m.idx.length);
  for (const list of at.values()) {
    const group = list.map((_, i) => i);
    for (let changed = true; changed;) {
      changed = false;
      for (let a = 0; a < list.length; a++) for (let b = 0; b < a; b++) {
        if (group[a] === group[b]) continue;
        const f = face[(list[a] / 3) | 0], g = face[(list[b] / 3) | 0];
        if (f[0] * g[0] + f[1] * g[1] + f[2] * g[2] < limit) continue;
        const [from, to] = [Math.max(group[a], group[b]), Math.min(group[a], group[b])];
        for (let k = 0; k < list.length; k++) if (group[k] === from) group[k] = to;
        changed = true;
      }
    }
    for (const g of new Set(group)) {
      const n: V3 = [0, 0, 0];
      list.forEach((o, i) => { if (group[i] === g) for (let k = 0; k < 3; k++) n[k] += face[(o / 3) | 0][k] * area[(o / 3) | 0] * corner[o]; });
      const l = Math.hypot(...n) || 1;
      list.forEach((o, i) => { if (group[i] === g) normal[o] = [n[0] / l, n[1] / l, n[2] / l]; });
    }
  }
  const out = empty();
  m.idx.forEach((i, o) => {
    const v = copyVertex(m, i, out);
    for (let k = 0; k < 3; k++) out.nor[v * 3 + k] = normal[o][k];
    out.idx.push(v);
  });
  return weld(out);
}

function simplify(m: Mesh, triangles: number, error: number, normalWeight = 0.25): Mesh {
  if (m.idx.length / 3 <= triangles) return m;
  const n = m.part.length;
  const attributes = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) attributes[i * 5 + k] = m.nor[i * 3 + k];
    attributes[i * 5 + 3] = m.uv[i * 2];
    attributes[i * 5 + 4] = m.uv[i * 2 + 1];
  }
  const [idx, reached] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(m.idx), new Float32Array(m.pos), 3, attributes, 5, [normalWeight, normalWeight, normalWeight, 0.4, 0.4], null, triangles * 3, error, []);
  console.log(`   simplify ${m.idx.length / 3} -> ${idx.length / 3} tris, error ${(reached * 100).toFixed(3)} %`);
  return weld({ ...m, idx: Array.from(idx) });
}
/** Splits edges longer than `limit` metres (crack free) so baked occlusion has somewhere to live. */
function refine(m: Mesh, limit: number, budget: number): Mesh {
  const key = (i: number) => `${Math.round(m.pos[i * 3] * 2e4)},${Math.round(m.pos[i * 3 + 1] * 2e4)},${Math.round(m.pos[i * 3 + 2] * 2e4)}`;
  for (let round = 0; round < 12; round++) {
    const mid = new Map<string, number>();
    const out: number[] = [];
    let split = 0;
    const room = budget - m.idx.length / 3;
    if (room <= 0) break;
    const edgeId = (a: number, b: number) => { const x = key(a), y = key(b); return x < y ? `${x}|${y}` : `${y}|${x}`; };
    const length = (a: number, b: number) => Math.hypot(...sub(m.pos, a * 3, b * 3));
    // choose the longest edges first, while the budget lasts
    const edges = new Map<string, number>();
    for (let t = 0; t < m.idx.length; t += 3) {
      const I = m.idx.slice(t, t + 3);
      let best = 0, e = 0;
      for (let c = 0; c < 3; c++) { const l = length(I[c], I[(c + 1) % 3]); if (l > best + 1e-7) { best = l; e = c; } }
      if (best > limit) edges.set(edgeId(I[e], I[(e + 1) % 3]), best);
    }
    const chosen = new Set([...edges].sort((a, b) => b[1] - a[1]).slice(0, Math.floor(room / 2)).map((e) => e[0]));
    if (!chosen.size) break;
    for (let t = 0; t < m.idx.length; t += 3) {
      const I = m.idx.slice(t, t + 3);
      let best = 0, e = -1;
      for (let c = 0; c < 3; c++) if (chosen.has(edgeId(I[c], I[(c + 1) % 3]))) { const l = length(I[c], I[(c + 1) % 3]); if (l > best) { best = l; e = c; } }
      if (e < 0) { out.push(...I); continue; }
      split++;
      // one edge per triangle and round; its other chosen edges must wait, so they
      // are split here as well to stay crack free
      const pieces: number[][] = [I];
      for (;;) {
        let done = true;
        for (let p = 0; p < pieces.length && done; p++) for (let c = 0; c < 3; c++) {
          const [a, b, o] = [pieces[p][c], pieces[p][(c + 1) % 3], pieces[p][(c + 2) % 3]];
          if (!chosen.has(edgeId(a, b))) continue;
          const k = a < b ? `${a}/${b}` : `${b}/${a}`;
          let v = mid.get(k);
          if (v === undefined) {
            v = m.part.length;
            for (let q = 0; q < 3; q++) m.pos.push((m.pos[a * 3 + q] + m.pos[b * 3 + q]) / 2);
            const n: V3 = [0, 1, 2].map((q) => m.nor[a * 3 + q] + m.nor[b * 3 + q]) as V3;
            const l = Math.hypot(...n) || 1;
            m.nor.push(n[0] / l, n[1] / l, n[2] / l);
            for (let q = 0; q < 2; q++) m.uv.push((m.uv[a * 2 + q] + m.uv[b * 2 + q]) / 2);
            for (let q = 0; q < 5; q++) m.mat.push((m.mat[a * 5 + q] + m.mat[b * 5 + q]) / 2);
            m.part.push(m.part[a]);
            mid.set(k, v);
          }
          pieces.splice(p, 1, [a, v, o], [v, b, o]);
          done = false;
          break;
        }
        if (done) break;
      }
      for (const p of pieces) out.push(...p);
    }
    m = { ...m, idx: out };
    if (!split) break;
  }
  return m;
}

/* ------------------------------------------------------------ ray casting */

/** Median split bounding volume hierarchy; `cast` returns distance, negative when a back face was hit. */
export class Bvh {
  tri: Float64Array; box: Float64Array; meta: Int32Array; nodes = 0;
  constructor(m: Mesh) {
    const count = m.idx.length / 3;
    const order = Array.from({ length: count }, (_, i) => i);
    const centre = new Float64Array(count * 3);
    for (let t = 0; t < count; t++) for (let c = 0; c < 3; c++) centre[t * 3 + c] = (m.pos[m.idx[t * 3] * 3 + c] + m.pos[m.idx[t * 3 + 1] * 3 + c] + m.pos[m.idx[t * 3 + 2] * 3 + c]) / 3;
    this.box = new Float64Array((count * 2 + 2) * 6);
    this.meta = new Int32Array((count * 2 + 2) * 2);
    const sorted: number[] = [];
    const build = (list: number[]): number => {
      const n = this.nodes++;
      const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], cl = [1e9, 1e9, 1e9], ch = [-1e9, -1e9, -1e9];
      for (const t of list) for (let c = 0; c < 3; c++) {
        for (let k = 0; k < 3; k++) { const v = m.pos[m.idx[t * 3 + k] * 3 + c]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
        const v = centre[t * 3 + c]; if (v < cl[c]) cl[c] = v; if (v > ch[c]) ch[c] = v;
      }
      this.box.set([...lo, ...hi], n * 6);
      if (list.length <= 4) { this.meta[n * 2] = -1 - sorted.length; this.meta[n * 2 + 1] = list.length; sorted.push(...list); return n; }
      const d = [0, 1, 2].map((c) => ch[c] - cl[c]);
      const axis = d[0] > d[1] && d[0] > d[2] ? 0 : d[1] > d[2] ? 1 : 2;
      list.sort((a, b) => centre[a * 3 + axis] - centre[b * 3 + axis]);
      const half = list.length >> 1;
      build(list.slice(0, half));
      this.meta[n * 2] = build(list.slice(half));
      return n;
    };
    build(order);
    this.tri = new Float64Array(count * 9);
    sorted.forEach((t, i) => {
      const a = m.idx[t * 3] * 3, b = m.idx[t * 3 + 1] * 3, c = m.idx[t * 3 + 2] * 3;
      this.tri.set([m.pos[a], m.pos[a + 1], m.pos[a + 2], ...sub(m.pos, b, a), ...sub(m.pos, c, a)], i * 9);
    });
  }
  stack = new Int32Array(128);
  cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, any = false): number {
    const { tri: T, box: B, meta: M, stack: S } = this;
    const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12);
    let best = max, sign = 0, top = 1;
    S[0] = 0;
    while (top) {
      const n = S[--top], b = n * 6;
      const x0 = (B[b] - ox) * ix, x1 = (B[b + 3] - ox) * ix, y0 = (B[b + 1] - oy) * iy, y1 = (B[b + 4] - oy) * iy, z0 = (B[b + 2] - oz) * iz, z1 = (B[b + 5] - oz) * iz;
      const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0);
      const far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), best);
      if (near > far) continue;
      if (M[n * 2] > 0) { S[top++] = M[n * 2]; S[top++] = n + 1; continue; }
      const from = -1 - M[n * 2];
      for (let k = from; k < from + M[n * 2 + 1]; k++) {
        const t = k * 9;
        const e1x = T[t + 3], e1y = T[t + 4], e1z = T[t + 5], e2x = T[t + 6], e2y = T[t + 7], e2z = T[t + 8];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-14) continue;
        const inv = 1 / det, sx = ox - T[t], sy = oy - T[t + 1], sz = oz - T[t + 2];
        const u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (d > 0 && d < best) { best = d; sign = det > 0 ? 1 : -1; if (any) return sign * best; }
      }
    }
    return sign * best;
  }
}

/** Cosine distributed hemisphere directions around n. */
export function hemisphere(n: ArrayLike<number>, count: number, each: (x: number, y: number, z: number) => boolean | void, turn = 0): void {
  const s = n[2] >= 0 ? 1 : -1, a = -1 / (s + n[2]), b = n[0] * n[1] * a;
  const t = [1 + s * n[0] * n[0] * a, s * b, -s * n[0]], u = [b, s + n[1] * n[1] * a, -n[1]];
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt((i + 0.5) / count), f = i * 2.399963229728653 + turn, h = Math.sqrt(1 - r * r), x = r * Math.cos(f), y = r * Math.sin(f);
    if (each(t[0] * x + u[0] * y + n[0] * h, t[1] * x + u[1] * y + n[1] * h, t[2] * x + u[2] * y + n[2] * h)) return;
  }
}

/** Drops triangles no visitor can see: buried in other parts, or facing the plinth. */
function cull(m: Mesh): Mesh {
  const bvh = new Bvh(m);
  const idx: number[] = [];
  const eps = 1e-4;
  for (let t = 0; t < m.idx.length; t += 3) {
    const [a, b, c] = [m.idx[t] * 3, m.idx[t + 1] * 3, m.idx[t + 2] * 3];
    const f = cross(sub(m.pos, b, a), sub(m.pos, c, a));
    const l = Math.hypot(...f);
    if (l < 1e-12) continue;
    const n: V3 = [f[0] / l, f[1] / l, f[2] / l];
    let seen = false;
    // long slivers often peek out at one end only: sample them densely
    const reach = Math.max(Math.hypot(...sub(m.pos, b, a)), Math.hypot(...sub(m.pos, c, a)), Math.hypot(...sub(m.pos, c, b)));
    const cells = reach < 0.008 ? 1 : reach < 0.03 ? 4 : Math.min(14, Math.ceil(reach / 0.025) + 1);
    const samples: [number, number][] = [];
    for (let i = 0; i < cells; i++) for (let j = 0; j < cells - i; j++) {
      const q = cells === 1 ? 1 / 3 : 0.012, span = cells === 1 ? 0 : (1 - 3 * q) / (cells - 1);
      samples.push([q + i * span, q + j * span]);
    }
    for (const [u, v] of samples) {
      const w = 1 - u - v;
      const p = [0, 1, 2].map((k) => m.pos[a + k] * w + m.pos[b + k] * u + m.pos[c + k] * v + n[k] * eps);
      hemisphere(n, cells === 1 ? 140 : 70, (x, y, z) => {
        const floor = y < 0 ? (p[1] + 0.03) / -y : 1e9;   // nothing is seen from below the plinth top
        if (floor < 0.4) return false;
        if (bvh.cast(p[0], p[1], p[2], x, y, z, 50, true) === 0) seen = true;
        return seen;
      }, t);
      if (seen) break;
    }
    if (seen) idx.push(m.idx[t], m.idx[t + 1], m.idx[t + 2]);
  }
  console.log(`   cull ${m.idx.length / 3} -> ${idx.length / 3} tris`);
  return { ...m, idx };
}

/** Bakes ambient occlusion into the material colour. */
function occlude(m: Mesh, reach: number, strength: number, albedo?: number, bothSides = false): void {
  const bvh = new Bvh(m);
  const n = m.part.length;
  const sum = new Float64Array(n), weight = new Float64Array(n);
  const around = new Int32Array(n);
  for (let t = 0; t < m.idx.length; t += 3) for (let c = 0; c < 3; c++) {
    const i = m.idx[t + c];
    if (around[i]++ > 6) continue;
    const [o1, o2] = [m.idx[t + ((c + 1) % 3)], m.idx[t + ((c + 2) % 3)]];
    // sample slightly inside the triangle: a vertex buried in a neighbouring part must not blacken a visible face
    for (const pull of [0.03, 0.22]) for (const side of bothSides ? [1, -1] : [1]) {
      const nn = [0, 1, 2].map((k) => m.nor[i * 3 + k] * side);
      const p = [0, 1, 2].map((k) => m.pos[i * 3 + k] * (1 - 2 * pull) + (m.pos[o1 * 3 + k] + m.pos[o2 * 3 + k]) * pull + nn[k] * reach * 0.004);
      let open = 0, back = 0;
      const rays = 40;
      hemisphere(nn, rays, (x, y, z) => {
        const d = bvh.cast(p[0], p[1], p[2], x, y, z, reach);
        if (d < 0) back++;
        let o = d === 0 ? 1 : 1 - (1 - Math.abs(d) / reach) ** 1.5;
        if (y < 0) { const f = (p[1] + 0.001) / -y; if (f < reach && (d === 0 || f < Math.abs(d))) o = 1 - 0.55 * (1 - f / reach) ** 1.5; }
        open += o;
      }, (t + c) * 1.7);
      const w = !bothSides && back > rays * 0.45 ? 0.0005 : pull < 0.1 ? 1 : 0.6;
      sum[i] += (open / rays) * w;
      weight[i] += w;
    }
  }
  // vertices split only by normal/uv keep their own value, exact duplicates share it
  for (let i = 0; i < n; i++) {
    if (!weight[i]) continue;
    const ao = clamp(1 - (1 - sum[i] / weight[i]) * strength, 0.02, 1);
    for (let k = 0; k < 3; k++) {
      // multi-bounce tint (Jimenez et al. 2016): bright materials stay luminous in their folds
      const r = albedo ?? clamp(m.mat[i * 5 + k], 0, 0.95);
      const a = 2.0404 * r - 0.3324, b = -4.7951 * r + 0.6417, c = 2.7552 * r + 0.6903;
      m.mat[i * 5 + k] *= clamp(Math.max(ao, ((ao * a + b) * ao + c) * ao));
    }
  }
}

/* --------------------------------------------------------------- packing */

type Row = { name: string; tris: number; verts: number; km: number; webp: number; size: string };
const rows: Row[] = [];

async function pack(name: string, m: Mesh, flags: number, webp = 0, bits = 13): Promise<void> {
  const { lo, hi } = bounds(m);
  const count = m.part.length;
  const u16 = new Uint16Array(count * 4), n8 = new Int8Array(count * 4), c8 = new Uint8Array(count * 4), l8 = new Uint8Array(count * 4), t16 = new Uint16Array(count * 2);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      u16[i * 4 + k] = Math.min(65535, Math.round(clamp((m.pos[i * 3 + k] - lo[k]) / (hi[k] - lo[k] || 1)) * 2 ** bits) * 2 ** (16 - bits)); // fewer bits compress far better
      n8[i * 4 + k] = Math.round(clamp(m.nor[i * 3 + k], -1, 1) * (flags & 2 ? 31 : flags & 1 ? 63 : 127)) * (flags & 2 ? 4 : flags & 1 ? 2 : 1);
      c8[i * 4 + k] = Math.min(255, Math.round(clamp(toSrgb(m.mat[i * 5 + k])) * 127.5) * 2);
      l8[i * 4 + k] = 255;
    }
    c8[i * 4 + 3] = Math.round(clamp(m.mat[i * 5 + 3]) * 255);
    l8[i * 4 + 3] = Math.round(clamp(m.mat[i * 5 + 4]) * 255);
    if (flags & 1) for (let k = 0; k < 2; k++) t16[i * 2 + k] = Math.min(65535, Math.round(clamp(m.uv[i * 2 + k]) * 4096) * 16);
  }
  // weld on the final quantised values, then order for vertex cache and fetch
  const seen = new Map<string, number>();
  const same = Array.from({ length: count }, (_, i) => {
    const k = [u16.subarray(i * 4, i * 4 + 3), n8.subarray(i * 4, i * 4 + 3), c8.subarray(i * 4, i * 4 + 4), l8[i * 4 + 3], t16.subarray(i * 2, i * 2 + 2)].join();
    const s = seen.get(k);
    if (s !== undefined) return s;
    seen.set(k, i);
    return i;
  });
  const idx = new Uint32Array(m.idx.map((i) => same[i]));
  const [remap, unique] = MeshoptEncoder.reorderMesh(idx, true, false);
  if (unique > 65535) throw new Error(`${name}: too many vertices`);
  const head = 40, size = head + unique * 24 + idx.length * 2;
  const buffer = new ArrayBuffer(size);
  const view = new DataView(buffer);
  [0x00314d4b, unique, idx.length, flags].forEach((v, i) => view.setUint32(i * 4, v, true));
  [...lo, ...hi].forEach((v, i) => view.setFloat32(16 + i * 4, v, true));
  const P = new Uint16Array(buffer, head, unique * 4), N = new Int8Array(buffer, head + unique * 8, unique * 4), C = new Uint8Array(buffer, head + unique * 12, unique * 4), L = new Uint8Array(buffer, head + unique * 16, unique * 4), T = new Uint16Array(buffer, head + unique * 20, unique * 2);
  for (let i = 0; i < count; i++) {
    const r = remap[i];
    if (r === undefined || r === 0xffffffff) continue;
    P.set(u16.subarray(i * 4, i * 4 + 4), r * 4); N.set(n8.subarray(i * 4, i * 4 + 4), r * 4);
    C.set(c8.subarray(i * 4, i * 4 + 4), r * 4); L.set(l8.subarray(i * 4, i * 4 + 4), r * 4);
    T.set(t16.subarray(i * 2, i * 2 + 2), r * 2);
  }
  new Uint16Array(buffer, head + unique * 24, idx.length).set(idx);
  const z = gzipSync(new Uint8Array(buffer), { level: 9 });
  z[9] = 255; // "unknown" OS byte: identical output on every platform
  await writeFile(new URL(`${name}.km`, OUT), z);
  rows.push({ name, tris: idx.length / 3, verts: unique, km: z.length, webp, size: [0, 1, 2].map((k) => (hi[k] - lo[k]).toFixed(2)).join(' x ') });
  console.log(`   ${JSON.stringify(rows.at(-1))}`);
}

/* ------------------------------------------------------------- sculptures */

const BRASS = hex('d0a560', 0.27, 1), CHARCOAL = hex('26282a', 0.38, 0.2);

type Recipe = {
  file: string; yaw?: number; size: (w: number, h: number, d: number) => number;
  tris: number; error?: number; normals?: number; crease?: number; refine?: number; budget?: number;
  paint?: (p: Part) => Material | undefined; keep?: (p: Part) => boolean;
  reach?: number; ao?: number; pre?: number;
  extra?: () => Mesh;
  /** parts moved 26 cm towards the centre */
  shift?: RegExp;
  /** parts whose lower end (below y = 0.12) is pulled down to a height, because the source left them hovering */
  seat?: [RegExp, number];
};
const metals = (p: Part): Material | undefined => (/brass/.test(p.material) ? BRASS : /charcoal/.test(p.material) ? CHARCOAL : undefined);

/** Straight prism between two outlines (counter-clockwise seen from +z) at z0 < z1. */
function plate(outline: [number, number][], z0: number, z1: number, material: Material): Mesh {
  const m = empty();
  const add = (p: V3[], n: V3) => {
    const base = m.part.length;
    for (const v of p) { m.pos.push(...v); m.nor.push(...n); m.uv.push(0, 0); m.mat.push(...material); m.part.push(0); }
    for (let i = 2; i < p.length; i++) m.idx.push(base, base + i - 1, base + i);
  };
  add(outline.map(([x, y]) => [x, y, z1]), [0, 0, 1]);
  outline.forEach(([x, y], i) => {
    const [u, v] = outline[(i + 1) % outline.length];
    const l = Math.hypot(u - x, v - y);
    add([[x, y, z0], [u, v, z0], [u, v, z1], [x, y, z1]], [(v - y) / l, (x - u) / l, 0]);
  });
  return m;
}
/** Capped cylinder from a to b. */
function rod(a: V3, b: V3, r: number, sides: number, material: Material): Mesh {
  const m = empty();
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(...d);
  const n: V3 = [d[0] / l, d[1] / l, d[2] / l];
  const u0 = cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
  const ul = Math.hypot(...u0);
  const u: V3 = [u0[0] / ul, u0[1] / ul, u0[2] / ul], v = cross(n, u);
  for (let i = 0; i < sides; i++) for (const e of [a, b]) {
    const f = (i / sides) * Math.PI * 2;
    const q = [0, 1, 2].map((k) => u[k] * Math.cos(f) + v[k] * Math.sin(f));
    m.pos.push(...q.map((x, k) => e[k] + x * r)); m.nor.push(...q); m.uv.push(0, 0); m.mat.push(...material); m.part.push(0);
  }
  for (let i = 0; i < sides; i++) { const p = i * 2, q = ((i + 1) % sides) * 2; m.idx.push(p, q, p + 1, q, q + 1, p + 1); }
  return m;
}
/** Clock hand: tapered, with a counterweight, pointing `turn` clockwise from twelve. */
function hand(turn: number, length: number, width: number, z: number): Mesh {
  const c = Math.cos(turn), s = Math.sin(turn);
  const shape: [number, number][] = [[0, length], [-width * 0.55, length * 0.72], [-width * 0.3, length * 0.62], [-width * 0.42, 0], [-width * 0.7, -length * 0.2], [width * 0.7, -length * 0.2], [width * 0.42, 0], [width * 0.3, length * 0.62], [width * 0.55, length * 0.72]];
  return plate(shape.map(([x, y]) => [x * c + y * s, 1.03 + y * c - x * s]), z, z + 0.012, hex('16304c', 0.24, 0.75));
}

const SCULPTURES: Record<string, Recipe> = {
  glacial: { file: 'glacial-dreams.glb', size: (w) => 1.25 / w, tris: 11000, refine: 0.07, seat: [/jamb|door$/, 0], paint: metals },
  fondue: { file: 'fondue-caquelon.glb', size: (w) => 1.2 / w, tris: 10000, paint: metals },
  key: { file: 'ornate-key.glb', size: (_, h) => 1.65 / h, tris: 12500, paint: metals,
    // small struts, so the rosette no longer floats inside the bow
    extra: () => join(([[0.18, 0, 0.25, 0], [-0.18, 0, -0.25, 0], [0, 0.18, 0, 0.3], [0, -0.18, 0, -0.3]] as const).map(([a, b, c, d]) => rod([a, 1.35 + b, 0], [c, 1.35 + d, 0], 0.009, 8, BRASS))) },
  wheel: { file: 'dream-wheel.glb', size: (_, h) => 1.8 / h, tris: 13000, seat: [/A-frame/, 0.035], paint: metals },
  clock: { file: 'soft-time-clock.glb', size: (_, h) => 1.6 / h, tris: 9500, crease: 40, budget: 11500, refine: 0.16, paint: metals,
    // the source hands are single faces turned away from the viewer: rebuilt as solid blued steel, ten past ten
    keep: (p) => !/^(Hour|Minute)$/.test(p.name),
    extra: () => join([hand(-0.96, 0.3, 0.075, 0.128), hand(1.05, 0.43, 0.055, 0.143)]) },
  house: { file: 'alpine-house.glb', size: (w) => 1.25 / w, tris: 10500, crease: 50, refine: 0.09, paint: metals },
  wc: {
    file: 'wc-monument.glb', size: (_, h) => 1.55 / h, tris: 12500, pre: 45000, shift: /aper/, paint: metals,
    keep: (p) => /ceramic|WC seat|WC water|seat lid|Seat hinge|Lid hinge|Cistern|Flush|Paper holder|paper/.test(p.name),
  },
};

async function sculpture(name: string, r: Recipe): Promise<void> {
  const { parts, images } = await load(r.file);
  const chosen = parts.filter(r.keep ?? (() => true));
  for (const p of chosen) {
    let paint = r.paint?.(p);
    if (!paint && p.image >= 0) {
      const s = (await sharp(images[p.image]).stats()).channels;
      paint = [toLinear(s[0].mean / 255), toLinear(s[1].mean / 255), toLinear(s[2].mean / 255), p.mesh.mat[3], 0];
    }
    if (r.shift?.test(p.name)) for (let i = 0; i < p.mesh.pos.length; i += 3) p.mesh.pos[i] -= 0.26;
    if (r.seat?.[0].test(p.name)) {
      const drop = bounds(p.mesh).lo[1] - r.seat[1];
      for (let i = 1; i < p.mesh.pos.length; i += 3) if (p.mesh.pos[i] < 0.12) p.mesh.pos[i] -= drop;
    }
    if (paint) for (let i = 0; i < p.mesh.mat.length; i++) p.mesh.mat[i] = paint[i % 5];
  }
  for (const p of chosen) { orient(p.mesh); rightSideOut(p.mesh); }
  let m = join([...chosen.map((p) => p.mesh), ...(r.extra ? [r.extra()] : [])]);
  place(m, r.yaw ?? 0, r.size);
  m = weld(m);
  if (r.pre) m = simplify(m, r.pre, 0.002);
  m = weld(cull(m));
  m = simplify(m, r.tris, r.error ?? 0.02, r.normals);
  if (r.crease) m = smoothNormals(m, r.crease);
  if (r.refine) m = refine(m, r.refine, r.budget ?? 13000);
  place(m, 0, () => 1);
  occlude(m, r.reach ?? 0.45, r.ao ?? 1);
  await pack(name, m, 0);
}

/* ---------------------------------------------------- scanned, textured */

type Raw = { data: Uint8Array; w: number; h: number };
async function raw(b: Buffer): Promise<Raw> {
  const { data, info } = await sharp(b).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}
const image = (l: Loaded, name: RegExp): Promise<Raw> => raw(l.images[l.names.findIndex((n) => name.test(n))]);

/** Folds a normal map into the colour map as cavity shading: creases darken, ridges catch light. */
function cavity(colour: Raw, normal: Raw, amount: number): Uint8Array {
  const { w, h } = colour;
  const out = new Uint8Array(w * h * 3);
  const at = (x: number, y: number, c: number) => normal.data[(clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)) * 3 + c] / 127.5 - 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let curve = 0;
    for (const [r, k] of [[1, 1], [2, 0.8], [4, 0.6]]) curve += (at(x + r, y, 0) - at(x - r, y, 0) + at(x, y - r, 1) - at(x, y + r, 1)) * k;
    const f = clamp(1 + curve * amount, 0.42, 1.3);
    for (let c = 0; c < 3; c++) out[(y * w + x) * 3 + c] = Math.min(255, colour.data[(y * w + x) * 3 + c] * f);
  }
  return out;
}
/** Per-vertex roughness/metalness from a packed map. */
function surface(m: Mesh, map: Raw, metal: boolean): void {
  for (let i = 0; i < m.part.length; i++) {
    const x = Math.floor(clamp(m.uv[i * 2]) * (map.w - 1)), y = Math.floor(clamp(m.uv[i * 2 + 1]) * (map.h - 1));
    let g = 0, b = 0, n = 0;
    for (let v = Math.max(0, y - 3); v <= Math.min(map.h - 1, y + 3); v++) for (let u = Math.max(0, x - 3); u <= Math.min(map.w - 1, x + 3); u++) { g += map.data[(v * map.w + u) * 3 + 1]; b += map.data[(v * map.w + u) * 3 + 2]; n++; }
    m.mat.splice(i * 5, 5, 1, 1, 1, g / n / 255, metal ? b / n / 255 : 0);
  }
}
const wrap = (m: Mesh): void => { for (let i = 0; i < m.uv.length; i++) if (m.uv[i] < 0 || m.uv[i] > 1) m.uv[i] -= Math.floor(m.uv[i]); };

type Scan = { file: string; yaw: number; size: Recipe['size']; tris: number; albedo: number; metal?: boolean; gain?: number; roughness?: number };
const SCANS: Record<string, Scan> = {
  whale: { file: 'ph/bronze_whale_statue.glb', yaw: -Math.PI / 2, size: (w, _, d) => 1.28 / Math.max(w, d), tris: 6000, albedo: 0.2, metal: true, gain: 1.35 },
  horse: { file: 'ph/horse_statue_01.glb', yaw: 0, size: (_, h) => 1.3 / h, tris: 9500, albedo: 0.6 },
  bust: { file: 'ph/marble_bust_01.glb', yaw: 0, size: (_, h) => 0.82 / h, tris: 9800, albedo: 0.5, gain: 1.12 },
};
async function scan(name: string, r: Scan): Promise<void> {
  const l = await load(r.file);
  // maps come in the order normal, colour, occlusion/roughness/metalness
  const [normal, colour, packed] = await Promise.all(l.images.map(raw));
  const { w: W, h: H } = colour;
  const sheet = Buffer.from(cavity(colour, normal, 0.2)).map((v) => Math.min(255, v * (r.gain ?? 1)));
  for (const p of l.parts) { wrap(p.mesh); surface(p.mesh, packed, !!r.metal); }
  const webp = await sharp(sheet, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 84, effort: 6, smartSubsample: true }).toBuffer();
  await writeFile(new URL(`${name}.webp`, OUT), webp);
  for (const p of l.parts) orient(p.mesh);
  let m = join(l.parts.map((p) => p.mesh));
  place(m, r.yaw, r.size);
  m = weld(cull(weld(m)));
  m = simplify(m, r.tris, 0.02, 0.35);
  place(m, 0, () => 1);
  occlude(m, 0.4, 1, r.albedo);
  await pack(name, m, 1, webp.length);
}

/* ------------------------------------------------------------ pot plants */

const POT_W = 512;
/** Right half of a plant atlas: cast concrete above, potting soil below. */
function potTexture(sheet: Buffer, W: number): void {
  const n = noise2(21);
  for (let y = 0; y < 512; y++) for (let x = 0; x < POT_W; x++) {
    const u = x / POT_W, soil = y >= 336;
    let c: number[];
    if (soil) {
      const v = (y - 336) / 176 * 0.34;
      const g = n(u * 46, v * 46, 46), f = n(u * 110, v * 110, 110), b = n(u * 9, v * 9, 9);
      const k = 0.35 + 0.75 * g * (0.5 + f * 0.7) + 0.2 * b;
      c = [92 * k, 70 * k, 52 * k];
      if (g > 0.86) c = [132 + 40 * f, 122 + 36 * f, 108 + 30 * f];    // perlite and grit
    } else {
      const v = y / 336 * 0.4;
      const cloud = n(u * 4, v * 4, 4) * 0.5 + n(u * 9, v * 9, 9) * 0.3 + n(u * 24, v * 24, 24) * 0.2;
      const grain = n(u * 256, v * 256, 256) * 0.6 + n(u * 128, v * 128, 128) * 0.4;
      const pore = n(u * 70, v * 70, 70) > 0.93 ? 0.74 : 1;
      const line = Math.exp(-(((y % 112) - 4) ** 2) / 3) * 0.1;         // faint casting rings
      const k = (0.8 + 0.3 * cloud + (grain - 0.5) * 0.12 - line) * pore;
      c = [172 * k, 167 * k, 158 * k];
    }
    const o = (y * W + 512 + x) * 4;
    for (let k = 0; k < 3; k++) sheet[o + k] = clamp(c[k], 0, 255);
    sheet[o + 3] = 255;
  }
}
/** Turned pot with a soft lip, filled with soil. */
function pot(radius: number, foot: number, height: number): Mesh {
  const wall = 0.028, soil = height - 0.05;
  const profile: [number, number][] = [[foot * 0.94, 0], [foot, 0.012], [foot + (radius - foot) * 0.36, height * 0.25], [foot + (radius - foot) * 0.68, height * 0.52], [foot + (radius - foot) * 0.9, height * 0.8], [radius, height - 0.008], [radius - 0.006, height], [radius - wall + 0.006, height], [radius - wall, height - 0.008], [radius - wall - 0.004, soil - 0.01]];
  const m = empty();
  const sides = 40;
  let along = 0;
  profile.forEach(([r, y], i) => {
    const a = profile[Math.max(0, i - 1)], b = profile[Math.min(profile.length - 1, i + 1)];
    if (i) along += Math.hypot(r - a[0], y - a[1]);
    let nx = b[1] - a[1], ny = a[0] - b[0];
    const l = Math.hypot(nx, ny); nx /= l; ny /= l;
    for (let s = 0; s <= sides; s++) {
      const f = (s / sides) * Math.PI * 2;
      m.pos.push(Math.sin(f) * r, y, Math.cos(f) * r); m.nor.push(Math.sin(f) * nx, ny, Math.cos(f) * nx);
      m.uv.push(0.503 + (s / sides) * 0.494, 0.01 + clamp(along / (height + 0.1)) * 0.63); m.mat.push(1, 1, 1, 0.82, 0); m.part.push(0);
    }
    if (i) for (let s = 0; s < sides; s++) { const p = (i - 1) * (sides + 1) + s, q = p + sides + 1; m.idx.push(p, p + 1, q, p + 1, q + 1, q); }
  });
  const e = empty();
  const rings = 4, R = radius - wall;
  for (let k = 0; k <= rings; k++) for (let s = 0; s < 24; s++) {
    const f = (s / 24) * Math.PI * 2, r = (k / rings) * R;
    e.pos.push(Math.sin(f) * r, soil + 0.022 * (1 - (k / rings) ** 2) + 0.006 * Math.sin(f * 5 + k * 2) * (k % rings ? 1 : 0), Math.cos(f) * r); e.nor.push(0, 1, 0);
    e.uv.push(0.75 + (Math.sin(f) * r / R) * 0.17, 0.832 + (Math.cos(f) * r / R) * 0.155); e.mat.push(1, 1, 1, 0.97, 0); e.part.push(0);
    if (k) { const p = (k - 1) * 24 + s, q = (k - 1) * 24 + ((s + 1) % 24); e.idx.push(p, p + 24, q, q, p + 24, q + 24); }
  }
  append(m, e);
  return m;
}

type Plant = { file: string; colour: RegExp; mask: [lo: number, hi: number] | null; scale: number; pieces: [part: string, turn: number, x: number, z: number, scale: number][]; pot: [number, number, number]; tris: number; gain: number; outward: number };
const PLANTS: Record<string, Plant> = {
  calathea: { file: 'ph/calathea_orbifolia_01.glb', colour: /_diff/, mask: null, scale: 1.55, pieces: [['_a', 0, 0, 0, 1], ['_b', 2.2, 0.03, -0.02, 1.05]], pot: [0.235, 0.17, 0.42], tris: 7500, gain: 1.25, outward: 0.25 },
  fern: { file: 'ph/fern_02.glb', colour: /_diff/, mask: [200, 246], scale: 1.12, pieces: [['_b', 0, 0, 0, 1], ['_c', 1.9, 0, 0, 0.95]], pot: [0.225, 0.165, 0.46], tris: 6000, gain: 1.3, outward: 0.4 },
};
async function plant(name: string, r: Plant): Promise<void> {
  const l = await load(r.file);
  const W = 1024, H = 512, sheet = Buffer.alloc(W * H * 4);
  const colour = await image(l, r.colour), rough = await image(l, /_rough/), normal = await image(l, /_nor_gl/);
  const baked = cavity(colour, normal, 0.3);
  for (let y = 0; y < H; y++) for (let x = 0; x < 512; x++) {
    const i = y * 512 + x, o = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) sheet[o + c] = Math.min(255, baked[i * 3 + c] * r.gain);
    // the sources lost their alpha channel; the roughness map still outlines the fronds
    sheet[o + 3] = r.mask ? 255 * (1 - clamp((rough.data[i * 3 + 1] - r.mask[0]) / (r.mask[1] - r.mask[0]))) : 255;
  }
  if (r.mask) bleed(sheet, W, H, 120);
  potTexture(sheet, W);
  const webp = await sharp(sheet, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 80, alphaQuality: 80, effort: 6, exact: true, smartSubsample: true }).toBuffer();
  await writeFile(new URL(`${name}.webp`, OUT), webp);
  let leaves = empty();
  for (const [suffix, turn, x, z, k] of r.pieces) {
    const m = l.parts.find((p) => p.name.endsWith(suffix))!.mesh;
    wrap(m);
    const { lo, hi } = bounds(m);
    // the root is where the lowest vertices are, not the centre of the leaf spread
    let rx = 0, rz = 0, n = 0;
    for (let i = 0; i < m.pos.length; i += 3) if (m.pos[i + 1] < lo[1] + (hi[1] - lo[1]) * 0.12) { rx += m.pos[i]; rz += m.pos[i + 2]; n++; }
    const c = Math.cos(turn), s = Math.sin(turn), q = r.scale * k;
    for (let i = 0; i < m.pos.length; i += 3) {
      const [a, b] = [m.pos[i] - rx / n, m.pos[i + 2] - rz / n];
      m.pos[i] = (c * a + s * b) * q + x; m.pos[i + 2] = (c * b - s * a) * q + z; m.pos[i + 1] = (m.pos[i + 1] - lo[1]) * q - 0.02;
      const [u, v] = [m.nor[i], m.nor[i + 2]];
      m.nor[i] = c * u + s * v; m.nor[i + 2] = c * v - s * u;
    }
    for (let i = 0; i < m.uv.length; i += 2) m.uv[i] = clamp(m.uv[i], 0.002, 0.998) / 2;
    for (let i = 0; i < m.part.length; i++) m.mat.splice(i * 5, 5, 1, 1, 1, 0.55, 0);
    append(leaves, m);
  }
  leaves = simplify(weld(leaves), r.tris, 0.03, 0.2);
  const [radius, foot, height] = r.pot;
  for (let i = 0; i < leaves.pos.length; i += 3) {
    leaves.pos[i + 1] += height - 0.03;
    const o: V3 = [leaves.pos[i], leaves.pos[i + 1] - height + 0.1, leaves.pos[i + 2]];
    const lo = Math.hypot(...o) || 1;
    // leaf cards are lit from both sides: turn normals up/outwards
    const f = leaves.nor[i + 1] < 0 ? -1 : 1;
    const v = [0, 1, 2].map((k) => leaves.nor[i + k] * f + (o[k] / lo) * r.outward);
    const lv = Math.hypot(...v) || 1;
    for (let k = 0; k < 3; k++) leaves.nor[i + k] = v[k] / lv;
  }
  const vessel = pot(radius, foot, height);
  const m = join([vessel, leaves]);
  occlude(m, 0.35, 0.8, 0.25, true);
  await pack(name, m, 3, webp.length, 12);
}

/* ------------------------------------------------------------------- tree */

/** Cuts everything below y = 0 so the base is exactly at the ground. */
function ground(m: Mesh): void {
  for (let i = 1; i < m.pos.length; i += 3) if (m.pos[i] < 0) m.pos[i] = 0;
  const keep: number[] = [];
  for (let t = 0; t < m.idx.length; t += 3) if ([0, 1, 2].some((k) => m.pos[m.idx[t + k] * 3 + 1] > 0)) keep.push(m.idx[t], m.idx[t + 1], m.idx[t + 2]);
  m.idx = keep;
}
async function tree(): Promise<void> {
  const webp = await treeTexture();
  await writeFile(new URL('tree.webp', OUT), webp);
  for (const small of [false, true]) {
    const m = buildTree(small);
    ground(m);
    place(m, 0, (_, h) => 6.2 / h);
    await pack(small ? 'tree-s' : 'tree', m, 3, webp.length, 12);
  }
}

/* ------------------------------------------------------------------- main */

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
await mkdir(OUT, { recursive: true });
const only = process.argv.slice(2);
const wanted = (n: string) => !only.length || only.includes(n);
for (const [name, recipe] of Object.entries(SCULPTURES)) if (wanted(name)) { console.log(name); await sculpture(name, recipe); }
for (const [name, r] of Object.entries(SCANS)) if (wanted(name)) { console.log(name); await scan(name, r); }
for (const [name, r] of Object.entries(PLANTS)) if (wanted(name)) { console.log(name); await plant(name, r); }
if (wanted('tree')) { console.log('tree'); await tree(); }
console.table(rows);
