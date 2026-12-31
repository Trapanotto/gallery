import { DataTexture, HalfFloatType, LinearFilter, RGBAFormat, UniformsLib } from 'three';

// Vite packs Three's own half-float LTC tables once, instead of making every
// browser parse decimal arrays and convert them to half floats on first use.
declare const __AREA_TABLES__: string[];

export function installAreaTables() {
  const [first, second] = __AREA_TABLES__.map(encoded => {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const texture = new DataTexture(new Uint16Array(bytes.buffer), 64, 64, RGBAFormat, HalfFloatType);
    texture.magFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
  });
  // Three selects either pair according to float-linear support. WebGL 2
  // supports linear filtering of the half-float pair on both paths.
  Object.assign(UniformsLib, {
    LTC_HALF_1: first, LTC_FLOAT_1: first,
    LTC_HALF_2: second, LTC_FLOAT_2: second,
  });
}
