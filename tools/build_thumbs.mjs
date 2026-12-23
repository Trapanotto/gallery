// Rebuilds the 512 px previews from the full paintings: node tools/build_thumbs.mjs
import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const queue = JSON.parse(fs.readFileSync('public/art/manifest.json', 'utf8')).filter((a) => a.thumb && a.thumb !== a.src);
await Promise.all(Array.from({ length: Math.max(1, Math.floor(os.availableParallelism() / 3)) }, async () => {
  while (queue.length) {
    const { src, thumb } = queue.shift();
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', `public${src}`, '-vf', 'scale=512:512:flags=lanczos', '-c:v', 'libwebp', '-quality', '74', '-compression_level', '6', `public${thumb}`]);
  }
}));

// A 16 px swatch per painting in one small atlas: shown until the preview has loaded.
const CELL = 16;
const COLUMNS = 16;
const all = JSON.parse(fs.readFileSync('public/art/manifest.json', 'utf8'));
const rows = Math.ceil(all.length / COLUMNS);
const atlas = Buffer.alloc(CELL * COLUMNS * CELL * rows * 3, 128);
const swatches = all.map((a, i) => ({ file: `public${a.thumb ?? a.src}`, i }));
await Promise.all(Array.from({ length: Math.max(1, Math.floor(os.availableParallelism() / 3)) }, async () => {
  while (swatches.length) {
    const { file, i } = swatches.shift();
    const { stdout } = await run('ffmpeg', ['-loglevel', 'error', '-i', file, '-vf', `scale=${CELL}:${CELL}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
    const x = (i % COLUMNS) * CELL;
    const y = Math.floor(i / COLUMNS) * CELL;
    for (let r = 0; r < CELL; r++) stdout.copy(atlas, ((y + r) * CELL * COLUMNS + x) * 3, r * CELL * 3, (r + 1) * CELL * 3);
  }
}));
const encode = run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${CELL * COLUMNS}x${CELL * rows}`, '-i', '-', '-c:v', 'libwebp', '-quality', '82', 'public/art/swatches.webp']);
encode.child.stdin.end(atlas);
await encode;
