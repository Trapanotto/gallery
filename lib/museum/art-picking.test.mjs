import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Mesh, PlaneGeometry, Raycaster, Vector3 } from 'three';
import { DIMENSIONS, PAINTING_SLOTS } from './architecture-spec.ts';
import { collectPickables } from './art-picking.ts';

test('crosshair and edge taps preserve all ray hits in both wings', () => {
  const geometry = new PlaneGeometry(DIMENSIONS.ART_FRAME_W, DIMENSIONS.ART_FRAME_H);
  const meshes = PAINTING_SLOTS.map(slot => {
    const mesh = new Mesh(geometry);
    mesh.userData.slot = slot;
    mesh.position.set(...slot.position).addScaledVector(new Vector3(...slot.normal), 0.012);
    mesh.rotation.y = Math.atan2(slot.normal[0], slot.normal[2]);
    mesh.scale.set(slot.scale, slot.scale, 1);
    mesh.updateMatrixWorld();
    return mesh;
  });
  const caster = new Raycaster();
  caster.far = 9;
  const candidates = [];
  const hits = list => caster.intersectObjects(list, false).map(hit => hit.object.id);
  for (const mesh of meshes) {
    const slot = mesh.userData.slot;
    const origin = new Vector3(...slot.standPos);
    origin.y += 1.7;
    for (const offset of [0, -0.499, 0.499]) {
      const point = mesh.localToWorld(new Vector3(offset * DIMENSIONS.ART_FRAME_W, offset * DIMENSIONS.ART_FRAME_H, 0));
      caster.set(origin, point.sub(origin).normalize());
      collectPickables(meshes, caster, candidates);
      assert.ok(candidates.includes(mesh), slot.id);
      assert.deepEqual(hits(candidates), hits(meshes), slot.id);
    }
  }
});

test('keeps non-wall targets and excludes hidden ancestors and out-of-range canvases', () => {
  const group = new Group(), cabinet = new Mesh(), hidden = new Mesh(), distant = new Mesh();
  group.add(hidden);
  group.visible = false;
  distant.userData.slot = { scale: 1 };
  distant.position.z = -20;
  distant.updateMatrixWorld();
  const caster = new Raycaster();
  caster.far = 9;
  const result = [hidden];
  collectPickables([cabinet, hidden, distant], caster, result);
  assert.deepEqual(result, [cabinet]);
});
