import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAINTING_SLOTS, CATEGORIES, LANDMARKS } from './architecture-spec.ts';
import { getCurrentZone, getFloorHeight } from './navigation.ts';

test('all 200 manifest artworks map cleanly to 200 unique category slots', () => {
  const manifest = JSON.parse(fs.readFileSync('public/art/manifest.json', 'utf8'));
  assert.equal(manifest.length, 200);
  assert.equal(PAINTING_SLOTS.length, 200);

  const slotIds = new Set(PAINTING_SLOTS.map((s) => s.id));
  assert.equal(slotIds.size, 200, 'Every painting slot ID must be unique');

  for (let cat = 0; cat < 20; cat++) {
    const manifestCount = manifest.filter((a) => a.category === cat).length;
    const slotCount = PAINTING_SLOTS.filter((s) => s.category === cat).length;
    assert.equal(manifestCount, 10, `Manifest category ${cat} count`);
    assert.equal(slotCount, 10, `Slot category ${cat} count`);
  }
});

test('every category has 10 paintings and matching wing/floor metadata', () => {
  for (const cat of CATEGORIES) {
    const items = PAINTING_SLOTS.filter((s) => s.category === cat.id);
    assert.equal(items.length, 10, `Category ${cat.id} (${cat.name}) should have 10 slots`);
    for (const item of items) {
      assert.equal(item.wing, cat.wing);
      assert.equal(item.floor, cat.floor);
    }
  }
});

test('no two paintings on the same wall overlap (spacing >= 2.0m)', () => {
  const byWall = new Map();
  for (const slot of PAINTING_SLOTS) {
    if (!byWall.has(slot.wallId)) byWall.set(slot.wallId, []);
    byWall.get(slot.wallId).push(slot);
  }
  for (const [wallId, slots] of byWall.entries()) {
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i].position;
        const b = slots[j].position;
        const dist = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        assert.ok(
          dist >= 1.95,
          `Overlap on ${wallId}: ${slots[i].id} and ${slots[j].id} are only ${dist.toFixed(2)}m apart`,
        );
      }
    }
  }
});

test('every painting standPos is walkable on its floor', () => {
  for (const slot of PAINTING_SLOTS) {
    const expectedY = slot.floor === 0 ? 0 : 5.6;
    const h = getFloorHeight(slot.standPos[0], slot.standPos[2], expectedY, 0.2);
    assert.notEqual(
      h,
      null,
      `Painting ${slot.id} on ${slot.wallId} has unwalkable standPos ${JSON.stringify(slot.standPos)}`,
    );
    assert.ok(Math.abs(h - expectedY) < 0.2, `Painting ${slot.id} standPos height mismatch: ${h} vs ${expectedY}`);
  }
});

test('all landmarks are walkable on expected floor', () => {
  for (const lm of LANDMARKS) {
    const expectedY = lm.pos[1];
    const h = getFloorHeight(lm.pos[0], lm.pos[2], expectedY, 0.35);
    assert.notEqual(h, null, `Landmark ${lm.id} at ${JSON.stringify(lm.pos)} must be walkable`);
    assert.ok(Math.abs(h - expectedY) < 0.25, `Landmark ${lm.id} height mismatch: ${h} vs ${expectedY}`);
  }
});

test('continuous stair ascent from Rotunda ground floor to Skybridge mezzanine', () => {
  let y = 0;
  for (const side of [-1, 1]) {
    y = 0;
    const x = side * 11.9;
    for (let z = -9.5; z >= -24.0; z -= 0.5) {
      const next = getFloorHeight(x, z, y, 0.35);
      assert.notEqual(next, null, `Stair path blocked at x=${x}, z=${z}, y=${y}`);
      assert.ok(Math.abs(next - y) <= 0.4, `Sudden step at x=${x}, z=${z}: ${y} -> ${next}`);
      y = next;
    }
    assert.ok(Math.abs(y - 5.6) < 0.05, `Top of stair side ${side} should land at 5.6m, got ${y}`);
  }
});

test('continuous walk from Entry Portico through Rotunda to Helvetia & Oneiric wings and Alpine Belvedere', () => {
  // Entry -> Rotunda around pool -> Belvedere
  let y = 0;
  for (let z = 23.0; z >= 6.5; z -= 0.5) {
    const next = getFloorHeight(0, z, y, 0.35);
    assert.notEqual(next, null, `Blocked entering Rotunda at z=${z}`);
    y = next;
  }
  // Rotunda -> West Portal -> Helvetia GF
  for (let x = -7.0; x >= -24.0; x -= 0.5) {
    const next = getFloorHeight(x, 0, 0, 0.35);
    assert.notEqual(next, null, `Blocked walking to Helvetia GF at x=${x}`);
  }
  // Rotunda -> East Portal -> Oneiric GF
  for (let x = 7.0; x <= 24.0; x += 0.5) {
    const next = getFloorHeight(x, 0, 0, 0.35);
    assert.notEqual(next, null, `Blocked walking to Oneiric GF at x=${x}`);
  }
});

