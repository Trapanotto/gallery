// Predict from the left and upper neighbours. Reduce differences modulo 2^16
// before zigzag coding so even cliffs spanning the full range are reversible.
export function encodeHeightRGB(samples: Uint16Array, width: number) {
  const rgb = new Uint8Array(samples.length * 3);
  const above = new Uint16Array(width);
  for (let i = 0; i < samples.length; i++) {
    const x = i % width;
    const slope = samples[i] - (x ? samples[i - 1] : 0);
    const delta = ((slope - above[x]) << 16) >> 16;
    above[x] = slope;
    const code = (delta << 1) ^ (delta >> 15);
    rgb[i * 3] = code >>> 8;
    rgb[i * 3 + 1] = code & 255;
  }
  return rgb;
}

export function heightDecoder(px: Uint8ClampedArray, width: number) {
  const data = new Float32Array(px.length / 4);
  const slope = new Uint16Array(width);
  // The vertical predictor survives across sequential row batches.
  function rows(start: number, end: number) {
    for (let y = start; y < end; y++) {
      let height = 0;
      for (let x = 0, i = y * width; x < width; x++, i++) {
        const code = (px[i * 4] << 8) | px[i * 4 + 1];
        slope[x] += (code >>> 1) ^ -(code & 1);
        height = (height + slope[x]) & 65535;
        data[i] = (height / 65535) * 480 - 20;
      }
    }
  }
  return { data, rows };
}

export function decodeHeightRGBA(px: Uint8ClampedArray, width: number) {
  const decoder = heightDecoder(px, width);
  decoder.rows(0, decoder.data.length / width);
  return decoder.data;
}

// The museum, paths, lakeshore and hamlet need exact heights immediately.
// Store that rectangle next to a coarse grid of the distant mountains.
export const ENTRY_SIZE = 224;
const X = 176, Z = 152, WIDTH = 160, FAR = 64, FULL = 512;
export function packEntryHeights(samples: Uint16Array) {
  const packed = new Uint16Array(ENTRY_SIZE ** 2);
  for (let row = 0; row < ENTRY_SIZE; row++) {
    const start = (Z + row) * FULL + X;
    packed.set(samples.subarray(start, start + WIDTH), row * ENTRY_SIZE);
  }
  for (let j = 0; j < FAR; j++) for (let i = 0; i < FAR; i++) {
    packed[j * ENTRY_SIZE + WIDTH + i] = samples[j * 8 * FULL + i * 8];
  }
  return packed;
}

export function expandEntryHeights(packed: Float32Array) {
  const data = new Float32Array(FULL ** 2);
  for (let z = 0; z < FULL; z++) {
    const row = (z >> 3) * ENTRY_SIZE + WIDTH;
    const next = z >= FULL - 8 ? row : row + ENTRY_SIZE;
    const v = (z & 7) / 8;
    for (let x = 0; x < FULL; x++) {
      const i = x >> 3, j = Math.min(FAR - 1, i + 1), u = (x & 7) / 8;
      const a = packed[row + i] * (1 - u) + packed[row + j] * u;
      const b = packed[next + i] * (1 - u) + packed[next + j] * u;
      data[z * FULL + x] = a * (1 - v) + b * v;
    }
    if (z >= Z && z < Z + ENTRY_SIZE) {
      const start = (z - Z) * ENTRY_SIZE;
      data.set(packed.subarray(start, start + WIDTH), z * FULL + X);
    }
  }
  return data;
}
