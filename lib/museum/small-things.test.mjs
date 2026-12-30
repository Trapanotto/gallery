import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Mesh, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sortedBySize, trimSmallThings } from './small-things.ts';

test('furniture ranges follow movement, quality, shadow refresh and newly added meshes', t => {
  const parts = [2, 0.2].map(size => new BoxGeometry(size, size, size));
  for (const part of parts) part.computeBoundingSphere();
  function register() {
    const mesh = new Mesh(mergeGeometries(parts));
    sortedBySize(mesh, parts);
    t.after(() => mesh.geometry.dispose());
    return mesh.geometry;
  }
  const geo = register();
  const distance = t.mock.method(geo.boundingBox, 'distanceToPoint');
  const write = t.mock.method(geo, 'setDrawRange');
  const eye = new Vector3(0, 0, 10);
  trimSmallThings(eye, 0.1);
  assert.equal(geo.drawRange.count, 36);
  trimSmallThings(eye.clone(), 0.1);
  assert.equal(distance.mock.callCount(), 1);
  eye.z = 11;
  trimSmallThings(eye, 0.1);
  assert.equal(distance.mock.callCount(), 2);
  assert.equal(write.mock.callCount(), 1);
  eye.z = 30;
  trimSmallThings(eye, 0.1);
  assert.equal(geo.drawRange.count, 0);
  trimSmallThings(eye, 0);
  assert.equal(geo.drawRange.count, 72);
  trimSmallThings(eye, 0.01);
  assert.equal(geo.drawRange.count, 36);
  const second = register();
  trimSmallThings(eye, 0.01);
  assert.equal(second.drawRange.count, 36);
});
