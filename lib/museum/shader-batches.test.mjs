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
