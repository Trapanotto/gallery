import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeStatic } from './merge-static.ts';

const mat = new THREE.MeshStandardMaterial();

function model() {
  const root = new THREE.Group();
  root.position.set(5, 1, -3);
  root.scale.setScalar(2);
  const arm = new THREE.Group();
  arm.rotation.z = 0.4;
  arm.scale.x = -1; // mirrored part
  root.add(arm);
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 0.25), mat);
    m.position.set(i, 0.3 * i, 0);
    (i % 2 ? arm : root).add(m);
  }
  return root;
}

test('merged parts fill the same space with outward faces, in one draw', () => {
  const root = model();
  const before = new THREE.Box3().setFromObject(root, true);
  mergeStatic(root);
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  assert.equal(meshes.length, 1);
  const after = new THREE.Box3().setFromObject(root, true);
  assert.ok(before.min.distanceTo(after.min) < 1e-5 && before.max.distanceTo(after.max) < 1e-5);
  // Signed volume: positive only if every winding order survived the mirroring
  const g = meshes[0].geometry, p = g.attributes.position;
  const [a, b, c] = [0, 0, 0].map(() => new THREE.Vector3());
  let volume = 0;
  for (let i = 0; i < g.index.count; i += 3) {
    a.fromBufferAttribute(p, g.index.getX(i)); b.fromBufferAttribute(p, g.index.getX(i + 1)); c.fromBufferAttribute(p, g.index.getX(i + 2));
    volume += a.dot(b.cross(c)) / 6;
  }
  assert.ok(Math.abs(volume - 5 * 0.125) < 1e-5, `volume ${volume}`);
});

test('compressed integer attributes keep their values', () => {
  const root = new THREE.Group();
  for (const x of [0, 40]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32767, 0]), 3, true));
    const m = new THREE.Mesh(g, mat);
    m.position.x = x;
    root.add(m);
  }
  mergeStatic(root);
  const p = root.children[0].geometry.attributes.position;
  assert.deepEqual([p.getX(1), p.getX(3), p.getX(4)], [1, 40, 41]);
});

test('moving parts, glass and single materials are left alone', () => {
  const root = model();
  const hand = new THREE.Mesh(new THREE.BoxGeometry(), mat);
  const glass = [0, 1].map(() => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ transparent: true })));
  root.add(hand, ...glass);
  mergeStatic(root, { keep: [hand] });
  assert.equal(hand.parent, root);
  assert.ok(glass.every((g) => g.parent === root));
});
