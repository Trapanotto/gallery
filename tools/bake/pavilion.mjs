// Light of the lake pavilion, path traced once: node tools/bake/pavilion.mjs [rays]
// Writes public/landscape/pavilion.webp (three pictures stacked: sun seen directly at the three hours,
// sun after bouncing, sky | lamps | openness) and lib/museum/pavilion-charts.json. Needs ffmpeg on PATH.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { BRUSHES, ISLAND, ISLAND_TREES, LAMP, LANTERN, MAT, islandHeight } from '../../lib/museum/pavilion-spec.ts';
import { SUN_DIRECTIONS } from '../../lib/museum/outdoor-shading.ts';

const SIZE = 512, HIGH = 640, GROUND = 224, GROUND_M = 30;
const ALBEDO = { [MAT.stone]: 0.42, [MAT.larch]: 0.26, [MAT.plaster]: 0.76, [MAT.oak]: 0.28, [MAT.lining]: 0.38, [MAT.shingle]: 0.2, [MAT.bronze]: 0.1, [MAT.lamp]: 0.6, [MAT.picture]: 0.35, [MAT.paper]: 0.8 };

// A face: origin, two edges, normal. Sloped faces are parallelograms or, on gables, trapezoids
const faces = [];
BRUSHES.forEach((b, brush) => {
  const [x0, x1] = b.x, [z0, z1] = b.z, [b0, b1, t0, t1] = b.y;
  const add = (corners, n) => faces.push({ brush, corners, n, mat: b.mat, density: b.density });
  const k = (t1 - t0) / (x1 - x0), kb = (b1 - b0) / (x1 - x0), l = Math.hypot(1, k), lb = Math.hypot(1, kb);
  // corners: a (u0 v0), b (u1 v0), c (u1 v1), d (u0 v1)
  add([[x0, t0, z1], [x1, t1, z1], [x1, t1, z0], [x0, t0, z0]], [-k / l, 1 / l, 0]);
  add([[x0, b0, z0], [x1, b1, z0], [x1, b1, z1], [x0, b0, z1]], [kb / lb, -1 / lb, 0]);
  add([[x0, b0, z1], [x1, b1, z1], [x1, t1, z1], [x0, t0, z1]], [0, 0, 1]);
  add([[x1, b1, z0], [x0, b0, z0], [x0, t0, z0], [x1, t1, z0]], [0, 0, -1]);
  add([[x1, b1, z1], [x1, b1, z0], [x1, t1, z0], [x1, t1, z1]], [1, 0, 0]);
  add([[x0, b0, z0], [x0, b0, z1], [x0, t0, z1], [x0, t0, z0]], [-1, 0, 0]);
});
const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const boxes = BRUSHES.map((b) => {
  const [x0, x1] = b.x, w = x1 - x0;
  return { x0, x1, z0: b.z[0], z1: b.z[1], lo: Math.min(b.y[0], b.y[1]), hi: Math.max(b.y[2], b.y[3]), b0: b.y[0], kb: (b.y[1] - b.y[0]) / w, t0: b.y[2], kt: (b.y[3] - b.y[2]) / w, alb: ALBEDO[b.mat], lamp: b.mat === MAT.lamp };
});
const inside = (p) => boxes.some((b) => p[0] > b.x0 && p[0] < b.x1 && p[2] > b.z0 && p[2] < b.z1 && p[1] > b.b0 + b.kb * (p[0] - b.x0) && p[1] < b.t0 + b.kt * (p[0] - b.x0));

// ---- tracing
let hitN = [0, 0, 0], hitBox = null;
function trace(ox, oy, oz, dx, dy, dz, far, any, lampsBlock) {
  let best = far; hitBox = null;
  const ix = 1 / dx, iz = 1 / dz;
  for (const b of boxes) {
    if (b.lamp && !lampsBlock) continue;
    let a = (b.x0 - ox) * ix, c = (b.x1 - ox) * ix, axis = 0;
    let t0 = Math.min(a, c), t1 = Math.max(a, c);
    a = (b.z0 - oz) * iz; c = (b.z1 - oz) * iz;
    const z0 = Math.min(a, c), z1 = Math.max(a, c);
    if (z0 > t0) { t0 = z0; axis = 2; } if (z1 < t1) t1 = z1;
    if (t0 >= t1 || t1 <= 0 || t0 >= best) continue;
    // sloping top and bottom: outside when f > 0
    let f = oy - b.t0 - b.kt * (ox - b.x0), g = dy - b.kt * dx;
    if (Math.abs(g) < 1e-12) { if (f > 0) continue; } else { const t = -f / g; if (g < 0) { if (t > t0) { t0 = t; axis = 3; } } else if (t < t1) t1 = t; }
    f = b.b0 + b.kb * (ox - b.x0) - oy; g = b.kb * dx - dy;
    if (Math.abs(g) < 1e-12) { if (f > 0) continue; } else { const t = -f / g; if (g < 0) { if (t > t0) { t0 = t; axis = 4; } } else if (t < t1) t1 = t; }
    if (t0 >= t1 || t0 <= 1e-4 || t0 >= best) continue;
    best = t0; hitBox = b;
    if (any) return best;
    if (axis === 0) hitN = [dx > 0 ? -1 : 1, 0, 0];
    else if (axis === 2) hitN = [0, 0, dz > 0 ? -1 : 1];
    else if (axis === 3) { const l = Math.hypot(1, b.kt); hitN = [-b.kt / l, 1 / l, 0]; }
    else { const l = Math.hypot(1, b.kb); hitN = [b.kb / l, -1 / l, 0]; }
  }
  return best;
}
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

