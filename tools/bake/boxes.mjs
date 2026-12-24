// Shared by the bakes of rooms made of boxes with level or sloping tops: faces, ray casting, chart layout.

/** Faces in the order the meshes use as well: top, bottom, +z, -z, +x, -x. Corners: (u0 v0) (u1 v0) (u1 v1) (u0 v1). */
export function facesOf(brushes) {
  const faces = [];
  brushes.forEach((b, brush) => {
    const [x0, x1] = b.x, [z0, z1] = b.z, [b0, b1, t0, t1] = b.y;
    const add = (corners, n) => faces.push({ brush, corners, n, mat: b.mat, density: b.density });
    const k = (t1 - t0) / (x1 - x0), kb = (b1 - b0) / (x1 - x0), l = Math.hypot(1, k), lb = Math.hypot(1, kb);
    add([[x0, t0, z1], [x1, t1, z1], [x1, t1, z0], [x0, t0, z0]], [-k / l, 1 / l, 0]);
    add([[x0, b0, z0], [x1, b1, z0], [x1, b1, z1], [x0, b0, z1]], [kb / lb, -1 / lb, 0]);
    add([[x0, b0, z1], [x1, b1, z1], [x1, t1, z1], [x0, t0, z1]], [0, 0, 1]);
    add([[x1, b1, z0], [x0, b0, z0], [x0, t0, z0], [x1, t1, z0]], [0, 0, -1]);
    add([[x1, b1, z1], [x1, b1, z0], [x1, t1, z0], [x1, t1, z1]], [1, 0, 0]);
    add([[x0, b0, z0], [x0, b0, z1], [x0, t0, z1], [x0, t0, z0]], [-1, 0, 0]);
  });
  return faces;
}
export const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export const boxesOf = (brushes, albedo, lampMat) => brushes.map((b, i) => {
  const [x0, x1] = b.x, w = x1 - x0;
  return { x0, x1, z0: b.z[0], z1: b.z[1], lo: Math.min(b.y[0], b.y[1]), hi: Math.max(b.y[2], b.y[3]), b0: b.y[0], kb: (b.y[1] - b.y[0]) / w, t0: b.y[2], kt: (b.y[3] - b.y[2]) / w, alb: albedo(b, i), lamp: b.mat === lampMat };
});
export const insideAny = (boxes, p) => boxes.some((b) => p[0] > b.x0 && p[0] < b.x1 && p[2] > b.z0 && p[2] < b.z1 && p[1] > b.b0 + b.kb * (p[0] - b.x0) && p[1] < b.t0 + b.kt * (p[0] - b.x0));

function grow(list) {
  const n = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9 };
  for (const b of list) { n.x0 = Math.min(n.x0, b.x0); n.x1 = Math.max(n.x1, b.x1); n.y0 = Math.min(n.y0, b.lo); n.y1 = Math.max(n.y1, b.hi); n.z0 = Math.min(n.z0, b.z0); n.z1 = Math.max(n.z1, b.z1); }
  if (list.length <= 4) { n.list = list; return n; }
  const wx = n.x1 - n.x0, wy = n.y1 - n.y0, wz = n.z1 - n.z0;
  const mid = wx >= wy && wx >= wz ? (b) => b.x0 + b.x1 : wz >= wy ? (b) => b.z0 + b.z1 : (b) => b.lo + b.hi;
  const sorted = [...list].sort((p, q) => mid(p) - mid(q)), half = sorted.length >> 1;
  n.a = grow(sorted.slice(0, half)); n.b = grow(sorted.slice(half));
  return n;
}
const stack = new Array(64);
let depth = 0;

