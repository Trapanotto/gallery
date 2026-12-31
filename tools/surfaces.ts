// Packs the seven surface materials into vertical strips. Albedo is normalised so rooms can tint it.
// Detail strip: normal x, normal y, brightness variation for the roughness.
import sharp from 'sharp';

const LAYERS = [['limewash', 'plaster'], ['parquet', 'parquet'], ['jura', 'travertine'], ['valser_mono', 'valser_mono'], ['oak', 'oak'], [null, 'brushed'], ['pier', 'pier']] as const;
async function raw(name: string, size: number): Promise<Buffer> {
  const src = sharp(`sources/surfaces/${name}.webp`).removeAlpha();
  if (!name.startsWith('oak_')) return src.resize(size, size).raw().toBuffer();
  // Beams and benches are solid timber: take the grain of one board and mirror it so it tiles.
  const h = size / 2, g = await src.extract({ left: 140, top: 12, width: 106, height: 390 }).resize(h, h, { fit: 'fill' }).raw().toBuffer(), out = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sx = x < h ? x : size - 1 - x, sy = y < h ? y : size - 1 - y;
    g.copy(out, (y * size + x) * 3, (sy * h + sx) * 3, (sy * h + sx) * 3 + 3);
  }
  return out;
}

for (const [size, file] of [[512, 's'], [1024, 'l']] as const) {
  const color = Buffer.alloc(size * size * LAYERS.length * 3), detail = Buffer.alloc(color.length);
  for (const [i, [albedo, normal]] of LAYERS.entries()) {
    const at = i * size * size * 3, n = await raw(`${normal}_normal`, size);
    const a = albedo ? await raw(`${albedo}_albedo`, size) : Buffer.alloc(size * size * 3, 188);
    const mean = [0, 1, 2].map(k => { let s = 0; for (let p = k; p < a.length; p += 3) s += (a[p]! / 255) ** 2.2; return s / (size * size); });
    for (let p = 0; p < a.length; p += 3) {
      let l = 0;
      for (let k = 0; k < 3; k++) {
        let v = (a[p + k]! / 255) ** 2.2 / mean[k]!; // 1 = average colour
        if (i === 0 && v < 0.93) v = 0.93 + (v - 0.93) * 0.2; // no stains on the plaster
        l += v / 3;
        color[at + p + k] = Math.min(255, Math.round(255 * (Math.min(2, v) / 2) ** (1 / 2.2)));
      }
      detail[at + p] = n[p]!; detail[at + p + 1] = n[p + 1]!;
      detail[at + p + 2] = Math.max(0, Math.min(255, Math.round(128 - 90 * (l - 1))));
    }
  }
  const strip = { raw: { width: size, height: size * LAYERS.length, channels: 3 as const } };
  console.log(file, (await sharp(color, strip).webp({ quality: 74, effort: 6 }).toFile(`public/surface-${file}.webp`)).size,
    (await sharp(detail, strip).webp({ quality: 80, effort: 6 }).toFile(`public/detail-${file}.webp`)).size);
}