let seed = 1;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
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
      if (!hitBox && !ground) { out[6] += w * crowns(x, y, z, dx, dy, dz); if (!bounce) out[8] += w; break; }
      if (!bounce && d > 1.2) out[8] += w * Math.min(1, (d - 1.2) / 6);
      const nn = hitBox ? hitN : [0, 1, 0], alb = hitBox ? hitBox.alb : 0.16;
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
    seed = job.id * 7919 + 17;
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
  const jobs = [];
  faces.forEach((f, id) => {
    const [a, b, c, d] = f.corners, density = f.density ?? 16;
    const wide = Math.max(len(a, b), len(d, c)), high = Math.max(len(a, d), len(b, c));
    const w = Math.min(200, Math.max(2, Math.round(wide * density) + 1)), h = Math.min(200, Math.max(2, Math.round(high * density) + 1));
    // Faces that lie wholly against another piece are never seen
    let seen = false;
    for (let j = 0; j <= 12 && !seen; j++) for (let i = 0; i <= 12 && !seen; i++) {
      const p = lerp3(lerp3(a, b, (i + 0.5) / 13), lerp3(d, c, (i + 0.5) / 13), (j + 0.5) / 13);
      if (!inside([p[0] + f.n[0] * 4e-3, p[1] + f.n[1] * 4e-3, p[2] + f.n[2] * 4e-3])) seen = true;
    }
    if (seen) jobs.push({ id, w, h });
  });
  // Shelves, tallest first; the ground sits in the corner
  const place = {};
  let x = GROUND + 1, y = 0, shelf = 0;
  for (const j of [...jobs].sort((p, q) => q.h - p.h || q.w - p.w)) {
    if (x + j.w > SIZE) { y += shelf + 1; shelf = 0; x = y < GROUND + 1 ? GROUND + 1 : 0; }
    place[j.id] = [x, y]; shelf = Math.max(shelf, j.h); x += j.w + 1;
  }
  console.log(`${jobs.length} faces, ${jobs.reduce((s, j) => s + j.w * j.h, 0)} texels, atlas filled to row ${y + shelf} of ${HIGH}`);
  if (y + shelf > HIGH) throw new Error('atlas too small');
  for (let j = 0; j < GROUND; j++) jobs.push({ id: 100000 + j, ground: j, w: GROUND, h: 1 });

  const atlas = new Float32Array(SIZE * HIGH * 9);
  const threads = 5;
  // Texels hidden under a neighbour take the light of the nearest visible one
  const spread = (w, h, res, ok) => {
    {
      for (let pass = 0; pass < 200 && ok.includes(0); pass++) {
        const next = ok.slice();
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const k = j * w + i; if (ok[k]) continue;
          let n = 0; const sum = new Float64Array(9);
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= w || b >= h || !ok[b * w + a]) continue; n++; for (let c = 0; c < 9; c++) sum[c] += res[(b * w + a) * 9 + c]; }
          if (n) { for (let c = 0; c < 9; c++) res[k * 9 + c] = sum[c] / n; next[k] = 1; }
        }
        ok.set(next);
      }
    }
  };
  const groundRes = new Float32Array(GROUND * GROUND * 9), groundOk = new Uint8Array(GROUND * GROUND);
  const store = ({ id, ground, w, h, res, ok }) => {
    if (ground !== undefined) { groundRes.set(res, ground * GROUND * 9); groundOk.set(ok, ground * GROUND); return; }
    const [ax, ay] = place[id];
    spread(w, h, res, ok);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = (ay + j) * SIZE + ax + i; for (let c = 0; c < 9; c++) atlas[k * 9 + c] = res[(j * w + i) * 9 + c]; }
    for (let c = 3; c < 9; c++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let s = 0, t = 0;
      for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= w || b >= h) continue; const g = Math.exp(-(di * di + dj * dj) / 2.6); s += g * res[(b * w + a) * 9 + c]; t += g; }
      atlas[((ay + j) * SIZE + ax + i) * 9 + c] = s / t;
    }
  };
  await Promise.all(Array.from({ length: threads }, (_, t) => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { rays, jobs: jobs.filter((_, i) => i % threads === t) } });
    w.on('message', store); w.on('error', reject); w.on('exit', resolve);
  })));
  spread(GROUND, GROUND, groundRes, groundOk);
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
