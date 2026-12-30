import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeHeightRGB, decodeHeightRGBA } from './height-codec.ts';

test('terrain prediction preserves 16-bit extremes, negative slopes and row boundaries', () => {
  const samples = Uint16Array.of(65535, 0, 32768, 0, 65535, 1, 42, 42, 42);
  const rgb = encodeHeightRGB(samples, 3);
  const rgba = new Uint8ClampedArray(samples.length * 4);
  for (let i = 0; i < samples.length; i++) rgba.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
  assert.deepEqual(decodeHeightRGBA(rgba, 3), Float32Array.from(samples, v => v / 65535 * 480 - 20));
});
