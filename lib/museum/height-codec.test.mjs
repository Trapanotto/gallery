import test from 'node:test';
import assert from 'node:assert/strict';
import { heightDecoder, encodeHeightRGB, decodeHeightRGBA, packEntryHeights, expandEntryHeights } from './height-codec.ts';

test('terrain prediction preserves 16-bit extremes, negative slopes and row boundaries', () => {
  const samples = Uint16Array.of(65535, 0, 32768, 0, 65535, 1, 42, 42, 42);
  const rgb = encodeHeightRGB(samples, 3);
  const rgba = new Uint8ClampedArray(samples.length * 4);
  for (let i = 0; i < samples.length; i++) rgba.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
  const partial = heightDecoder(rgba, 3);
  partial.rows(0, 1);
  partial.rows(1, 3);
  assert.deepEqual(partial.data, decodeHeightRGBA(rgba, 3));
  assert.deepEqual(decodeHeightRGBA(rgba, 3), Float32Array.from(samples, v => v / 65535 * 480 - 20));
});

test('entry terrain keeps the museum, shore and hamlet exact and spans the entire world', () => {
  const data = Uint16Array.from({ length: 512 ** 2 }, (_, i) => (i * 73) & 65535);
  const entry = expandEntryHeights(Float32Array.from(packEntryHeights(data)));
  for (let z = 152; z < 376; z++) for (let x = 176; x < 336; x++) {
    const i = z * 512 + x;
    assert.equal(entry[i], data[i]);
  }
  for (let z = 0; z < 512; z += 8) for (let x = 0; x < 512; x += 8) {
    const i = z * 512 + x;
    assert.equal(entry[i], data[i]);
  }
  assert.ok(entry.every(Number.isFinite));
});
