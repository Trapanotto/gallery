import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrival, blocked, move, pick, route, viewpoint, type P2 } from '../src/nav.ts';
import { Quality, guess } from '../src/quality.ts';
import { ROOMS } from '../src/rooms.ts';
import { ATLAS_WIDTH, ATRIUM, TERRACE, atlasHeight, cellAt, cells, faces, paintings, portals } from '../src/world.ts';
import { visible } from '../src/visibility.ts';
import { mul, perspective, view } from '../src/math.ts';

test('every room shows its ten works, none overlapping', () => {
  assert.equal(paintings.length, 200);
  paintings.forEach((p, i) => assert.equal(p.id, `${Math.floor(i / 10)}-${i % 10}`));
  for (let c = 0; c < 20; c++) {
    const own = paintings.filter(p => p.cell === c), cell = cells[c]!;
    assert.equal(own.length, 10);
    for (const p of own) {
      const half = p.size / 2 + 0.1, x = Math.abs(p.n[2]) * half, z = Math.abs(p.n[0]) * half;
      assert.ok(p.p[0] - x > cell.min[0] - 0.1 && p.p[0] + x < cell.max[0] + 0.1 && p.p[2] - z > cell.min[2] - 0.1 && p.p[2] + z < cell.max[2] + 0.1, p.id);
      for (const q of own) if (q !== p && q.n[0] === p.n[0] && q.n[2] === p.n[2]) assert.ok(Math.hypot(q.p[0] - p.p[0], q.p[2] - p.p[2]) > (p.size + q.size) / 2 + 0.2, `${p.id} ${q.id}`);
      const w = p.wall, len = w.u[0] ** 2 + w.u[2] ** 2;
      for (const k of [-half, half]) { // clear of doorways
        const s = ((p.p[0] + p.n[2] * k - w.o[0]) * w.u[0] + (p.p[2] - p.n[0] * k - w.o[2]) * w.u[2]) / len;
        assert.ok(!w.holes.some(h => s > h[0] && s < h[2]), `${p.id} hangs in a doorway`);
      }
    }
  }
});
test('lightmap charts stay inside the atlas and never overlap', () => {
  for (let a = 0; a < 3; a++) {
    const used = new Uint8Array(ATLAS_WIDTH * atlasHeight[a]!); assert.ok(atlasHeight[a]! < 2048);
    for (const f of faces) if (cells[f.cell]!.atlas === a) { const [x, y, w, h] = f.chart; for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { assert.ok(i < ATLAS_WIDTH && !used[j * ATLAS_WIDTH + i]); used[j * ATLAS_WIDTH + i] = 1; } }
  }
});
test('every place can be reached on foot from the entrance', () => {
  const start: P2 = [0, 11.4]; assert.ok(!blocked(...start));
  for (let c = 0; c < cells.length; c++) {
    const a = arrival(c); assert.equal(cellAt(a.p[0], a.p[2]), c); assert.ok(!blocked(a.p[0], a.p[2]), `arrival ${c}`);
    const way = route(start, [a.p[0], a.p[2]]); assert.ok(way, `no way to ${c}`);
    let at = start;
    for (const p of way) { const n = move(...at, p[0] - at[0], p[1] - at[1]); assert.ok(Math.hypot(n[0] - p[0], n[1] - p[1]) < 0.1, `stuck on the way to ${c}`); at = n; }
  }
});
test('walls hold at any speed', () => {
  let s = 1; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  let at: P2 = [0, 11];
  for (let i = 0; i < 20000; i++) {
    const a = r() * 6.283, d = r() * 1.2; at = move(...at, Math.cos(a) * d, Math.sin(a) * d);
    assert.ok(!blocked(...at, 0.3), `inside a wall at ${at}`); assert.ok(at[0] > -74.1 && at[0] < 74.1 && at[1] > -22 && at[1] < 13, `outside at ${at}`);
  }
});
test('each work can be viewed in portrait and landscape and tapped from there', () => {
  for (const aspect of [0.46, 0.75, 1.78, 2.2]) for (const p of paintings) {
    const v = viewpoint(p, aspect < 1 ? 1.42 : 1.08, aspect), c = cells[p.cell]!;
    assert.ok(v.p[0] > c.min[0] && v.p[0] < c.max[0] && v.p[2] > c.min[2] && v.p[2] < c.max[2]);
    assert.equal(pick(v.p, [-p.n[0], 0, -p.n[2]])?.work, p);
  }
});
test('visibility covers the enfilade and stops at walls', () => {
  const see = (cell: number, yaw: number) => { const a = arrival(cell), c = cells[cell]!, z = (c.min[2] + c.max[2]) / 2; return visible([a.p[0], 1.6, z], mul(perspective(1.08, 1.7, 0.08, 400), view([a.p[0], 1.6, z], yaw, 0))); };
  assert.deepEqual(see(0, Math.PI / 2).slice(0, 5).sort(), [0, 1, 2, 3, 4]);
  assert.ok(!see(0, Math.PI / 2).includes(10));
  assert.ok(see(ATRIUM, 0).includes(TERRACE));
  assert.equal(portals.length, 23);
});
test('hardware is sorted into sensible tiers', () => {
  assert.equal(guess('ANGLE (Google, Vulkan 1.3 (SwiftShader Device))', false, 8, 8), 0);
  assert.equal(guess('ANGLE (Intel, Intel(R) UHD Graphics 620)', false, 8, 8), 0);
  assert.equal(guess('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070)', false, 16, 8), 2);
  assert.equal(guess('ANGLE (Apple, ANGLE Metal Renderer: Apple M4)', false, 10, 8), 2);
  assert.equal(guess('Apple GPU', true, 6, 8), 1);
  assert.equal(guess('Adreno (TM) 506', true, 8, 4), 0);
  assert.equal(guess('Adreno (TM) 740', true, 8, 8), 1);
  assert.equal(guess('Mali-G52', true, 8, 4), 0);
  assert.equal(ROOMS.length, 20);
});
test('resolution follows the load, and a capped display keeps full resolution', () => {
  Object.assign(globalThis, { location: { search: '' } });
  const run = (time: (scale: number, tier: number) => number, start: 0 | 1 | 2) => { const q = new Quality(start); for (let i = 0; i < 6000; i++) q.tick(time(q.scale, q.tier)); return q; };
  const free = run(() => 16.7, 2); assert.deepEqual([free.tier, free.scale], [2, 1]);
  const capped = run(() => 33.4, 1); assert.deepEqual([capped.tier, capped.scale], [1, 1]);
  const heavy = run(s => 4 + 22 * s * s, 2); assert.equal(heavy.tier, 2); assert.ok(heavy.scale < 0.95 && 4 + 22 * heavy.scale ** 2 < 20.1, String(heavy.scale));
  const weak = run((s, t) => [6, 40, 90][t]! * s * s + 8, 2); assert.equal(weak.tier, 0);
});
