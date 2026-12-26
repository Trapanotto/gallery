import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAINTING_SLOTS } from './architecture-spec.ts';
import { TRAILS, clearTrail, stamp, stampsOn, tidyTrail } from './trails.ts';

test('every stop is a picture that hangs in the house, and only on one card', () => {
  const ids = TRAILS.flatMap((t) => t.stops.map((s) => s.art));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.ok(PAINTING_SLOTS.some((s) => s.id === id), id);
  for (const t of TRAILS) assert.equal(t.stops.length, 6);
});

test('the hint does not give the title away', () => {
  const count = {}, titles = {};
  for (const a of JSON.parse(fs.readFileSync(new URL('../../public/art/manifest.json', import.meta.url)))) titles[`${a.category}-${(count[a.category] = (count[a.category] ?? -1) + 1)}`] = a.title;
  assert.equal(titles['7-6'], 'A Lake in Every Drawer');
  for (const t of TRAILS) for (const s of t.stops) assert.ok(!s.hint.toLowerCase().includes(titles[s.art].toLowerCase()), s.art);
});

test('a stamp is given once, and only for a picture on the card one carries', () => {
  const day = new Date(2026, 11, 24);
  assert.equal(stamp({ active: null, stamps: {} }, '15-0', day), null);
  const one = stamp({ active: 'zeit', stamps: {} }, '15-0', day);
  assert.equal(one.stamps['15-0'], '2026-12-24');
  assert.equal(stamp(one, '15-0', day), null);
  assert.equal(stamp(one, '2-3', day), null);
  assert.equal(stampsOn(one, TRAILS[0]), 1);
  assert.equal(stampsOn(clearTrail(one, TRAILS[0]), TRAILS[0]), 0);
});

test('browsing sequentially through stops of an active trail stamps each stop once', () => {
  const trail = TRAILS[0];
  let state = { active: trail.id, stamps: {} };
  const day = new Date(2026, 11, 26);
  for (const stop of trail.stops) {
    const next = stamp(state, stop.art, day);
    assert.ok(next, stop.art);
    state = next;
  }
  assert.equal(stampsOn(state, trail), trail.stops.length);
  for (const stop of trail.stops) assert.equal(stamp(state, stop.art, day), null);
});

test('damaged storage is not taken over', () => {
  assert.deepEqual(tidyTrail({ active: 'x', stamps: { '15-0': 'gestern', '99-9': '2026-12-24', '6-6': '2026-12-24' } }), { active: null, stamps: { '6-6': '2026-12-24' } });
  assert.deepEqual(tidyTrail(null), { active: null, stamps: {} });
});
