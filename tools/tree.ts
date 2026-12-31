// The atrium tree: a multi-stem, airy olive-like crown grown by space
// colonisation, plus its hand-drawn (procedural SVG) bark and leaf atlas.
import sharp from 'sharp';
import type { Mesh, V3 } from './models.ts';

export function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/* --------------------------------------------------------------- skeleton */

type Node = { p: V3; parent: number; children: number[]; r: number };
// overlapping foliage clouds: [x, y, z, horizontal radius, vertical radius]
const CLOUDS = [
  [-1.75, 3.3, 0.55, 0.78, 0.38], [1.75, 3.55, 0.5, 0.8, 0.4], [0.2, 3.35, -1.75, 0.8, 0.4], [0.45, 3.2, 1.6, 0.74, 0.36],
  [-1.15, 4.3, -0.85, 0.8, 0.42], [1.2, 4.5, -0.75, 0.76, 0.4], [-0.75, 4.35, 1.0, 0.74, 0.4], [0.75, 4.85, 0.6, 0.72, 0.4],
  [-0.35, 5.25, -0.1, 0.78, 0.42], [0.2, 5.8, -0.2, 0.5, 0.3],
];
const CENTRE: V3 = [0, 4.1, 0];

function grow(): Node[] {
  const rnd = random(4711);
  const nodes: Node[] = [];
  const push = (p: V3, parent: number): number => {
    nodes.push({ p, parent, children: [], r: 0 });
    if (parent >= 0) nodes[parent].children.push(nodes.length - 1);
    return nodes.length - 1;
  };
  const step = 0.11;
  // four stems leave the same foot, sway, and hand over to the crown
  for (const [angle, lean, height, sway] of [[0.35, 0.62, 2.55, 0.7], [2.35, 0.78, 2.35, -0.9], [4.25, 0.6, 2.6, 0.8]]) {
    let parent = -1;
    const n = Math.round(height / step);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const out = 0.1 + lean * (0.25 * t + 0.75 * t * t) + 0.05 * Math.sin(t * 7 + angle);
      const a = angle + sway * t * (1 - 0.35 * t);
      parent = push([Math.cos(a) * out, t * height - 0.12, Math.sin(a) * out], parent);
    }
  }
  let points: V3[] = [];
  while (points.length < 560) {
    const [x, y, z, h, v] = CLOUDS[(rnd() * CLOUDS.length) | 0];
    const d = unit([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]);
    const r = rnd() ** 0.42;
    points.push([x + d[0] * h * r, y + d[1] * v * r, z + d[2] * h * r]);
  }
  for (let round = 0; round < 90 && points.length; round++) {
    const pull = new Map<number, V3>();
    for (const q of points) {
      let best = -1, bd = 2.2;
      nodes.forEach((n, i) => { if (n.p[1] < 1.6) return; const d = len(add(q, n.p, -1)); if (d < bd) { bd = d; best = i; } });
      if (best < 0) continue;
      const u = unit(add(q, nodes[best].p, -1));
      pull.set(best, add(pull.get(best) ?? [0, 0, 0], u));
    }
    if (!pull.size) break;
    for (const [i, u] of pull) {
      const from = nodes[i];
      const back = from.parent >= 0 ? unit(add(from.p, nodes[from.parent].p, -1)) : [0, 1, 0] as V3;
      // inertia keeps limbs flowing, the small lift keeps them graceful
      const d = unit(add(add(add(unit(u), back, 0.55), [0, 1, 0], 0.1), [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], 0.28));
      const p = add(from.p, d, step);
      if (from.children.length < 3 && !from.children.some((c) => len(add(nodes[c].p, p, -1)) < step * 0.4)) push(p, i);
    }
    points = points.filter((q) => !nodes.some((n) => len(add(q, n.p, -1)) < 0.26));
  }
  // relax kinks
  for (let k = 0; k < 4; k++) for (const n of nodes) {
    if (n.parent < 0 || !n.children.length) continue;
    const c = nodes[n.children.reduce((a, b) => (nodes[a].r >= nodes[b].r ? a : b))].p, q = nodes[n.parent].p;
    n.p = [0, 1, 2].map((i) => n.p[i] * 0.5 + (q[i] + c[i]) * 0.25) as V3;
  }
  // pipe model: a limb carries the cross-section of its twigs
  const E = 2.05;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    n.r = n.children.length ? (n.children.reduce((s, c) => s + nodes[c].r ** E, 0) + 0.0028 ** E) ** (1 / E) : 0.0052;
  }
  return nodes;
}