test('WC Temple, Secret Vault, Courtyard, North Lake Pier, and South Forecourt Plaza are continuously walkable', () => {
  // Entry -> WC Temple
  for (let x = 5.0; x <= 12.6; x += 0.4) {
    assert.notEqual(getFloorHeight(x, 20.6, 0, 0.35, { wcOpen: true }), null, `WC blocked at x=${x}`);
  }
  // Entry -> Secret Vault (blocked when sealed, open when unsealed)
  assert.equal(getFloorHeight(-11.0, 20.6, 0, 0.35, { vaultOpen: false }), null, 'Vault must be blocked when sealed');
  for (let x = -5.0; x >= -11.4; x -= 0.4) {
    assert.notEqual(getFloorHeight(x, 20.6, 0, 0.35, { vaultOpen: true }), null, `Vault blocked at x=${x}`);
  }
  // Helvetia GF -> Botanical Courtyard
  for (let z = 3.0; z >= -2.5; z -= 0.4) {
    assert.notEqual(getFloorHeight(-36.0, z, 0, 0.35, { courtyardOpen: true }), null, `Courtyard blocked at z=${z}`);
  }
  // North Apse -> Terrace -> Alpine Pier
  let yN = 0;
  for (let z = -34.0; z >= -60.5; z -= 0.6) {
    const next = getFloorHeight(0, z, yN, 0.35, { northOpen: true });
    assert.notEqual(next, null, `North outdoor pier blocked at z=${z}, y=${yN}`);
    yN = next;
  }
  assert.ok(Math.abs(yN + 0.85) < 0.05, `Pier end should be at -0.85m, got ${yN}`);
  // Entry -> South Forecourt Plaza
  let yS = 0;
  for (let z = 23.0; z <= 34.0; z += 0.5) {
    const next = getFloorHeight(0, z, yS, 0.35, { southOpen: true });
    assert.notEqual(next, null, `South plaza blocked at z=${z}, y=${yS}`);
    yS = next;
  }
  assert.ok(Math.abs(yS + 0.6) < 0.05, `South plaza should be at -0.60m, got ${yS}`);
});

test('continuous walk across Alpen-Skybridge between Helvetia OG and Oneiric OG with zero threshold snag', () => {
  for (let x = -24.0; x <= 24.0; x += 0.1) {
    const h = getFloorHeight(x, -24.1, 5.6, 0.42);
    assert.equal(h, 5.6, `Skybridge threshold blocked at x=${x.toFixed(2)}`);
  }
});

test('no piece of furniture stands in another', async () => {
  const { FURNITURE } = await import('./architecture-spec.ts');
  const solid = FURNITURE.filter((f) => !f.open);
  const corners = (f) => [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]].map(([a, b]) => {
    const lx = (a * f.w) / 2, lz = (b * f.d) / 2;
    return [f.x + lx * Math.cos(f.rot) + lz * Math.sin(f.rot), f.z - lx * Math.sin(f.rot) + lz * Math.cos(f.rot)];
  });
  const inside = ([x, z], f) => {
    const dx = x - f.x, dz = z - f.z;
    return Math.abs(dx * Math.cos(f.rot) - dz * Math.sin(f.rot)) < f.w / 2 && Math.abs(dx * Math.sin(f.rot) + dz * Math.cos(f.rot)) < f.d / 2;
  };
  for (const a of solid) for (const b of solid) {
    if (a === b || Math.abs(a.y - b.y) > 1) continue;
    assert.ok(!corners(a).some((c) => inside(c, b)), `${a.kind} at ${a.x},${a.z} stands in ${b.kind} at ${b.x},${b.z}`);
  }
});

test('all 200 painting standPos resolve to their exact category and no wall splits categories', () => {
  const byWall = new Map();
  for (const slot of PAINTING_SLOTS) {
    const zone = getCurrentZone(slot.standPos[0], slot.standPos[1], slot.standPos[2]);
    assert.equal(
      zone.category,
      slot.category,
      `Painting ${slot.id} at ${JSON.stringify(slot.standPos)} resolved to zone ${zone.id} (cat ${zone.category}) instead of ${slot.category}`,
    );
    if (!byWall.has(slot.wallId)) byWall.set(slot.wallId, new Set());
    byWall.get(slot.wallId).add(slot.category);
  }
  for (const [wallId, cats] of byWall.entries()) {
    assert.equal(cats.size, 1, `Wall ${wallId} splits multiple categories: ${[...cats].join(', ')}`);
  }
});
