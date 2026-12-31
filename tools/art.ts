// Three sizes per work: a contact sheet per room (first look and menu), 512 px (rooms) and full size (close up).
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const works: { id: string; title: string; de: string; en: string }[] = JSON.parse(readFileSync('sources/works.json', 'utf8'));
rmSync('public/art', { recursive: true, force: true });
for (const d of ['s', 'm', 'l']) mkdirSync(`public/art/${d}`, { recursive: true });
for (let room = 0; room < 20; room++) {
  const cells = await Promise.all(Array.from({ length: 10 }, async (_, i) => ({
    input: await sharp(`sources/art/${room}-${i}.webp`).resize(128, 128).toBuffer(), left: (i % 5) * 128, top: Math.floor(i / 5) * 128,
  })));
  await sharp({ create: { width: 640, height: 256, channels: 3, background: '#000' } }).composite(cells).webp({ quality: 72, effort: 6 }).toFile(`public/art/s/${room}.webp`);
}
await Promise.all(works.map(async w => {
  await sharp(`sources/art/${w.id}.webp`).resize(512, 512).webp({ quality: 76, effort: 6 }).toFile(`public/art/m/${w.id}.webp`);
  copyFileSync(`sources/art/${w.id}.webp`, `public/art/l/${w.id}.webp`);
}));
writeFileSync('public/works.json', JSON.stringify(works.map(w => [w.title, w.de, w.en])));
