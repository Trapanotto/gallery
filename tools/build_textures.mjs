// Compresses tools/textures/{pbr,procedural} into public/tex and writes the
// texture manifest (mean colour, available sizes). Needs ffmpeg on PATH.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const files = ['tools/textures/pbr', 'tools/textures/procedural', 'tools/textures/landscape']
  .filter((d) => fs.existsSync(d))
  .flatMap((d) => fs.readdirSync(d).filter((f) => /\.(webp|png)$/.test(f)).map((f) => path.join(d, f)));
const only = process.argv[2];
const manifestPath = 'lib/museum/texture-manifest.json';
const manifest = only && fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
const quality = (name) => (name.endsWith('_normal') ? 80 : name.endsWith('_arm') ? 70 : 80);

async function build(file) {
  const name = path.basename(file).replace(/\.\w+$/, '');
  if (only && !name.includes(only)) return;
  const { stdout: size } = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width', '-of', 'csv=p=0', file]);
  const width = Number.parseInt(size, 10);
  const { stdout: mean } = await run('ffmpeg', ['-loglevel', 'error', '-i', file, '-vf', 'scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
  manifest[name] = { fill: [...mean], large: width > 1024 };
  const max = name.startsWith('clouds_') ? 4096 : 2048;
  const encode = (dir, px, q) => run('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vf', `scale=${px}:-1:flags=lanczos`, '-c:v', 'libwebp', '-quality', String(q), '-compression_level', '6', '-preset', 'none', `public/tex/${dir}/${name}.webp`]);
  await encode('1k', Math.min(width, max / 2), quality(name));
  if (name.endsWith('_arm')) await encode('512', 512, quality(name)); // gloss maps for phones
  if (width > 1024) await encode('2k', Math.min(width, max), quality(name) - 4);
}

// Leave cores free for the rest of the machine.
const queue = [...files];
await Promise.all(Array.from({ length: Math.max(1, Math.floor(os.availableParallelism() / 3)) }, async () => {
  while (queue.length) await build(queue.shift());
}));
fs.writeFileSync(manifestPath, `${JSON.stringify(Object.fromEntries(Object.entries(manifest).sort()), null, 1)}\n`);
