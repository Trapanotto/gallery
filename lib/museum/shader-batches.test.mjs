import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { entranceShaders, ShaderBatch } from './shader-batches.ts';

test('shader selection respects hidden ancestors without reparenting or duplicating lights', () => {
  const scene = new THREE.Scene();
  const room = new THREE.Group();
  room.visible = false;
  const wall = new THREE.Mesh();
  const sculpture = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
  const dust = new THREE.Points();
  const label = new THREE.Sprite();
  const edge = new THREE.Line();
  edge.visible = false;
  wall.add(edge);
  room.add(sculpture, dust, new THREE.PointLight());
  scene.add(wall, room, label, new THREE.DirectionalLight());

  const { entrance, later } = entranceShaders(scene);
  const first = [];
  entrance.traverse(o => first.push(o));
  assert.deepEqual(first, [wall, label]);
  assert.deepEqual(later, [edge, sculpture, dust]);
  const next = new ShaderBatch();
  next.objects.push(...later);
  const lights = [];
  next.traverseVisible(o => { if (o.isLight) lights.push(o); });
  assert.equal(lights.length, 0);
  assert.equal(sculpture.parent, room);
  assert.equal(edge.parent, wall);
  assert.equal(room.visible, false);
});

test('entrance view defers rear meshes, keeping sky and intersecting bounds', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 100);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  const front = new THREE.Mesh(new THREE.BoxGeometry());
  const rear = front.clone();
  rear.position.z = 14;
  const sky = rear.clone();
  sky.frustumCulled = false;
  const edge = new THREE.Mesh(new THREE.BoxGeometry(6, 6, 6));
  edge.position.x = 7;
  scene.add(front, rear, sky, edge);
  scene.updateMatrixWorld();
  const { entrance, later } = entranceShaders(scene, camera);
  assert.deepEqual(entrance.objects, [front, sky, edge]);
  assert.deepEqual(later, [rear]);
});

test('the next shader batch prepares the wings without blocking the entrance', () => {
  const scene = new THREE.Scene();
  const entrance = new THREE.Mesh(), frame = new THREE.Mesh(), distant = new THREE.Mesh();
  frame.visible = distant.visible = false;
  frame.userData.afterEntrance = true;
  scene.add(entrance, frame, distant);
  const plan = entranceShaders(scene);
  assert.deepEqual(plan.entrance.objects, [entrance]);
  assert.equal(plan.later.pop(), frame);
  assert.equal(plan.later.pop(), distant);
});
