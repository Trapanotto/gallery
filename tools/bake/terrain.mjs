// Bakes the alpine valley around the museum: node tools/bake/terrain.mjs [previewDir]
// Macro shape → two rounds of droplet erosion → height, normal, cover and
// per-mood sun visibility maps in public/landscape. Needs ffmpeg on PATH.
import { spawnSync } from 'node:child_process';
import { encodeHeightRGB, ENTRY_SIZE, packEntryHeights } from '../../lib/museum/height-codec.ts';
import path from 'node:path';

const SIZE = 1400;          // metres covered
const X0 = -700, Z0 = -900; // north-west corner
const LAKE_Y = -1.6;
const PAD_Y = -1.14;
const SUN = { morning: [0.66, 0.46, 0.58], golden: [-0.80, 0.27, 0.46], evening: [-0.35, 0.34, -0.80] };

let seed = 20261223;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const perm = Uint8Array.from({ length: 512 }, () => 0);
{ const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) perm[i] = p[i & 255]; }
const G = Array.from({ length: 16 }, (_, i) => [Math.cos(i * Math.PI / 8), Math.sin(i * Math.PI / 8)]);
const noise = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const g = (i, j) => { const v = G[perm[perm[(xi + i) & 255] + ((yi + j) & 255)] & 15]; return v[0] * (fx - i) + v[1] * (fy - j); };
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = g(0, 0), b = g(1, 0), c = g(0, 1), d = g(1, 1);
  return 1.5 * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v);
};
const fbm = (x, y, o) => { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * noise(x, y); [x, y] = [x * 1.6 + y * 1.2 + 3.7, y * 1.6 - x * 1.2 + 9.1]; a *= 0.5; } return s; };
const ridged = (x, y, o) => { let s = 0, a = 0.5, w = 1; for (let i = 0; i < o; i++) { let n = 1 - Math.abs(noise(x, y)); n = n * n * w; w = Math.min(1, n * 1.7); s += n * a; [x, y] = [x * 1.6 + y * 1.2 + 5.3, y * 1.6 - x * 1.2 + 1.9]; a *= 0.5; } return s; };
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// Signed distance-like field: < 0 inside the lake.
function lake(x, z) {
  const wob = fbm(x * 0.0085 + 4, z * 0.0085, 4) * 88 + fbm(x * 0.05, z * 0.05 + 7, 3) * 8;
  const t = (-46 - z) / 300;              // 0 at the terrace, 1 at the far end
  const axis = Math.sin(t * 2.4) * 34;
  const half = (mix(112, 62, ss(0.2, 1, t)) + 22 * Math.sin(t * 7.5 + 0.6)) * Math.sqrt(Math.max(0, 1 - ss(0.62, 1.0, t)));
  const side = Math.abs(x - axis) - half + wob * ss(0.0, 0.2, t);
  // Straight only in front of the terrace; the bay rounds off towards both sides
  const ax = Math.abs(x), south = z + 47.5 + (wob * 0.3 + 22) * ss(38, 100, ax);
  const k = 26, m = Math.max(k - Math.abs(side - south), 0) / k;
  return Math.max(side, south, (t - 1) * 300) + m * m * k * 0.25 * ss(40, 70, ax);
}
function pad(x, z) { return Math.max(Math.abs(x) - 74, -z - 47, z - 60); }

