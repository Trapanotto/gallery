// Usage: node tools/compress_hdr.mjs in.hdr out.webp [width]
// Stores an equirect HDR as an 8-bit WebP: v = sqrt(c / (1 + max(c))).
// Decoded by lib/museum/compact-hdr.ts. Needs ffmpeg on PATH.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const [, , input, output, widthArg = '1024'] = process.argv;
const buf = fs.readFileSync(input);
let p = 0;
const line = () => { const e = buf.indexOf(10, p); const s = buf.toString('latin1', p, e); p = e + 1; return s; };
while (line() !== '');
const [, H, W] = line().match(/-Y (\d+) \+X (\d+)/).map(Number);
const src = new Float32Array(W * H * 3);
const row = new Uint8Array(W * 4);
for (let y = 0; y < H; y++) {
  if (buf[p] !== 2 || buf[p + 1] !== 2) throw new Error('only RLE scanlines are supported');
  p += 4;
  for (let c = 0; c < 4; c++) {
    for (let x = 0; x < W;) {
      const n = buf[p++];
      if (n > 128) { row.fill(buf[p++], c * W + x, c * W + x + n - 128); x += n - 128; }
      else { row.set(buf.subarray(p, p + n), c * W + x); p += n; x += n; }
    }
  }
  for (let x = 0; x < W; x++) {
    const e = row[3 * W + x] ? 2 ** (row[3 * W + x] - 136) : 0;
    for (let c = 0; c < 3; c++) src[(y * W + x) * 3 + c] = row[c * W + x] * e;
  }
}
const w = Number(widthArg), h = w / 2, k = W / w;
const out = Buffer.alloc(w * h * 3);
let a = 0, b = 0, peak = 0;
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const m = [0, 0, 0];
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) for (let c = 0; c < 3; c++) m[c] += src[((y * k + j) * W + x * k + i) * 3 + c] / (k * k);
  const max = Math.max(...m); peak = Math.max(peak, max);
  const q = m.map((v) => Math.min(254, Math.round(Math.sqrt(v / (1 + max)) * 255)));
  const d = q.map((v) => (v / 255) ** 2); const dm = Math.max(...d);
  const weight = Math.sin(((y + 0.5) / h) * Math.PI);
  for (let c = 0; c < 3; c++) { out[(y * w + x) * 3 + c] = q[c]; a += m[c] * weight; b += (d[c] / (1 - dm)) * weight; }
}
const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-i', '-', '-c:v', 'libwebp', '-quality', '94', '-compression_level', '6', output], { input: out });
if (r.status) throw new Error(String(r.stderr));
console.log({ W, H, peak, energyKept: b / a, bytes: fs.statSync(output).size });
