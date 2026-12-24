import test from 'node:test';
import assert from 'node:assert/strict';
import { getCurrentZone, resolveMovement } from './navigation.ts';
import { CABINET_DOOR, DEPOT, LIFT, RACK, depotAt, depotFloor } from './depot-spec.ts';

const walk = (points, rack = -1) => {
  let [x, y, z] = depotAt(...points[0]);
  let p = { x, y, z };
  for (const q of points.slice(1)) {
    const [tx, , tz] = depotAt(...q);
    for (let i = 0; i < 900 && Math.hypot(tx - p.x, tz - p.z) > 0.08; i++) {
      const d = Math.hypot(tx - p.x, tz - p.z);
      p = resolveMovement(p.x, p.y, p.z, p.x + ((tx - p.x) / d) * 0.05, p.z + ((tz - p.z) / d) * 0.05, undefined, { rack });
    }
    if (Math.hypot(tx - p.x, tz - p.z) > 0.1) return q;
  }
  return null;
};

test('from the lift one gets to the shelves, the easel and the pigments', () => {
  assert.equal(walk([[20.9, LIFT.z], [17, 5.6], [17, 9.2], [13.5, 9.2], [13.5, 5.6], [6.5, 5.2], [2.2, 5.2], [6, 5.4], [5.9, 9.4], [3, 9.4]]), null);
});
test('a rack that is out stands in the way, but one can walk round it', () => {
  const x = RACK.x(6), z = RACK.z0 + RACK.out + 2;
  assert.notEqual(depotFloor(...depotAt(x, z).filter((_, i) => i !== 1), 0.3), null);
  assert.equal(depotFloor(...depotAt(x, z).filter((_, i) => i !== 1), 0.3, 6), null);
  assert.equal(walk([[x + 1.5, 5], [x + 1.5, 7.2], [x - 1.3, 7.2], [x - 1.3, 5]], 6), null);
});
test('walls hold and the badge names the rooms', () => {
  for (let x = -1; x < 24; x += 0.25) for (const z of [-0.2, DEPOT.d + 0.2]) {
    const door = z < 0 && x > CABINET_DOOR[0] && x < CABINET_DOOR[1]; // the only gap leads into the cabinet
    assert.equal(depotFloor(DEPOT.x + x, DEPOT.z + z), door ? DEPOT.y : null);
  }
  assert.equal(getCurrentZone(...depotAt(12, 5.5)).id, 'depot');
  assert.equal(getCurrentZone(...depotAt(3, 5.5)).id, 'studio');
  assert.equal(getCurrentZone(...depotAt(18, -4)).id, 'cabinet');
});
