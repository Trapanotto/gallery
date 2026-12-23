// Tileable detail maps for the landscape: node tools/bake/detail.mjs
// rock  R,G = normal, B = tone      waves R,G = slope, B = height
// noise R,G,B = independent fractal noise. Needs ffmpeg on PATH.
import { spawnSync } from 'node:child_process';

let seed = 77;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const mod = (a, n) => ((a % n) + n) % n;
const grad = (x, y, px, py, s) => { // periodic gradient noise, about ±1
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const g = (i, j) => { const a = hash(mod(xi + i, px), mod(yi + j, py), s) * Math.PI * 2; return Math.cos(a) * (fx - i) + Math.sin(a) * (fy - j); };
  const u = fx ** 3 * (fx * (fx * 6 - 15) + 10), v = fy ** 3 * (fy * (fy * 6 - 15) + 10);
  const a = g(0, 0), b = g(1, 0), c = g(0, 1), d = g(1, 1);
  return 1.5 * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v);
};
const fbm = (u, v, px, py, o, s) => { let r = 0, a = 0.5; for (let i = 0; i < o; i++) { r += a * grad(u * px, v * py, px, py, s + i); px *= 2; py *= 2; a *= 0.5; } return r; };
const cell = (u, v, px, py, s) => { // [distance to the nearest crack, id]
  const x = u * px, y = v * py, xi = Math.floor(x), yi = Math.floor(y); let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = mod(xi + i, px), cy = mod(yi + j, py); const d = Math.hypot(xi + i + hash(cx, cy, s) - x, yi + j + hash(cx, cy, s + 9) - y); if (d < d1) { d2 = d1; d1 = d; id = hash(cx, cy, s + 5); } else if (d < d2) d2 = d; }
  return [d2 - d1, id];
};
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
const save = (buf, n, q, name) => { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${n}x${n}`, '-i', '-', '-c:v', 'libwebp', '-quality', String(q), '-compression_level', '6', `public/landscape/${name}.webp`], { input: buf }); if (r.status) throw new Error(String(r.stderr)); };
const normals = (H, n, strength, tone) => { const b = Buffer.alloc(n * n * 3); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x, gx = (H[y * n + (x + 1) % n] - H[y * n + mod(x - 1, n)]) * strength, gy = (H[((y + 1) % n) * n + x] - H[mod(y - 1, n) * n + x]) * strength, l = 1 / Math.hypot(gx, gy, 1); b[i * 3] = clamp(-gx * l * 0.5 + 0.5); b[i * 3 + 1] = clamp(-gy * l * 0.5 + 0.5); b[i * 3 + 2] = clamp(tone[i]); } return b; };

{ // Limestone wall: tilted beds as ledges, runnels worn down the fall line, no crack net
  const n = 1024, H = new Float32Array(n * n), T = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, wu = u + fbm(u, v, 3, 3, 4, 3) * 0.06, wv = v + fbm(u, v, 2, 3, 5, 13) * 0.09;
    const ridge = (a, b, s) => 1 - Math.min(1, Math.abs(grad(wu * a, wv * b, a, b, s)) * 1.7);
    const runnels = ridge(9, 2, 31) ** 2 * 0.5 + ridge(23, 4, 32) ** 2 * 0.3 + ridge(57, 9, 33) ** 2 * 0.2;
    const step = (k, w, s) => { const f = wv * k + grad(wu * 5, wv * 3, 5, 3, s) * 0.5, i = Math.floor(f), e = f - i, h = (j) => hash(mod(j, k), 7, s); return h(i) + (h(i + 1) - h(i)) * ss(1 - w, 1, e); };
    const strong = ss(-0.15, 0.35, fbm(u, v, 3, 4, 3, 91));
    const beds = step(11, 0.12, 61) * 0.55 * strong + step(37, 0.2, 62) * 0.22;
    const rough = fbm(u, v, 12, 12, 6, 71);
    H[y * n + x] = beds * 1.1 - runnels * 0.75 + rough * 0.95;
    T[y * n + x] = 0.52 + (step(11, 0.12, 61) - 0.5) * 0.24 * strong + (0.3 - runnels) * 0.42 + rough * 0.55 + fbm(u, v, 2, 5, 4, 81) * 0.40;
  }
  save(normals(H, n, 9, T), n, 80, 'rock');
}
{ // Wind sea: a sum of periodic waves, long ones lower and aligned with the wind
  const n = 512, waves = [];
  for (let i = 0; i < 150; i++) { const k = 2 + Math.floor(rnd() ** 1.9 * 46), a = 0.5 + (rnd() + rnd() + rnd() - 1.5) * 1.9, kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k), l = Math.hypot(kx, ky); if (l >= 2) waves.push([kx, ky, 1 / l ** 1.55, rnd() * Math.PI * 2]); }
  const H = new Float32Array(n * n), X = new Float32Array(n * n), Y = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (const [kx, ky, a, p] of waves) { const f = (kx * x + ky * y) / n * Math.PI * 2 + p, i = y * n + x, s = Math.cos(f) * a; H[i] += Math.sin(f) * a; X[i] += s * kx; Y[i] += s * ky; }
  const rms = (A) => Math.sqrt(A.reduce((s, v) => s + v * v, 0) / A.length), r = Math.max(rms(X), rms(Y)), h = rms(H), b = Buffer.alloc(n * n * 3);
  for (let i = 0; i < n * n; i++) { b[i * 3] = clamp(0.5 + X[i] / r / 7); b[i * 3 + 1] = clamp(0.5 + Y[i] / r / 7); b[i * 3 + 2] = clamp(0.5 + H[i] / h / 6); }
  save(b, n, 88, 'waves');
}
{
  const n = 256, b = Buffer.alloc(n * n * 3);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let c = 0; c < 3; c++) b[(y * n + x) * 3 + c] = clamp(0.5 + fbm(x / n, y / n, 4 << c, 4 << c, 5, 100 + c * 20) * 0.85);
  save(b, n, 88, 'noise');
}
