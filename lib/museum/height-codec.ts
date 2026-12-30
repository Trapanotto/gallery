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

export function decodeHeightRGBA(px: Uint8ClampedArray, width: number) {
  const data = new Float32Array(px.length / 4);
  const slope = new Uint16Array(width);
  let height = 0;
  for (let i = 0; i < data.length; i++) {
    const x = i % width;
    if (x === 0) height = 0;
    const code = (px[i * 4] << 8) | px[i * 4 + 1];
    slope[x] += (code >>> 1) ^ -(code & 1);
    height = (height + slope[x]) & 65535;
    data[i] = (height / 65535) * 480 - 20;
  }
  return data;
}
