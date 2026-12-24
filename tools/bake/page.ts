import type * as THREE from 'three';
import { generateTextures } from './generators';
import { bakeSky } from './sky';
import { bakeTrees, bakeTwig } from './trees';

declare global { interface Window { bakeSky: typeof bakeSky; bakeTrees: typeof bakeTrees; bakeTwig: typeof bakeTwig; bakeProcedural: () => Promise<Array<[string, string]>> } }

// Rows are exported top-down in the orientation TextureStream expects (flipY = true).
window.bakeProcedural = async () => Object.entries(generateTextures()).map(([name, tex]) => {
  const image = (tex as THREE.DataTexture).image as { data?: Uint8Array; width: number; height: number };
  let canvas = image as unknown as HTMLCanvasElement;
  if (image.data) {
    const { width, height } = image;
    canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const out = new ImageData(width, height);
    for (let y = 0; y < height; y++) out.data.set(image.data.subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4);
    canvas.getContext('2d')!.putImageData(out, 0, 0);
  }
  return [name, canvas.toDataURL('image/png').split(',')[1]];
});
window.bakeTrees = bakeTrees;
window.bakeTwig = bakeTwig;
window.bakeSky = bakeSky;