/* ------------------------------------------------------------------ atlas */

// atlas layout (1024 square): bark column on the left, four sprigs on the right
const BARK = 232, MARGIN = 12, CELL_W = 390, CELL_H = 512, CELL_X = 1024 - CELL_W * 2;
const leafCell = (i: number) => ({ u: (CELL_X + (i % 2) * CELL_W + 5) / 1024, v: ((i >> 1) * CELL_H + 7) / 1024, w: (CELL_W - 10) / 1024, h: (CELL_H - 14) / 1024 });

function leafPath(l: number, w: number, bend: number): string {
  // base at the origin, tip along -y; `bend` bows the midrib sideways
  const f = (v: number) => v.toFixed(1);
  return `M0 0C${f(-w * 0.62 + bend * 0.2)} ${f(-l * 0.2)} ${f(-w * 0.7 + bend * 0.7)} ${f(-l * 0.68)} ${f(bend)} ${f(-l)}C${f(w * 0.66 + bend * 0.7)} ${f(-l * 0.66)} ${f(w * 0.62 + bend * 0.2)} ${f(-l * 0.2)} 0 0Z`;
}

function sprig(seed: number): string {
  const rnd = random(seed);
  const W = CELL_W, H = CELL_H;
  type Leaf = { x: number; y: number; a: number; l: number; w: number; depth: number };
  const leaves: Leaf[] = [];
  let twigs = '';
  const twig = (x: number, y: number, a: number, length: number, width: number, order: number): void => {
    const steps = Math.max(5, Math.round(length / 17));
    const curve = (rnd() - 0.5) * 0.9 / steps;
    let path = `M${x.toFixed(1)} ${y.toFixed(1)}`;
    for (let i = 1; i <= steps; i++) {
      a += curve + (rnd() - 0.5) * 0.09;
      x += Math.sin(a) * (length / steps); y -= Math.cos(a) * (length / steps);
      path += `L${x.toFixed(1)} ${y.toFixed(1)}`;
      const t = i / steps;
      if (order < 2 && i > 1 && i < steps - 1 && rnd() < (order ? 0.12 : 0.6)) twig(x, y, a + (i % 2 ? 1 : -1) * (0.55 + rnd() * 0.4), length * (0.62 - t * 0.3) * (0.8 + rnd() * 0.4), width * 0.6, order + 1);
      if (t > (order ? 0.12 : 0.3)) for (const side of [-1, 1]) if (rnd() < (order ? 0.47 : 0.45)) {
        const l = (56 + rnd() * 30) * (1 - 0.25 * t);
        leaves.push({ x, y, a: a + side * (0.55 + rnd() * 0.55) * (1 - t * 0.35), l, w: l * (0.26 + rnd() * 0.1), depth: rnd() });
      }
    }
    leaves.push({ x, y, a: a + (rnd() - 0.5) * 0.3, l: 60 + rnd() * 18, w: 19, depth: 1 });
    twigs += `<path d="${path}" fill="none" stroke="#5d4f3a" stroke-width="${width.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  };
  twig(W / 2, H - 9, (rnd() - 0.5) * 0.12, H * 0.66, 5.5, 0);
  leaves.sort((a, b) => a.depth - b.depth);
  let out = '', defs = '';
  let id = 0;
  const inside = (l: Leaf) => {
    const x = l.x + Math.sin(l.a) * l.l, y = l.y - Math.cos(l.a) * l.l;
    return x > 9 && x < W - 9 && y > 12 && y < H - 12 && l.x > 9 && l.x < W - 9;
  };
  let halfway = false;
  for (const l of leaves) {
    if (!inside(l)) continue;
    if (!halfway && l.depth > 0.35) { out += twigs; halfway = true; }
    const silver = rnd() < 0.16;              // some leaves show their pale underside
    const hue = silver ? 88 + rnd() * 14 : 72 + rnd() * 22;
    const sat = silver ? 11 + rnd() * 6 : 22 + rnd() * 13;
    const light = (silver ? 52 : 28 + rnd() * 9) * (0.68 + 0.42 * l.depth);
    const c = (dl: number, ds = 0, dh = 0) => `hsl(${(hue + dh).toFixed(0)} ${(sat + ds).toFixed(0)}% ${(light + dl).toFixed(1)}%)`;
    const g = `g${seed}_${id++}`;
    const bend = (rnd() - 0.5) * l.w * 0.9;
    const flip = rnd() < 0.5 ? 1 : -1;
    defs += `<linearGradient id="${g}" x1="${flip > 0 ? 0 : 1}" y1="0" x2="${flip > 0 ? 1 : 0}" y2="0.25"><stop offset="0" stop-color="${c(8, 2, -5)}"/><stop offset="0.47" stop-color="${c(2)}"/><stop offset="0.53" stop-color="${c(-5)}"/><stop offset="1" stop-color="${c(-1)}"/></linearGradient>`;
    const d = leafPath(l.l, l.w, bend);
    let veins = '';
    for (let k = 1; k < 6; k++) {
      const t = k / 7;
      const w = l.w * 0.42 * Math.sin(Math.PI * Math.min(1, t * 1.05)) + 1;
      const cx = bend * t * t;
      veins += `M${cx.toFixed(1)} ${(-l.l * t).toFixed(1)}l${(-w).toFixed(1)} ${(-l.l * 0.09).toFixed(1)}M${cx.toFixed(1)} ${(-l.l * t).toFixed(1)}l${w.toFixed(1)} ${(-l.l * 0.09).toFixed(1)}`;
    }
    const at = `translate(${l.x.toFixed(1)} ${l.y.toFixed(1)}) rotate(${((l.a * 180) / Math.PI).toFixed(1)})`;
    // soft contact shadow on the leaves behind (clipped to them by the alpha step later)
    out += `<g transform="${at}"><path d="${d}" fill="url(#${g})" stroke="${c(-12)}" stroke-width="0.8"/><path d="${veins}" stroke="${c(9, -6)}" stroke-opacity=".34" stroke-width=".8" fill="none"/><path d="M0 3Q${(bend * 0.25).toFixed(1)} ${(-l.l * 0.5).toFixed(1)} ${(bend * 0.92).toFixed(1)} ${(-l.l * 0.93).toFixed(1)}" stroke="${c(19, -8)}" stroke-width="1.5" fill="none"/></g>`;
  }
  return `<defs>${defs}</defs>${out}`;
}

/** Smooth value noise, periodic in x with `px` cells. */
export function noise2(seed: number): (x: number, y: number, px: number) => number {
  const h = (x: number, y: number) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  return (x, y, px) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const s = fx * fx * (3 - 2 * fx), t = fy * fy * (3 - 2 * fy);
    const w = (v: number) => ((v % px) + px) % px;
    const a = h(w(xi), yi), b = h(w(xi + 1), yi), c = h(w(xi), yi + 1), d = h(w(xi + 1), yi + 1);
    return a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
  };
}

/** Fills colour under transparent texels from their nearest covered neighbours (pyramid push-pull). */
export function bleed(px: Uint8Array | Buffer, w: number, h: number, cut = 90): void {
  type Level = { w: number; h: number; d: Float32Array };
  const base: Level = { w, h, d: new Float32Array(w * h * 4) };
  for (let i = 0; i < w * h; i++) { const a = px[i * 4 + 3] >= cut ? 1 : 0; for (let k = 0; k < 3; k++) base.d[i * 4 + k] = px[i * 4 + k] * a; base.d[i * 4 + 3] = a; }
  const levels = [base];
  while (levels.at(-1)!.w > 1 && levels.at(-1)!.h > 1) {
    const s = levels.at(-1)!, n: Level = { w: s.w >> 1, h: s.h >> 1, d: new Float32Array((s.w >> 1) * (s.h >> 1) * 4) };
    for (let y = 0; y < n.h; y++) for (let x = 0; x < n.w; x++) for (let k = 0; k < 4; k++) { const o = (y * 2 * s.w + x * 2) * 4 + k; n.d[(y * n.w + x) * 4 + k] = (s.d[o] + s.d[o + 4] + s.d[o + s.w * 4] + s.d[o + s.w * 4 + 4]) / 4; }
    levels.push(n);
  }
  for (let i = 0; i < w * h; i++) {
    if (px[i * 4 + 3] >= cut) continue;
    const x = i % w, y = (i / w) | 0;
    for (let l = 1; l < levels.length; l++) {
      const s = levels[l], o = (Math.min(s.h - 1, y >> l) * s.w + Math.min(s.w - 1, x >> l)) * 4;
      if (s.d[o + 3] > 0) { for (let k = 0; k < 3; k++) px[i * 4 + k] = s.d[o + k] / s.d[o + 3]; break; }
    }
  }
}

export async function treeTexture(): Promise<Buffer> {
  const S = 1024;
  const out = Buffer.alloc(S * S * 4);
  for (let i = 0; i < 4; i++) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CELL_W * 2}" height="${CELL_H * 2}" viewBox="0 0 ${CELL_W} ${CELL_H}">${sprig(101 + i * 37)}</svg>`;
    const cell = await sharp(Buffer.from(svg)).resize(CELL_W, CELL_H, { kernel: 'mitchell' }).ensureAlpha().raw().toBuffer();
    for (let y = 0; y < CELL_H; y++) cell.copy(out, ((y + (i >> 1) * CELL_H) * S + CELL_X + (i % 2) * CELL_W) * 4, y * CELL_W * 4, (y + 1) * CELL_W * 4);
  }
  // bark: grey-brown, fissured lengthwise, lichen blotches; periodic in u
  const n = noise2(7);
  const height = (x: number, y: number): number => {
    const u = x / BARK, v = y / S;
    const warp = n(u * 4, v * 7, 4) * 1.3 + n(u * 8, v * 18, 8) * 0.5;
    const ridges = Math.abs(n(u * 13 + warp, v * 9 + warp, 13) * 2 - 1);
    const fine = n(u * 34 + warp * 2, v * 46, 34);
    return Math.min(1, ridges * 1.5) * 0.66 + fine * 0.24 + n(u * 90, v * 300, 90) * 0.14;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < BARK + MARGIN; x++) {
    const u = x / BARK, v = y / S, h = height(x, y);
    const relief = (h - height(x + 2, y + 1)) * 1.5;
    const lichen = Math.max(0, n(u * 5, v * 14, 5) * 0.7 + n(u * 17, v * 52, 17) * 0.4 - 0.62) * 1.9;
    const shade = 0.42 + 0.62 * h ** 0.8 + relief;
    const c = [138, 122, 102].map((k, i) => k + ([158, 160, 140][i] - k) * Math.min(1, lichen) + (n(u * 3, v * 5, 3) - 0.5) * [26, 20, 12][i]);
    const o = (y * S + x) * 4;
    for (let k = 0; k < 3; k++) out[o + k] = Math.max(0, Math.min(255, c[k] * shade));
    out[o + 3] = 255;
  }
  bleed(out, S, S);
  return sharp(out, { raw: { width: S, height: S, channels: 4 } }).webp({ quality: 74, alphaQuality: 70, effort: 6, exact: true, smartSubsample: true }).toBuffer();
}