const PEAKS = [ // x, z, height, radius, x-stretch: a varied skyline, highest left of the axis
  [-150, -610, 300, 210, 1.0], [60, -700, 255, 230, 1.3], [235, -590, 290, 190, 0.9], [-370, -560, 235, 220, 1.1],
  [430, -500, 230, 230, 1.0], [-520, -250, 190, 240, 0.8], [545, -190, 200, 240, 0.8], [-40, -820, 320, 260, 1.6],
];
function macro(x, z) {
  const wx = x + fbm(x * 0.0042, z * 0.0042 + 11, 4) * 105, wz = z + fbm(x * 0.0042 + 23, z * 0.0042, 4) * 105;
  let h = 0;
  for (const [px, pz, ph, pr, sx] of PEAKS) {
    const d = Math.hypot((wx - px) / sx, wz - pz) / pr;
    const p = ph * Math.pow(Math.max(0, 1 - d / 1.75), 1.75);
    h = Math.max(h, p) + 0.22 * Math.min(h, p); // soft union keeps saddles between summits
  }
  h *= 0.70 + 0.52 * ridged(wx * 0.0048, wz * 0.0048, 5);
  h += ridged(wx * 0.017 + 9, wz * 0.017, 4) * 16 * ss(20, 130, h);
  // rolling foothills to the south and behind the wings
  const hills = ss(95, 330, Math.hypot(x * 0.8, Math.max(0, z - 20))) * (34 + 46 * (fbm(x * 0.006 + 40, z * 0.006, 4) + 0.5));
  h = Math.max(h, hills * ss(-260, 0, z) + h * 0.2);
  const dl = lake(x, z), dp = pad(x, z);
  const rise = ss(0, 170, dl) * ss(0, 150, dp + fbm(x * 0.012, z * 0.012 + 50, 3) * 40) * ss(4, 60, dp);
  const shore = PAD_Y + Math.min(7, Math.max(0, dl) * 0.055) * ss(0, 60, dp) + fbm(x * 0.03, z * 0.03, 3) * 1.6 * ss(4, 40, dl) * ss(0, 40, dp);
  const land = mix(shore, Math.max(shore, h), rise);
  if (dl < 6) return mix(LAKE_Y - 0.35 - 7.5 * ss(0, 30, -dl), land, ss(-3, 6, dl));
  return land;
}

function erode(H, n, drops, k) {
  const R = 3, brush = [];
  let sum = 0;
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const w = Math.max(0, R - Math.hypot(i, j)); if (w) { brush.push([j * n + i, w]); sum += w; } }
  brush.forEach((b) => { b[1] /= sum; });
  for (let d = 0; d < drops; d++) {
    let x = R + 1 + rnd() * (n - 2 * R - 3), y = R + 1 + rnd() * (n - 2 * R - 3), dx = 0, dy = 0, v = 1, water = 1, sed = 0;
    for (let s = 0; s < 72; s++) {
      const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * n + xi;
      const a = H[i], b = H[i + 1], c = H[i + n], e = H[i + n + 1];
      const gx = (b - a) * (1 - fy) + (e - c) * fy, gy = (c - a) * (1 - fx) + (e - b) * fx;
      const h = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + e * fx * fy;
      dx = dx * 0.08 - gx * 0.92; dy = dy * 0.08 - gy * 0.92;
      const l = Math.hypot(dx, dy); if (l < 1e-6) break; dx /= l; dy /= l; x += dx; y += dy;
      if (x < R + 1 || y < R + 1 || x > n - R - 3 || y > n - R - 3) break;
      const x2 = x | 0, y2 = y | 0, gx2 = x - x2, gy2 = y - y2, i2 = y2 * n + x2;
      const h2 = H[i2] * (1 - gx2) * (1 - gy2) + H[i2 + 1] * gx2 * (1 - gy2) + H[i2 + n] * (1 - gx2) * gy2 + H[i2 + n + 1] * gx2 * gy2;
      const dh = h2 - h;
      const cap = Math.max(-dh, 0.02) * v * water * 5 * k;
      if (sed > cap || dh > 0) {
        const dep = dh > 0 ? Math.min(dh, sed) : (sed - cap) * 0.22; sed -= dep;
        H[i] += dep * (1 - fx) * (1 - fy); H[i + 1] += dep * fx * (1 - fy); H[i + n] += dep * (1 - fx) * fy; H[i + n + 1] += dep * fx * fy;
      } else {
        const er = Math.min((cap - sed) * 0.32, -dh);
        for (let q = 0; q < brush.length; q++) H[i + brush[q][0]] -= er * brush[q][1];
        sed += er;
      }
      v = Math.sqrt(Math.max(0.01, v * v - dh * 4 / (SIZE / n))); water *= 0.985;
      if (h2 < LAKE_Y) break;
    }
  }
}
/** Rock falls until no face is steeper than its strength allows; strength varies in bands. */
function crumble(H, n, rounds, steep) {
  const c = SIZE / n, limit = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) { const [x, z] = at(n, i); limit[i] = c * (steep + 0.55 * fbm(x * 0.014, z * 0.014, 3) + 0.5 * ss(0.05, 0.3, fbm(x * 0.006 + 5, z * 0.006, 2))); }
  for (let r = 0; r < rounds; r++) for (const [dx, dy, l] of [[1, 0, 1], [0, 1, 1], [1, 1, 1.414], [1, -1, 1.414]]) {
    for (let y = 1; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
      const i = y * n + x, j = (y + dy) * n + x + dx, d = H[i] - H[j], m = limit[i] * l;
      if (d > m) { const s = (d - m) * 0.35; H[i] -= s; H[j] += s; } else if (d < -m) { const s = (-d - m) * 0.35; H[i] += s; H[j] -= s; }
    }
  }
}
function resample(H, n, m) {
  const O = new Float32Array(m * m);
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const fx = Math.min(n - 1.001, Math.max(0, (x + 0.5) * n / m - 0.5)), fy = Math.min(n - 1.001, Math.max(0, (y + 0.5) * n / m - 0.5));
    const xi = fx | 0, yi = fy | 0, u = fx - xi, v = fy - yi, i = yi * n + xi;
    O[y * m + x] = (H[i] * (1 - u) + H[i + 1] * u) * (1 - v) + (H[i + n] * (1 - u) + H[i + n + 1] * u) * v;
  }
  return O;
}
const at = (n, i) => [X0 + ((i % n) + 0.5) * SIZE / n, Z0 + (((i / n) | 0) + 0.5) * SIZE / n];
/** Re-imposes the lake bed and the building plot after erosion moved material. */
function pin(H, n) {
  for (let i = 0; i < n * n; i++) {
    const [x, z] = at(n, i), dl = lake(x, z), dp = pad(x, z);
    const w = Math.max(1 - ss(0, 14, dl), 1 - ss(4, 60, dp));
    if (w > 0) H[i] = mix(H[i], macro(x, z), w);
    if (dl > 5) H[i] = Math.max(H[i], PAD_Y - 0.1 + Math.min(6, dl * 0.02) * ss(4, 70, dp));
  }
}

