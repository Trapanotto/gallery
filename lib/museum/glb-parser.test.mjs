import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parser } from './glb-parser.ts';

test('the streamed parser decodes a real Meshopt sculpture', async () => {
  const file = new URL('../../public/models/fondue-caquelon.glb', import.meta.url);
  const bytes = await readFile(file);
  const gltf = await parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  assert.ok(gltf.parser.json.extensionsRequired.includes('EXT_meshopt_compression'));
  let vertices = 0;
  gltf.scene.traverse((object) => {
    if (object.isMesh) vertices += object.geometry.attributes.position.count;
  });
  assert.ok(vertices > 0);
});
