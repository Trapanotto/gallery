// Light of the lake pavilion, path traced once: node tools/bake/pavilion.mjs [rays]
// Writes public/landscape/pavilion.webp (three pictures stacked: sun seen directly at the three hours,
// sun after bouncing, sky | lamps | openness) and lib/museum/pavilion-charts.json. Needs ffmpeg on PATH.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { boxesOf, caster, chartJobs, facesOf, insideAny, lerp3, placeCharts, randomiser, soften, spread } from './boxes.mjs';
import { BRUSHES, ISLAND, ISLAND_TREES, LAMP, LANTERN, MAT, islandHeight } from '../../lib/museum/pavilion-spec.ts';
import { SUN_DIRECTIONS } from '../../lib/museum/outdoor-shading.ts';

const SIZE = 512, HIGH = 640, GROUND = 224, GROUND_M = 30;
const ALBEDO = { [MAT.stone]: 0.42, [MAT.larch]: 0.26, [MAT.plaster]: 0.76, [MAT.oak]: 0.28, [MAT.lining]: 0.38, [MAT.shingle]: 0.2, [MAT.bronze]: 0.1, [MAT.lamp]: 0.6, [MAT.picture]: 0.35, [MAT.paper]: 0.8 };

const faces = facesOf(BRUSHES);
const boxes = boxesOf(BRUSHES, (b) => ALBEDO[b.mat], MAT.lamp);
const inside = (p) => insideAny(boxes, p);
const { cast: trace, hit } = caster(boxes);
/** Share of light the birch crowns let through. */
function crowns(ox, oy, oz, dx, dy, dz) {
  let pass = 1;
  for (const t of ISLAND_TREES) {
    const cx = t.x - ox, cy = (t.crown - oy) / 1.55, cz = t.z - oz, ey = dy / 1.55, dd = dx * dx + ey * ey + dz * dz;
    const b = (cx * dx + cy * ey + cz * dz) / dd, q = cx * cx + cy * cy + cz * cz - b * b * dd;
    if (b > 0 && q < t.r * t.r) pass *= Math.exp(-1.25 * Math.sqrt(1 - q / (t.r * t.r)));
  }
  return pass;
}
const suns = ['morning', 'golden', 'evening'].map((m) => {
  const d = SUN_DIRECTIONS[m], l = Math.hypot(...d), c = Math.cos(ISLAND.turn), s = Math.sin(ISLAND.turn);
  return [(d[0] * c - d[2] * s) / l, d[1] / l, (d[0] * s + d[2] * c) / l];
});