/** `cast` returns the distance to the nearest box and leaves its normal and the box in `hit`. */
export function caster(boxes) {
  const hit = { n: [0, 0, 0], box: null };
  const tree = boxes.length > 120 ? grow(boxes) : null;
  const cast = (ox, oy, oz, dx, dy, dz, far, any, lampsBlock) => {
    let best = far; hit.box = null;
    const ix = 1 / dx, iz = 1 / dz, iy = 1 / dy;
    if (tree) { stack[0] = tree; depth = 1; }
    for (let at = 0, list = tree ? null : boxes; ;) {
      if (tree) {
        if (!list || at >= list.length) {
          if (!depth) break;
          const n = stack[--depth];
          let a = (n.x0 - ox) * ix, c = (n.x1 - ox) * ix, lo = Math.min(a, c), hi = Math.max(a, c);
          a = (n.y0 - oy) * iy; c = (n.y1 - oy) * iy; lo = Math.max(lo, Math.min(a, c)); hi = Math.min(hi, Math.max(a, c));
          a = (n.z0 - oz) * iz; c = (n.z1 - oz) * iz; lo = Math.max(lo, Math.min(a, c)); hi = Math.min(hi, Math.max(a, c));
          if (lo > hi || hi < 0 || lo >= best) continue;
          if (n.list) { list = n.list; at = 0; } else { stack[depth++] = n.a; stack[depth++] = n.b; }
          continue;
        }
      } else if (at >= list.length) break;
      const b = list[at++];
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
      best = t0; hit.box = b;
      if (any) return best;
      if (axis === 0) hit.n = [dx > 0 ? -1 : 1, 0, 0];
      else if (axis === 2) hit.n = [0, 0, dz > 0 ? -1 : 1];
      else if (axis === 3) { const l = Math.hypot(1, b.kt); hit.n = [-b.kt / l, 1 / l, 0]; }
      else { const l = Math.hypot(1, b.kb); hit.n = [b.kb / l, -1 / l, 0]; }
    }
    return best;
  };
  return { cast, hit };
}

/** Small seeded generator, so that a bake gives the same picture every time. */
export function randomiser() {
  let seed = 1;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { rnd, reseed: (s) => { seed = s; } };
}

/** One chart per face that can be seen at all. */
export function chartJobs(faces, inside, { finer = 1, most = 200 } = {}) {
  const jobs = [];
  faces.forEach((f, id) => {
    const [a, b, c, d] = f.corners, density = (f.density ?? 16) * finer;
    const wide = Math.max(len(a, b), len(d, c)), high = Math.max(len(a, d), len(b, c));
    const w = Math.min(most, Math.max(2, Math.round(wide * density) + 1)), h = Math.min(most, Math.max(2, Math.round(high * density) + 1));
    let seen = false;
    for (let j = 0; j <= 12 && !seen; j++) for (let i = 0; i <= 12 && !seen; i++) {
      const p = lerp3(lerp3(a, b, (i + 0.5) / 13), lerp3(d, c, (i + 0.5) / 13), (j + 0.5) / 13);
      if (!inside([p[0] + f.n[0] * 4e-3, p[1] + f.n[1] * 4e-3, p[2] + f.n[2] * 4e-3])) seen = true;
    }
    if (seen) jobs.push({ id, w, h });
  });
  return jobs;
}
/** Shelves, tallest first; a square of `corner` texels at the origin stays free. */
export function placeCharts(jobs, size, high, corner = 0) {
  const place = {};
  let x = corner ? corner + 1 : 0, y = 0, shelf = 0;
  for (const j of [...jobs].sort((p, q) => q.h - p.h || q.w - p.w)) {
    if (x + j.w > size) { y += shelf + 1; shelf = 0; x = corner && y < corner + 1 ? corner + 1 : 0; }
    place[j.id] = [x, y]; shelf = Math.max(shelf, j.h); x += j.w + 1;
  }
  console.log(`${jobs.length} faces, ${jobs.reduce((s, j) => s + j.w * j.h, 0)} texels, atlas filled to row ${y + shelf} of ${high}`);
  if (y + shelf > high) throw new Error('atlas too small');
  return place;
}
/** Texels hidden under a neighbour take the light of the nearest visible one. */
export function spread(w, h, res, ok, channels) {
  for (let pass = 0; pass < 200 && ok.includes(0); pass++) {
    const next = ok.slice();
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i; if (ok[k]) continue;
      let n = 0; const sum = new Float64Array(channels);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= w || b >= h || !ok[b * w + a]) continue; n++; for (let c = 0; c < channels; c++) sum[c] += res[(b * w + a) * channels + c]; }
      if (n) { for (let c = 0; c < channels; c++) res[k * channels + c] = sum[c] / n; next[k] = 1; }
    }
    ok.set(next);
  }
}
/** Gaussian over one chart. */
export function soften(w, h, res, channels, c, width = 2.6, reach = 2) {
  const out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let s = 0, t = 0;
    for (let dj = -reach; dj <= reach; dj++) for (let di = -reach; di <= reach; di++) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= w || b >= h) continue; const g = Math.exp(-(di * di + dj * dj) / width); s += g * res[(b * w + a) * channels + c]; t += g; }
    out[j * w + i] = s / t;
  }
  return out;
}
