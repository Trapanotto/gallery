// Light of the open storage and the conservation studio, path traced once: node tools/bake/depot.mjs [rays]
// Writes public/depot/light.webp (red: storage lamps, green: studio lamps, blue: openness of a surface),
// public/depot/air.webp (the same lamps in the open room, six directions) and lib/museum/depot-charts.json.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DEPOT, DEPOT_BRUSHES, GRID, STRIPS, SURF } from '../../lib/museum/depot-spec.ts';
import { boxesOf, caster, chartJobs, facesOf, insideAny, lerp3, placeCharts, randomiser, soften, spread } from './boxes.mjs';

const SIZE = 1024, HIGH = 512, SCALE = 0.5;
const S = SURF, BASE = { [S.concrete]: 0.4, [S.resin]: 0.3, [S.steel]: 0.75, [S.dark]: 0.8, [S.wood]: 0.3, [S.lamp]: 0.6, [S.ply]: 0.45, [S.card]: 0.8, [S.wall]: 0.8, [S.drawer]: 0.85, [S.slab]: 0.85 };
const tone = (c) => (((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11) / 255;
const faces = facesOf(DEPOT_BRUSHES);
const boxes = boxesOf(DEPOT_BRUSHES, (b) => BASE[b.mat] * tone(b.color) ** 2.2, S.lamp);
const inside = (p) => insideAny(boxes, p);
const { cast, hit } = caster(boxes);
const { rnd, reseed } = randomiser();

const groups = [0, 1].map((g) => STRIPS.filter((s) => s.group === g));
/** Light of one group of strips at a point, by one random spot on one of them. */
function lamps(g, x, y, z, n, turn = Math.floor(rnd() * 64)) {
  const list = groups[g], s = list[turn % list.length], up = rnd() < 0.25;
  const px = s.x0 + rnd() * (s.x1 - s.x0), py = up ? s.y + 0.08 : s.y - 0.01, pz = s.z + (rnd() - 0.5) * 0.14;
  const dx = px - x, dy = py - y, dz = pz - z, r = Math.hypot(dx, dy, dz) || 1e-3;
  const here = n ? (dx * n[0] + dy * n[1] + dz * n[2]) / r : 1, there = (up ? -dy : dy) / r;
  if (here <= 0 || there <= 0) return 0;
  if (cast(x, y, z, dx / r, dy / r, dz / r, r - 0.012, true) < r - 0.012) return 0;
  return ((up ? 0.9 : 1.6) * list.length * (s.x1 - s.x0) * here * there) / (r * r + 0.02);
}
/** Follows light back from a point in one direction; adds what arrives, by group, to out. */
function walk(x, y, z, dx, dy, dz, w, out, at) {
  for (let bounce = 0; bounce < 6; bounce++) {
    const d = cast(x, y, z, dx, dy, dz, 60, false);
    if (!hit.box) return;
    const n = hit.n, alb = hit.box.alb;
    x += dx * d + n[0] * 2e-3; y += dy * d + n[1] * 2e-3; z += dz * d + n[2] * 2e-3;
    w *= alb;
    out[at] += w * Math.min(6, lamps(0, x, y, z, n)); out[at + 1] += w * Math.min(6, lamps(1, x, y, z, n));
    if (bounce > 1 && rnd() < 0.35) return; else if (bounce > 1) w /= 0.65;
    const u = rnd(), b = rnd() * 6.283, e = 1 - 2 * u, q = Math.sqrt(1 - e * e);
    dx = n[0] + q * Math.cos(b); dy = n[1] + e; dz = n[2] + q * Math.sin(b);
    const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
  }
}
function surface(p, n, rays) {
  const out = new Float64Array(3), o = [p[0] + n[0] * 2e-3, p[1] + n[1] * 2e-3, p[2] + n[2] * 2e-3];
  const a = Math.abs(n[1]) > 0.9, u = a ? [1, 0, 0] : [-n[2], 0, n[0]], v = a ? [0, 0, 1] : [0, 1, 0];
  const direct = 480;
  for (let i = 0; i < direct; i++) { out[0] += lamps(0, ...o, n, i) / direct; out[1] += lamps(1, ...o, n, i) / direct; }
  const turn = rnd() * 6.283;
  for (let i = 0; i < rays; i++) {
    const r2 = (i + rnd()) / rays, b = i * 2.399963 + turn, r = Math.sqrt(r2), h = Math.sqrt(1 - r2), c = Math.cos(b) * r, s = Math.sin(b) * r;
    const d = [u[0] * c + v[0] * s + n[0] * h, u[1] * c + v[1] * s + n[1] * h, u[2] * c + v[2] * s + n[2] * h];
    out[2] += Math.min(1, cast(...o, ...d, 1.2, false) / 1.2) / rays;
    walk(...o, ...d, 1 / rays, out, 0);
  }
  return out;
}
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const cell = (i, j, k) => [Math.min(DEPOT.w - 0.04, Math.max(0.04, (i / (GRID.nx - 1)) * DEPOT.w)), Math.min(DEPOT.h - 0.05, Math.max(0.05, (j / (GRID.ny - 1)) * DEPOT.h)), Math.min(DEPOT.d - 0.04, Math.max(0.04, (k / (GRID.nz - 1)) * DEPOT.d))];

if (!isMainThread) {
  const { jobs, rays } = workerData;
  for (const job of jobs) {
    reseed(job.id * 7919 + 17);
    if (job.slice !== undefined) { // one level of the grid
      const res = new Float32Array(GRID.nx * GRID.nz * 12), ok = new Uint8Array(GRID.nx * GRID.nz);
      for (let k = 0; k < GRID.nz; k++) for (let i = 0; i < GRID.nx; i++) {
        const p = cell(i, job.slice, k), q = k * GRID.nx + i;
        if (inside(p)) continue;
        ok[q] = 1;
        DIRS.forEach((n, d) => { const s = surface([p[0] - n[0] * 2e-3, p[1] - n[1] * 2e-3, p[2] - n[2] * 2e-3], n, rays); res[q * 12 + d * 2] = s[0]; res[q * 12 + d * 2 + 1] = s[1]; });
      }
      parentPort.postMessage({ ...job, res, ok });
      continue;
    }
    const res = new Float32Array(job.w * job.h * 3), ok = new Uint8Array(job.w * job.h), f = faces[job.id], [a, b, c, d] = f.corners;
    for (let j = 0; j < job.h; j++) for (let i = 0; i < job.w; i++) {
      const u = Math.min(0.995, Math.max(0.005, i / (job.w - 1))), v = Math.min(0.995, Math.max(0.005, j / (job.h - 1)));
      const p = lerp3(lerp3(a, b, u), lerp3(d, c, u), v), k = j * job.w + i, n = f.n;
      const q = [p[0] + n[0] * 4e-3, p[1] + n[1] * 4e-3, p[2] + n[2] * 4e-3];
      if (inside(q) || q[0] < 0 || q[0] > DEPOT.w || q[2] < 0 || q[2] > DEPOT.d || q[1] < 0 || q[1] > DEPOT.h) continue;
      ok[k] = 1;
      res.set(surface(p, n, rays), k * 3);
    }
    parentPort.postMessage({ ...job, res, ok });
  }
} else {
  const rays = Number(process.argv[2] ?? 160), started = Date.now();
  const shell = (p) => p[0] < 0 || p[0] > DEPOT.w || p[2] < 0 || p[2] > DEPOT.d || p[1] < 0 || p[1] > DEPOT.h;
  const jobs = chartJobs(faces.map((f) => ({ ...f, ghost: DEPOT_BRUSHES[f.brush].ghost })), (p) => shell(p) || inside(p), { finer: 1.8, most: 400 }).filter((j) => !DEPOT_BRUSHES[faces[j.id].brush].ghost);
  const place = placeCharts(jobs, SIZE, HIGH);
  const charts = jobs.map((j) => [j.id, ...place[j.id], j.w, j.h]);
  for (let j = 0; j < GRID.ny; j++) jobs.push({ id: 100000 + j, slice: j, w: GRID.nx, h: GRID.nz });
  const atlas = new Float32Array(SIZE * HIGH * 3), AW = GRID.nx * GRID.ny, AH = GRID.nz * 6, air = Buffer.alloc(AW * AH * 3);
  const code = (v) => Math.round(255 * Math.sqrt(Math.min(1, Math.max(0, v * SCALE))));
  const store = ({ id, slice, w, h, res, ok }) => {
    if (slice !== undefined) {
      spread(w, h, res, ok, 12);
      for (let c = 0; c < 12; c++) { const soft = soften(w, h, res, 12, c, 0.7, 1); for (let k = 0; k < h; k++) for (let i = 0; i < w; i++) air[(((c >> 1) * GRID.nz + k) * AW + slice * GRID.nx + i) * 3 + (c & 1)] = code(soft[k * w + i]); }
      return;
    }
    spread(w, h, res, ok, 3);
    const [ax, ay] = place[id];
    for (let c = 0; c < 3; c++) { const soft = w * h > 5000 ? soften(w, h, res, 3, c, 14, 5) : soften(w, h, res, 3, c, 1.6); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) atlas[((ay + j) * SIZE + ax + i) * 3 + c] = soft[j * w + i]; }
  };
  // Spread evenly: big charts first, always to the thread with the least to do
  const threads = 5, load = Array.from({ length: threads }, () => ({ n: 0, jobs: [] }));
  for (const j of [...jobs].sort((a, b) => b.w * b.h - a.w * a.h)) { const t = load.reduce((a, b) => (b.n < a.n ? b : a)); t.jobs.push(j); t.n += j.w * j.h * (j.slice === undefined ? 1 : 6); }
  await Promise.all(load.map((t) => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { rays, jobs: t.jobs } });
    w.on('message', store); w.on('error', reject); w.on('exit', resolve);
  })));
  const px = Buffer.alloc(SIZE * HIGH * 3);
  for (let k = 0; k < SIZE * HIGH; k++) { px[k * 3] = code(atlas[k * 3]); px[k * 3 + 1] = code(atlas[k * 3 + 1]); px[k * 3 + 2] = Math.round(255 * atlas[k * 3 + 2]); }
  mkdirSync(new URL('../../public/depot/', import.meta.url), { recursive: true });
  const write = (name, w, h, data) => {
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-i', '-', '-c:v', 'libwebp', '-lossless', '1', '-quality', '90', '-compression_level', '6', fileURLToPath(new URL(`../../public/depot/${name}`, import.meta.url))], { input: data });
    if (r.status) throw new Error(String(r.stderr));
  };
  write('light.webp', SIZE, HIGH, px);
  write('air.webp', AW, AH, air);
  writeFileSync(new URL('../../lib/museum/depot-charts.json', import.meta.url), JSON.stringify({ size: SIZE, high: HIGH, scale: SCALE, charts }));
  let top = 0, mean = 0, count = 0; for (let k = 0; k < SIZE * HIGH; k++) { const v = atlas[k * 3]; if (v) { top = Math.max(top, v); mean += v; count++; } }
  console.log(`done in ${((Date.now() - started) / 1000).toFixed(0)} s, storage light up to ${top.toFixed(2)}, on average ${(mean / count).toFixed(3)}`);
}
