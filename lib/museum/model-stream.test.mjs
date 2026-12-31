import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ModelStream, modelAreas } from './model-stream.ts';
import assets from './mobile-assets.json' with { type: 'json' };

test('entrance, courtyard, shared greenery and south plaza stream on approach', async () => {
  const stream = new ModelStream(6);
  const loaded = [];
  const requests = ['rock_moss_set_01', 'shrub_02', 'bronze_whale_statue', 'Chandelier_02'].map(id =>
    stream.queue(async () => loaded.push(id), modelAreas(id)));
  assert.deepEqual(loaded, []);
  stream.update(0, 22.8, 0);
  assert.deepEqual(loaded, ['Chandelier_02']);
  stream.update(-26, -6, Math.PI / 2);
  assert.deepEqual(loaded, ['Chandelier_02', 'rock_moss_set_01', 'shrub_02']);
  stream.update(0, 30, Math.PI);
  await Promise.all(requests);
  assert.deepEqual(loaded.slice(2), ['shrub_02', 'bronze_whale_statue']);
});

test('a failed request frees its slot and teleportation changes the next priority', async () => {
  const stream = new ModelStream(1);
  const loaded = [];
  const queue = x => stream.queue(async () => loaded.push(x), [[x, 0, 20]]);
  const west = queue(-16);
  const east = queue(16);
  const first = stream.queue(async () => { throw new Error('offline'); });
  stream.update(-15, 0, 0);
  assert.deepEqual(loaded, []);
  await assert.rejects(first, /offline/);
  stream.update(16, 0, 0);
  await east;
  assert.deepEqual(loaded, [16]);
  await new Promise(resolve => setImmediate(resolve));
  stream.update(-15, 0, 0);
  await west;
  assert.deepEqual(loaded, [16, -16]);
});

test('free slots use live camera priorities even when no new frame has rendered', async () => {
  let x = -16;
  const stream = new ModelStream(1, () => stream.update(x, 0, 0));
  const loaded = [];
  const first = stream.queue(async () => loaded.push('entrance'));
  const west = stream.queue(async () => loaded.push('west'), [[-16, 0, 10]]);
  const east = stream.queue(async () => loaded.push('east'), [[16, 0, 10]]);
  stream.update(x, 0, 0);
  assert.deepEqual(loaded, ['entrance']);
  x = 16;
  await Promise.all([first, east]);
  assert.deepEqual(loaded, ['entrance', 'east']);
  x = -16;
  stream.update(x, 0, 0);
  await west;
  assert.deepEqual(loaded, ['entrance', 'east', 'west']);
});

const read = path => readFileSync(new URL('../../public/' + path, import.meta.url));

test('mobile variants preserve the model materials and reduce triangle and texture budgets', () => {
  const parse = bytes => JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  const triangles = doc => doc.meshes.flatMap(m => m.primitives)
    .reduce((n, p) => n + doc.accessors[p.indices].count / 3, 0);
  for (const id of assets.models) {
    const original = parse(read(`models/ph/${id}.glb`));
    const mobile = parse(read(`models/ph/mobile/${id}.glb`));
    assert.equal(mobile.materials.length, original.materials.length);
    assert.equal(mobile.images.length, original.images.length);
    assert.ok(triangles(mobile) > 0 && triangles(mobile) < triangles(original) / 2, id);
  }
  let total = 0;
  for (const id of assets.textures) {
    const file = read(`tex/512/${id}.webp`);
    assert.equal(file.toString('ascii', 8, 12), 'WEBP');
    assert.ok(file.length < read(`tex/1k/${id}.webp`).length);
    total += file.length;
  }
  assert.ok(total < 400000, `Mobile normal maps: ${total} bytes`);
});