console.time('shape');
let n = 512, H = new Float32Array(n * n);
for (let i = 0; i < n * n; i++) H[i] = macro(...at(n, i));
crumble(H, n, 40, 1.15); erode(H, n, 170000, 1); crumble(H, n, 25, 1.15); pin(H, n);
H = resample(H, n, 1024); n = 1024;
for (let i = 0; i < n * n; i++) { const [x, z] = at(n, i); H[i] += (ridged(x * 0.045, z * 0.045, 4) - 0.45) * 8 * ss(35, 120, H[i]); }
erode(H, n, 330000, 0.8); crumble(H, n, 14, 1.35); pin(H, n);
console.timeEnd('shape');

const cell = SIZE / n, px = n * n;
const h = (x, y) => H[Math.min(n - 1, Math.max(0, y)) * n + Math.min(n - 1, Math.max(0, x))];
const normal = Buffer.alloc(px * 3), cover = Buffer.alloc(px * 3), light = Buffer.alloc(px * 3);
const N = new Float32Array(px * 3);
for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
  const gx = (h(x + 1, y) - h(x - 1, y)) / (2 * cell), gz = (h(x, y + 1) - h(x, y - 1)) / (2 * cell), l = 1 / Math.hypot(gx, 1, gz), i = (y * n + x) * 3;
  N[i] = -gx * l; N[i + 1] = l; N[i + 2] = -gz * l;
  normal[i] = Math.round((N[i] * 0.5 + 0.5) * 255); normal[i + 1] = Math.round((N[i + 2] * 0.5 + 0.5) * 255); normal[i + 2] = Math.round(l * 255);
}
const bilinear = (fx, fy) => { const x = fx | 0, y = fy | 0, u = fx - x, v = fy - y; return (h(x, y) * (1 - u) + h(x + 1, y) * u) * (1 - v) + (h(x, y + 1) * (1 - u) + h(x + 1, y + 1) * u) * v; };
console.time('light');
const suns = Object.values(SUN).map((s) => { const l = Math.hypot(s[0], s[2]); return [s[0] / l, s[2] / l, s[1] / l]; });
for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
  const i = y * n + x, h0 = H[i];
  suns.forEach(([dx, dz, tan], c) => { // horizon march with a penumbra that widens with distance
    let vis = 1;
    for (let t = 2; t < 330 && vis > 0; t += 1 + t * 0.035) {
      const sx = x + dx * t, sy = y + dz * t; if (sx < 0 || sy < 0 || sx > n - 2 || sy > n - 2) break;
      vis = Math.min(vis, 0.5 + (h0 + t * cell * tan - bilinear(sx, sy)) / (2 + t * cell * 0.035));
    }
    light[i * 3 + c] = Math.round(Math.max(0, Math.min(1, vis)) * 255);
  });
  let open = 0; // sky visibility from eight horizons
  for (let a = 0; a < 8; a++) { let m = 0; for (let t = 2; t < 60; t *= 1.7) { const e = (h(Math.round(x + Math.cos(a * Math.PI / 4) * t), Math.round(y + Math.sin(a * Math.PI / 4) * t)) - h0) / (t * cell); if (e > m) m = e; } open += 1 - m / Math.hypot(1, m); }
  const [wx, wz] = at(n, i), slope = 1 - N[i * 3 + 1], rough = fbm(wx * 0.02, wz * 0.02, 4);
  const snow = ss(105, 185, h0 + rough * 70 + N[i * 3 + 2] * -34) * (1 - ss(0.30, 0.52, slope + rough * 0.12)); // more on north faces
  const tree = ss(0.6, 3, h0) * (1 - ss(82, 128, h0 + rough * 46)) * (1 - ss(0.26, 0.42, slope)) * ss(9, 26, pad(wx, wz)) * ss(2, 9, lake(wx, wz)) * ss(-0.24, 0.06, fbm(wx * 0.013 + 70, wz * 0.013, 4) + 0.10 + ss(10, 60, h0) * 0.25);
  cover[i * 3] = Math.round(snow * 255); cover[i * 3 + 1] = Math.round(tree * 255); cover[i * 3 + 2] = Math.round(open / 8 * 255);
}
console.timeEnd('light');