const { rnd, reseed } = randomiser();
function lampAt(p, n) {
  // The tube counts for four fifths, the lantern for the rest
  let q, power;
  if (rnd() < 0.5) { q = [LAMP.x[0] + rnd() * (LAMP.x[1] - LAMP.x[0]), LAMP.y, LAMP.z]; power = 3.4; }
  else { q = [LANTERN[0], LANTERN[1], LANTERN[2] + 0.06]; power = 0.75; }
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], r = Math.hypot(...d), c = (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / r;
  if (c <= 0) return 0;
  if (trace(p[0] + n[0] * 1e-3, p[1] + n[1] * 1e-3, p[2] + n[2] * 1e-3, d[0] / r, d[1] / r, d[2] / r, r - 0.03, true) < r - 0.03) return 0;
  return (2 * power * c) / (r * r + 0.04);
}
/** [sun ×3, bounced sun ×3, sky, lamps, openness] at a point. */
function shade(p, n, rays) {
  const out = new Float64Array(9);
  const o = [p[0] + n[0] * 2e-3, p[1] + n[1] * 2e-3, p[2] + n[2] * 2e-3];
  const t = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let ux = t[1] * n[2] - t[2] * n[1], uy = t[2] * n[0] - t[0] * n[2], uz = t[0] * n[1] - t[1] * n[0]; const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  const vx = n[1] * uz - n[2] * uy, vy = n[2] * ux - n[0] * uz, vz = n[0] * uy - n[1] * ux;
  suns.forEach((s, m) => {
    if (s[0] * n[0] + s[1] * n[1] + s[2] * n[2] <= 0) return;
    for (let i = 0; i < 12; i++) {
      const d = [s[0] + (rnd() - 0.5) * 0.02, s[1] + (rnd() - 0.5) * 0.02, s[2] + (rnd() - 0.5) * 0.02];
      const w = [o[0] + (rnd() - 0.5) * 0.04 * (1 - Math.abs(n[0])), o[1] + (rnd() - 0.5) * 0.04 * (1 - Math.abs(n[1])), o[2] + (rnd() - 0.5) * 0.04 * (1 - Math.abs(n[2]))];
      if (trace(...w, ...d, 60, true) >= 60) out[m] += crowns(...w, ...d) / 12;
    }
  });
  for (let i = 0; i < 24; i++) out[7] += lampAt(p, n) / 24;
  const turn = rnd() * 6.283;
  for (let i = 0; i < rays; i++) {
    const r2 = (i + rnd()) / rays, a = i * 2.399963 + turn, r = Math.sqrt(r2), h = Math.sqrt(1 - r2);
    let dx = (ux * Math.cos(a) + vx * Math.sin(a)) * r + n[0] * h, dy = (uy * Math.cos(a) + vy * Math.sin(a)) * r + n[1] * h, dz = (uz * Math.cos(a) + vz * Math.sin(a)) * r + n[2] * h;
    let x = o[0], y = o[1], z = o[2], w = 1 / rays;
    for (let bounce = 0; bounce < 4; bounce++) {
      let far = 60, ground = false;
      if (dy < 0) { const tg = (-0.55 - y) / dy; if (tg > 0 && tg < far) { far = tg; ground = true; } }
      const d = trace(x, y, z, dx, dy, dz, far, false);
      if (!hit.box && !ground) { out[6] += w * crowns(x, y, z, dx, dy, dz); if (!bounce) out[8] += w; break; }
      if (!bounce && d > 1.2) out[8] += w * Math.min(1, (d - 1.2) / 6);
      const nn = hit.box ? hit.n : [0, 1, 0], alb = hit.box ? hit.box.alb : 0.16;
      x += dx * d + nn[0] * 1e-3; y += dy * d + nn[1] * 1e-3; z += dz * d + nn[2] * 1e-3;
      w *= alb;
      const m = Math.floor(rnd() * 3), s = suns[m], c = s[0] * nn[0] + s[1] * nn[1] + s[2] * nn[2];
      if (c > 0 && trace(x, y, z, s[0], s[1], s[2], 60, true) >= 60) out[3 + m] += w * 3 * c * crowns(x, y, z, ...s);
      out[7] += w * lampAt([x, y, z], nn);
      if (ground && Math.hypot(x, z) > 11) { out[6] += (w / alb) * 0.3; break; } // the lake gives back some sky
      const u = rnd(), b = rnd() * 6.283, e = 1 - 2 * u, q = Math.sqrt(1 - e * e);
      dx = nn[0] + q * Math.cos(b); dy = nn[1] + e; dz = nn[2] + q * Math.sin(b);
      const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    }
  }
  return out;
}

const groundAt = (i, j) => {
  const x = ((i + 0.5) / GROUND - 0.5) * GROUND_M, z = ((j + 0.5) / GROUND - 0.5) * GROUND_M, e = 0.1;
  const nx = islandHeight(x - e, z) - islandHeight(x + e, z), nz = islandHeight(x, z - e) - islandHeight(x, z + e), l = Math.hypot(nx, 2 * e, nz);
  return [[x, islandHeight(x, z), z], [nx / l, (2 * e) / l, nz / l]];
};

