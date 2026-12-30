import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Scene } from 'three';
import { installSceneWatch, releaseSceneMatrices, updateSceneMatrices } from './still-matrices.ts';

installSceneWatch();

test('detached model assembly leaves scene matrices cached until attachment', t => {
  const scene = new Scene(), room = new Group();
  scene.add(room);
  t.after(() => releaseSceneMatrices(scene));
  const refresh = t.mock.method(scene, 'updateMatrixWorld');
  updateSceneMatrices(scene);
  const model = new Group(), part = new Group();
  model.add(part);
  new Scene().add(new Group());
  updateSceneMatrices(scene);
  assert.equal(refresh.mock.callCount(), 1);

  room.position.x = 5;
  part.position.x = 2;
  room.add(model);
  updateSceneMatrices(scene);
  assert.equal(refresh.mock.callCount(), 2);
  assert.equal(part.matrixWorld.elements[12], 7);

  // Moving an attached child to a detached parent must invalidate its old scene.
  new Group().add(part);
  updateSceneMatrices(scene);
  assert.equal(refresh.mock.callCount(), 3);
  part.position.x = 9;
  updateSceneMatrices(scene, true);
  assert.equal(part.matrixWorld.elements[12], 7);
});

test('switching and releasing scenes cannot reuse stale matrix lists', t => {
  const first = new Scene(), second = new Scene();
  const refresh = t.mock.method(second, 'updateMatrixWorld');
  updateSceneMatrices(first);
  updateSceneMatrices(second);
  releaseSceneMatrices(first);
  updateSceneMatrices(second);
  assert.equal(refresh.mock.callCount(), 1);
  releaseSceneMatrices(second);
  updateSceneMatrices(second);
  assert.equal(refresh.mock.callCount(), 2);
  releaseSceneMatrices(second);
});
