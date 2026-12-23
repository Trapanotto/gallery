// Regrades scanned surfaces into the finishes the building should have:
// limewashed gallery walls, pale Jura limestone, soaped oak.
// Usage: node tools/bake/finishes.mjs
import { execFileSync } from 'node:child_process';

const N = 2048;
const SRC = 'tools/textures/pbr';
const OUT = 'tools/textures/procedural';
const load = (name, blur = 0) => execFileSync('ffmpeg', ['-loglevel', 'error', '-i', `${SRC}/${name}.webp`, '-vf',
  // Blur on a 3×3 tiling so the result still repeats
  blur ? `scale=256:256:flags=area,tile=1x1,split=9[a][b][c][d][e][f][g][h][i];[a][b][c]hstack=3[x];[d][e][f]hstack=3[y];[g][h][i]hstack=3[z];[x][y][z]vstack=3,gblur=sigma=${blur},crop=256:256:256:256,scale=${N}:${N}:flags=bicubic` : `scale=${N}:${N}:flags=lanczos`,
  '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });

function grade(source, target, { mean, contrast, saturation, flatten = 0, blur = 12 }) {
  const px = load(source);
  const low = flatten ? load(source, blur) : null;
  const avg = [0, 0, 0];
  for (let i = 0; i < px.length; i += 3) for (let c = 0; c < 3; c++) avg[c] += px[i + c];
  for (let c = 0; c < 3; c++) avg[c] /= px.length / 3;
  const out = Buffer.alloc(px.length);
  for (let i = 0; i < px.length; i += 3) {
    const d = [0, 1, 2].map((c) => px[i + c] - avg[c] - (low ? (low[i + c] - avg[c]) * flatten : 0));
    const l = d[0] * 0.3 + d[1] * 0.59 + d[2] * 0.11;
    for (let c = 0; c < 3; c++) out[i + c] = Math.max(0, Math.min(255, mean[c] + (l + (d[c] - l) * saturation) * contrast));
  }
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${N}x${N}`, '-i', '-', `${OUT}/${target}.png`], { input: out });
  console.log(target);
}

grade('plaster_albedo', 'limewash_albedo', { mean: [226, 222, 213], contrast: 0.34, saturation: 0.25, flatten: 0.82 });
grade('travertine_albedo', 'jura_albedo', { mean: [203, 194, 176], contrast: 0.85, saturation: 0.5 });
grade('parquet_albedo', 'oak_pale_albedo', { mean: [176, 147, 113], contrast: 0.72, saturation: 0.7, flatten: 0.4 });

{ // Outdoor paving: 4.8 m of Jura slabs, 60 cm courses of random length, open joints
  const grain = load('concrete_albedo'), low = load('concrete_albedo', 10);
  let s = 5; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const rows = 8, h = N / rows, albedo = Buffer.alloc(N * N * 3), normal = Buffer.alloc(N * N * 3), arm = Buffer.alloc(N * N * 3), H = new Float32Array(N * N);
  const courses = Array.from({ length: rows }, () => {
    const widths = []; let left = 8; // units of 60 cm
    while (left > 0) { const w = left <= 2 ? left : [1, 1.5, 2][Math.floor(rnd() * 3)]; widths.push(Math.min(w, left)); left -= w; }
    let x = Math.floor(rnd() * h); return widths.map((w) => { const slab = { x, w: w * h, tone: (rnd() - 0.5) * 22, warm: (rnd() - 0.5) * 8, dx: Math.floor(rnd() * N), dy: Math.floor(rnd() * N), tx: (rnd() - 0.5) * 0.010, ty: (rnd() - 0.5) * 0.010 }; x += w * h; return slab; });
  });
  const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const row = courses[Math.floor(y / h)], v = y % h; let slab, u;
    for (const c of row) { u = (x - c.x + 2 * N) % N; if (u < c.w) { slab = c; break; } }
    const edge = Math.min(u, slab.w - 1 - u, v, h - 1 - v), i = y * N + x, j = (((y + slab.dy) % N) * N + (x + slab.dx) % N) * 3;
    const g = (grain[j] + grain[j + 1] + grain[j + 2] - low[j] - low[j + 1] - low[j + 2]) / 3;
    const joint = 1 - smooth(1.2, 3.2, edge), dirt = 1 - smooth(2, 34, edge);
    const l = 1 - joint * 0.62 - dirt * 0.09;
    [178, 171, 157].forEach((c, k) => { albedo[i * 3 + k] = Math.max(0, Math.min(255, (c + slab.tone + slab.warm * (1 - k) + g * 0.8) * l)); });
    H[i] = smooth(0.5, 5, edge) * 2.2 + g * 0.018 + (u * slab.tx + v * slab.ty) * smooth(1, 4, edge) * 0.4;
    arm[i * 3] = 255 * (1 - joint * 0.6); arm[i * 3 + 1] = 205 - g * 0.7 + joint * 40; arm[i * 3 + 2] = 0;
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, gx = H[y * N + (x + 1) % N] - H[y * N + (x + N - 1) % N], gy = H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x], n = 1 / Math.hypot(gx * 0.5, gy * 0.5, 1);
    normal[i * 3] = 127.5 - gx * 0.5 * n * 127.5; normal[i * 3 + 1] = 127.5 + gy * 0.5 * n * 127.5; normal[i * 3 + 2] = 127.5 + n * 127.5;
  }
  for (const [name, px] of Object.entries({ albedo, normal, arm })) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${N}x${N}`, '-i', '-', `${OUT}/paving_${name}.png`], { input: px });
  console.log('paving');
}