if (!isMainThread) {
  const { jobs, rays } = workerData;
  for (const job of jobs) {
    reseed(job.id * 7919 + 17);
    const res = new Float32Array(job.w * job.h * 9), ok = new Uint8Array(job.w * job.h);
    for (let j = 0; j < job.h; j++) for (let i = 0; i < job.w; i++) {
      let p, n;
      if (job.ground !== undefined) [p, n] = groundAt(i, job.ground);
      else {
        const f = faces[job.id], [a, b, c, d] = f.corners;
        const u = Math.min(0.995, Math.max(0.005, i / (job.w - 1))), v = Math.min(0.995, Math.max(0.005, j / (job.h - 1)));
        p = lerp3(lerp3(a, b, u), lerp3(d, c, u), v); n = f.n;
      }
      const k = j * job.w + i;
      if (inside([p[0] + n[0] * 4e-3, p[1] + n[1] * 4e-3, p[2] + n[2] * 4e-3])) continue;
      if (job.ground === undefined && p[1] > -1 && Math.hypot(p[0], p[2]) > 5 && p[1] < islandHeight(p[0], p[2]) - 0.01) continue; // buried

      ok[k] = 1;
      res.set(shade(p, n, rays), k * 9);
    }
    parentPort.postMessage({ id: job.id, ground: job.ground, w: job.w, h: job.h, res, ok });
  }
} else {
  const rays = Number(process.argv[2] ?? 220), started = Date.now();
  const jobs = chartJobs(faces, inside);
  const place = placeCharts(jobs, SIZE, HIGH, GROUND);
  for (let j = 0; j < GROUND; j++) jobs.push({ id: 100000 + j, ground: j, w: GROUND, h: 1 });

  const atlas = new Float32Array(SIZE * HIGH * 9);
  const threads = 5;
  const groundRes = new Float32Array(GROUND * GROUND * 9), groundOk = new Uint8Array(GROUND * GROUND);
  const store = ({ id, ground, w, h, res, ok }) => {
    if (ground !== undefined) { groundRes.set(res, ground * GROUND * 9); groundOk.set(ok, ground * GROUND); return; }
    const [ax, ay] = place[id];
    spread(w, h, res, ok, 9);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = (ay + j) * SIZE + ax + i; for (let c = 0; c < 9; c++) atlas[k * 9 + c] = res[(j * w + i) * 9 + c]; }
    for (let c = 3; c < 9; c++) { const soft = soften(w, h, res, 9, c); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) atlas[((ay + j) * SIZE + ax + i) * 9 + c] = soft[j * w + i]; }
  };
  await Promise.all(Array.from({ length: threads }, (_, t) => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { rays, jobs: jobs.filter((_, i) => i % threads === t) } });
    w.on('message', store); w.on('error', reject); w.on('exit', resolve);
  })));
  spread(GROUND, GROUND, groundRes, groundOk, 9);
  for (let j = 0; j < GROUND; j++) atlas.set(groundRes.subarray(j * GROUND * 9, (j + 1) * GROUND * 9), j * SIZE * 9);
  const px = Buffer.alloc(SIZE * HIGH * 3 * 3);
  const SCALE = [1, 1, 1, 2, 2, 2, 1, 0.5, 1];
  for (let k = 0; k < SIZE * HIGH; k++) for (let c = 0; c < 9; c++) {
    px[(Math.floor(c / 3) * SIZE * HIGH + k) * 3 + (c % 3)] = Math.round(255 * Math.sqrt(Math.min(1, Math.max(0, atlas[k * 9 + c] * SCALE[c]))));
  }
  const file = fileURLToPath(new URL('../../public/landscape/pavilion.webp', import.meta.url));
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${SIZE}x${HIGH * 3}`, '-i', '-', '-c:v', 'libwebp', '-lossless', '1', '-quality', '90', '-compression_level', '6', file], { input: px });
  if (r.status) throw new Error(String(r.stderr));
  const charts = jobs.filter((j) => j.ground === undefined).map((j) => [j.id, ...place[j.id], j.w, j.h]);
  writeFileSync(new URL('../../lib/museum/pavilion-charts.json', import.meta.url), JSON.stringify({ size: SIZE, high: HIGH, ground: GROUND, groundM: GROUND_M, charts }));
  console.log(`done in ${((Date.now() - started) / 1000).toFixed(0)} s`);
}
