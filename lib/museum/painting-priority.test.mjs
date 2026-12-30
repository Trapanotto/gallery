import assert from 'node:assert/strict';
import test from 'node:test';
import { PAINTING_SLOTS } from './architecture-spec.ts';
import { createPaintingPriority } from './painting-priority.ts';

function wall() {
  return PAINTING_SLOTS.map((slot, i) => ({
    slot,
    mesh: { parent: { visible: true }, visible: i % 3 !== 0 },
    loadedLevel: 'none',
  }));
}

test('nearby works retain the distance and facing priorities of a full scan', () => {
  const works = wall();
  const queue = createPaintingPriority(works);
  for (const slot of PAINTING_SLOTS) {
    const [x, floor, z] = slot.standPos;
    const eye = { x, y: floor + 1.74, z };
    const yaw = Math.atan2(slot.normal[0], slot.normal[2]);
    for (const work of works) work.mesh.parent.visible = work.slot.wing === slot.wing;
    for (const range of [30, 42, 62]) {
      queue.update(eye, yaw, range);
      const expected = new Map();
      for (const work of works) {
        const [px, py, pz] = work.slot.position;
        const dist = Math.hypot(px - x, (py - eye.y) * 1.8, pz - z);
        if (!work.mesh.parent.visible || (!work.mesh.visible && dist >= 14) || dist > range) continue;
        const facing = (-Math.sin(yaw) * (px - x) - Math.cos(yaw) * (pz - z)) / Math.max(0.5, Math.hypot(px - x, pz - z));
        expected.set(work, dist * (facing > 0.55 ? 1 : facing > 0 ? 1.7 : 3));
      }
      assert.equal(queue.nearby.length, expected.size);
      let previous = 0;
      for (const { mp, rank } of queue.nearby) {
        assert.ok(Math.abs(expected.get(mp) - rank) < 1e-10);
        assert.ok(rank >= previous);
        previous = rank;
        expected.delete(mp);
      }
      assert.equal(expected.size, 0);
    }
  }
});

test('hidden wings still evict distant textures after a teleport', () => {
  const works = wall();
  const queue = createPaintingPriority(works);
  for (const work of works) work.mesh.parent.visible = false;
  works[0].loadedLevel = works[1].loadedLevel = 'full';
  works[2].loadedLevel = 'thumb';
  const [x, y, z] = works[0].slot.position;
  queue.update({ x, y, z }, 0, 30);
  assert.equal(queue.nearby.length, 0);
  assert.equal(queue.loaded.length, 3);
  assert.deepEqual(queue.farthestFull().map(c => c.mp), [works[1], works[0]]);
  works[1].loadedLevel = 'none';
  queue.update({ x: x + 60, y, z }, 0, 30);
  assert.equal(queue.loaded.length, 2);
  assert.equal(queue.farthestFull()[0].dist, 60);
});