/* ------------------------------------------------------------------- mesh */

export function buildTree(small: boolean): Mesh {
  const nodes = grow();
  const m: Mesh = { pos: [], nor: [], uv: [], mat: [], part: [], idx: [] };
  const vertex = (p: V3, n: V3, u: number, v: number, rough: number, tint: V3 = [1, 1, 1]): number => {
    m.pos.push(...p); m.nor.push(...n); m.uv.push(u, v); m.mat.push(...tint, rough, 0);
    return m.part.push(0) - 1;
  };

  // --- wood: follow the thickest child from every fork to get flowing limbs
  const thinnest = small ? 0.0125 : 0.0082;
  const started = new Set<number>();
  const limb = (from: number, first: number): void => {
    const chain = from >= 0 ? [from, first] : [first];
    for (let i = first; ;) {
      const next = nodes[i].children.filter((c) => nodes[c].r >= thinnest).sort((a, b) => nodes[b].r - nodes[a].r);
      for (const c of next.slice(1)) if (!started.has(c)) { started.add(c); queue.push([i, c]); }
      if (!next.length) break;
      chain.push(i = next[0]);
    }
    if (chain.length < 3) return;
    const radius = (i: number, k: number) => {
      const r = i === from ? nodes[first].r : nodes[i].r;
      const foot = from < 0 ? 1 + 0.75 * Math.exp(-Math.max(0, nodes[i].p[1]) * 5.5) : 1;
      return r * foot * (k === chain.length - 1 ? 0.35 : 1);
    };
    const r0 = radius(first, 1);
    const sides = small ? (r0 > 0.04 ? 6 : r0 > 0.02 ? 4 : 3) : r0 > 0.045 ? 10 : r0 > 0.026 ? 7 : r0 > 0.015 ? 5 : 3;
    const stride = small ? (r0 > 0.03 ? 4 : 5) : r0 > 0.026 ? 2 : 3;
    const rings = chain.filter((_, k) => k % stride === 0 || k === chain.length - 1);
    let side: V3 = [1, 0, 0], travelled = 0, previous: number[] = [];
    const vStart = ((first * 37) % 8) / 8;
    rings.forEach((i, k) => {
      const p = nodes[i].p, a = nodes[rings[Math.max(0, k - 1)]].p, b = nodes[rings[Math.min(rings.length - 1, k + 1)]].p;
      const d = unit(add(b, a, -1));
      side = unit(add(side, d, -dot(side, d)));
      const other = cross(d, side);
      if (k) travelled += len(add(p, a, -1));
      const r = radius(i, chain.indexOf(i));
      const drop = k ? (r - radius(rings[k - 1], chain.indexOf(rings[k - 1]))) / Math.max(0.01, len(add(p, a, -1))) : 0;
      // the bark column repeats by running back and forth over 1.5 m
      const wave = Math.abs((((travelled / 1.5 + vStart) % 2) + 2) % 2 - 1);
      const ring: number[] = [];
      for (let s = 0; s <= sides; s++) {
        const f = (s / sides) * Math.PI * 2;
        const q = add([side[0] * Math.cos(f), side[1] * Math.cos(f), side[2] * Math.cos(f)], other, Math.sin(f));
        const lump = r0 > 0.03 ? 1 + 0.07 * Math.sin(f * 2 + travelled * 3) + 0.05 * Math.sin(f * 3 - travelled * 5) : 1;
        ring.push(vertex(add(p, q, r * lump), unit(add(q, d, -drop)), ((s / sides) * BARK) / 1024 + 0.5 / 1024, 0.004 + wave * 0.992, 0.88));
      }
      if (k) for (let s = 0; s < sides; s++) m.idx.push(previous[s], previous[s + 1], ring[s], previous[s + 1], ring[s + 1], ring[s]);
      previous = ring;
    });
  };
  const queue: [number, number][] = nodes.flatMap((n, i) => (n.parent < 0 ? [[-1, i] as [number, number]] : []));
  for (let q = queue.shift(); q; q = queue.shift()) limb(...q);
  const wood = m.idx.length / 3;
  const woodVertices = m.part.length;

  // --- leaves: sprigs on the thin twigs
  const rnd = random(99);
  const hosts = nodes.map((_, i) => i).filter((i) => nodes[i].r < 0.0135 && nodes[i].p[1] > 2.6 && nodes[i].parent >= 0);
  type Card = { at: V3; dir: V3; size: number; roll: number; cell: number; tint: V3 };
  let cards: Card[] = [];
  const density = new Map<string, number>();
  const cellOf = (p: V3) => `${Math.floor(p[0] / 0.25)},${Math.floor(p[1] / 0.25)},${Math.floor(p[2] / 0.25)}`;
  for (let pass = 0; pass < 4; pass++) for (const i of hosts) {
    const n = nodes[i];
    if (pass && n.children.length && rnd() < 0.35) continue;
    const along = unit(add(n.p, nodes[n.parent].p, -1));
    const out = unit(add(n.p, CENTRE, -1));
    const wild: V3 = [rnd() * 2 - 1, rnd() * 1.4 - 0.7, rnd() * 2 - 1];
    const dir = unit(add(add(add(along, wild, n.children.length ? 1.0 : 0.5), out, 0.45), [0, -1, 0], 0.18));
    const warm = rnd();
    const v = 0.86 + rnd() * 0.28;
    cards.push({ at: n.p, dir, size: 0.37 + rnd() * 0.17, roll: rnd() * Math.PI, cell: (rnd() * 4) | 0, tint: [v * (0.93 + warm * 0.16), v, v * (1.02 - warm * 0.18)] });
  }
  // shuffle, then trim to the triangle budget
  for (let i = cards.length - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [cards[i], cards[j]] = [cards[j], cards[i]]; }
  const room = Math.floor(((small ? 3990 : 11900) - wood) / 4);
  const grid = cards.slice(0, 1500);
  for (const c of grid) for (const t of [0.3, 0.75]) { const k = cellOf(add(c.at, c.dir, c.size * t)); density.set(k, (density.get(k) ?? 0) + 0.5 * (1500 / grid.length)); }
  cards = cards.slice(0, small ? Math.min(room, 640) : room);
  console.log(`   tree: ${nodes.length} nodes, ${wood} wood tris, ${hosts.length} hosts, ${cards.length} cards`);

  /** Light reaching p from direction-weighted sky, through the leaf density. */
  const openness = (p: V3, n: V3, wrap: number): number => {
    let sum = 0, total = 0;
    for (let i = 0; i < 26; i++) {
      const y = 1 - (i + 0.5) / 13, r = Math.sqrt(1 - y * y), f = i * 2.39996;
      const d: V3 = [Math.cos(f) * r, y, Math.sin(f) * r];
      const w = Math.max(0, dot(d, n) * (1 - wrap) + wrap) * (0.65 + 0.35 * y);
      if (w <= 0) continue;
      let depth = 0;
      for (let t = 0.22; t < 2.6; t += 0.25) depth += density.get(cellOf(add(p, d, t))) ?? 0;
      sum += w * Math.exp(-depth * 0.115);
      total += w;
    }
    return sum / total;
  };

  const scale = small ? 1.5 : 1;
  for (const c of cards) {
    const size = c.size * scale, w = size * (CELL_W / CELL_H);
    const at = small ? add(c.at, c.dir, -size * 0.16) : c.at;
    const helper: V3 = Math.abs(c.dir[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    const a = unit(cross(c.dir, helper)), b = cross(a, c.dir);
    const roll = c.roll * 0.9 - 0.45 * Math.PI;      // mostly facing up, like real sprays reaching for light
    let across = unit(add([a[0] * Math.cos(roll), a[1] * Math.cos(roll), a[2] * Math.cos(roll)], b, Math.sin(roll)));
    const face = cross(across, c.dir);
    const { u, v, w: cw, h: ch } = leafCell(c.cell);
    const rows: number[][] = [];
    const twist = (c.roll % 1) * 0.7 - 0.35;
    for (let r = 0; r <= 2; r++) {
      const t = r / 2;
      const droop = -size * 0.24 * t * t;
      const mid = add(add(add(at, c.dir, size * t), [0, 1, 0], droop), face, size * 0.1 * Math.sin(t * Math.PI));
      across = unit(add(across, face, twist * t));
      const row: number[] = [];
      for (const s of [-1, 1]) {
        const p = add(mid, across, (s * w) / 2);
        // shading normal: outwards from the crown, with a hint of the card itself
        const o = unit([(p[0] - CENTRE[0]) / 2.5, (p[1] - CENTRE[1]) / 1.9, (p[2] - CENTRE[2]) / 2.5]);
        const f = dot(face, o) < 0 ? -1 : 1;
        const n = unit(add(add(add(o, face, 0.42 * f), across, s * 0.22), [0, 1, 0], 0.12));
        const light = openness(p, n, 0.35);
        const k = 0.2 + 0.95 * light;
        row.push(vertex(p, n, u + cw * (s < 0 ? 0 : 1), v + ch * (1 - t), 0.74, c.tint.map((q) => Math.min(1, q * k)) as V3));
      }
      rows.push(row);
    }
    for (let r = 0; r < 2; r++) m.idx.push(rows[r][0], rows[r][1], rows[r + 1][0], rows[r][1], rows[r + 1][1], rows[r + 1][0]);
  }
  for (let i = 0; i < woodVertices; i++) {
    const p = m.pos.slice(i * 3, i * 3 + 3) as V3, n = m.nor.slice(i * 3, i * 3 + 3) as V3;
    const k = 0.25 + 0.75 * openness(p, n, 0.2);
    for (let q = 0; q < 3; q++) m.mat[i * 5 + q] *= Math.min(1, k * (p[1] < 0.4 ? 0.72 + 0.7 * Math.max(0, p[1]) : 1));
  }
  return m;
}