const ff = (buf, w, fmt, args, out) => { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', fmt, '-s', `${w}x${w}`, '-i', '-', ...args, out], { input: buf }); if (r.status) throw new Error(String(r.stderr)); };
const webp = (q) => ['-c:v', 'libwebp', '-quality', String(q), '-compression_level', '6'];
const S = resample(H, n, 512);
let min = 1e9, max = -1e9; for (const v of S) { min = Math.min(min, v); max = Math.max(max, v); }
const samples = Uint16Array.from(S, v => Math.round((v + 20) / 480 * 65535));
const packed = encodeHeightRGB(samples, 512);
ff(encodeHeightRGB(packEntryHeights(samples), ENTRY_SIZE), ENTRY_SIZE, 'rgb24', ['-c:v', 'libwebp', '-lossless', '1', '-compression_level', '6', '-pix_fmt', 'bgra'], 'public/landscape/height-entry.webp');
ff(packed, 512, 'rgb24', ['-c:v', 'libwebp', '-lossless', '1', '-compression_level', '6', '-pix_fmt', 'bgra'], 'public/landscape/height-delta.webp');
ff(normal, n, 'rgb24', webp(88), 'public/landscape/normal.webp');
ff(cover, n, 'rgb24', webp(82), 'public/landscape/cover.webp');
ff(light, n, 'rgb24', webp(82), 'public/landscape/light.webp');
console.log({ min, max });
if (process.argv[2]) {
  const shade = Buffer.alloc(px * 3);
  for (let i = 0; i < px; i++) { const l = 0.25 + 0.75 * Math.max(0, N[i * 3] * 0.66 + N[i * 3 + 1] * 0.46 + N[i * 3 + 2] * 0.58) * light[i * 3] / 255, s = cover[i * 3] / 255, t = cover[i * 3 + 1] / 255; const w = H[i] < LAKE_Y; const c = w ? [40, 90, 120] : [mix(mix(120, 40, t), 245, s), mix(mix(122, 70, t), 248, s), mix(mix(105, 38, t), 255, s)]; for (let k = 0; k < 3; k++) shade[i * 3 + k] = c[k] * l; }
  ff(shade, n, 'rgb24', [], path.join(process.argv[2], 'terrain.png'));
}
