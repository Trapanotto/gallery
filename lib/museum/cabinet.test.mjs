import assert from 'node:assert/strict';
import test from 'node:test';
import { CABINET, CABINET_BRUSHES, PLACES, cabinetAt, cabinetFloor } from './cabinet-spec.ts';
import { cabinetFromLink, cabinetLink, emptyCabinet, toggleWork } from './cabinet-store.ts';
import { CABINET_DOOR, DEPOT, depotFloor } from './depot-spec.ts';

test('one can walk from the lift to every place in the cabinet', () => {
  const step = 0.1, pad = 0.3, key = (x, z) => `${Math.round(x / step)},${Math.round(z / step)}`;
  const start = [DEPOT.x + 20.9, DEPOT.z + 5.8], seen = new Set([key(...start)]), queue = [start];
  while (queue.length) {
    const [x, z] = queue.pop();
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const p = [x + dx, z + dz], k = key(...p);
      if (seen.has(k) || depotFloor(...p, pad) === null) continue;
      seen.add(k); queue.push(p);
    }
  }
  for (const { x, z, n } of PLACES) {
    const [wx, , wz] = cabinetAt(x + n[0] * 1.5, z + n[1] * 1.5);
    assert.ok([...seen].some((k) => { const [a, b] = k.split(',').map((v) => v * step); return Math.hypot(a - wx, b - wz) < 0.3; }), `place at ${x}, ${z}`);
  }
});
test('the walls hold and the door lines up with the storage', () => {
  assert.equal(cabinetFloor(CABINET.x - 0.1, CABINET.z + 3), null);
  assert.equal(cabinetFloor(...[cabinetAt(4, 3.5)].map(([x, , z]) => [x, z])[0]), null, 'the bench is solid');
  assert.ok(Math.abs(CABINET_DOOR[1] - CABINET_DOOR[0] - 1.4) < 1e-9);
  for (const b of CABINET_BRUSHES) assert.ok(b.x[1] > b.x[0] && b.z[1] > b.z[0] && b.y[2] > b.y[0]);
});
test('a hang survives the trip through a link', () => {
  let s = { ...emptyCabinet(), colour: 2, title: 'Für Anna & Söhne' };
  s = toggleWork(toggleWork(s, '3-7').state, '12-0').state;
  s = toggleWork(s, '3-7').state;
  assert.deepEqual(cabinetFromLink(new URL(cabinetLink(s, 'https://example.org/gallery/?diagnose#x')).search), s);
  assert.equal(s.works[0], null);
  assert.equal(s.works[1], '12-0');
});
test('nonsense in a link is ignored', () => {
  assert.equal(cabinetFromLink('?kabinett=<script>.../../x'), null);
  assert.equal(cabinetFromLink('?diagnose'), null);
  const s = cabinetFromLink(`?kabinett=1-1.1-1.2-2&wand=99&titel=${'x'.repeat(90)}`);
  assert.deepEqual(s.works.filter(Boolean), ['1-1', '2-2']);
  assert.equal(s.colour, 0);
  assert.equal(s.title.length, 40);
});
test('a ninth work finds no place', () => {
  let s = emptyCabinet();
  for (let i = 0; i < 8; i++) s = toggleWork(s, `0-${i}`).state;
  assert.equal(toggleWork(s, '0-9').done, 'full');
});
