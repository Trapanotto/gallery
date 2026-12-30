import * as THREE from 'three';
import type { DetailWork } from './detail-work.ts';

/**
 * Loads an equirect HDR written by tools/compress_hdr.mjs (about 40× smaller
 * than RGBE). Its 1024 px width yields the same PMREM size as the procedural
 * fallback, so swapping one for the other never recompiles a shader.
 */
export async function loadCompactHDR(url: string, work?: DetailWork): Promise<THREE.DataTexture> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  if (work && !await work.next()) {
    bitmap.close();
    throw new Error('Scene disposed');
  }
  const { width, height } = bitmap;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const src = ctx.getImageData(0, 0, width, height).data;
  const half = new Uint16Array(width * height * 4);
  const one = THREE.DataUtils.toHalfFloat(1);
  const convert = (start: number, end: number) => {
    for (let i = start; i < end; i += 4) {
      const r = (src[i] / 255) ** 2;
      const g = (src[i + 1] / 255) ** 2;
      const b = (src[i + 2] / 255) ** 2;
      const k = 1 / Math.max(1 - Math.max(r, g, b), 0.004);
      // The sun disc is not part of the file; give its warmth back to the sky light.
      const l = (r * 0.2126 + g * 0.7152 + b * 0.0722) * 0.5;
      half[i] = THREE.DataUtils.toHalfFloat((r * 0.5 + l) * k * 1.72);
      half[i + 1] = THREE.DataUtils.toHalfFloat((g * 0.5 + l) * k * 1.55);
      half[i + 2] = THREE.DataUtils.toHalfFloat((b * 0.5 + l) * k * 1.34);
      half[i + 3] = one;
    }
  };
  if (work) {
    if (!await work.chunks(src.length, 4096 * 4, convert)) throw new Error('Scene disposed');
  } else convert(0, src.length);
  const tex = new THREE.DataTexture(half, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
}
