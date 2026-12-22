import test from 'node:test';
import assert from 'node:assert/strict';
import {
  m4,
  extractFrustum,
  frustumIntersectsAABB,
  rayFromNDC,
  rayIntersectAABB,
  damp,
} from './math.ts';

test('m4 multiply & invert round-trip yields identity', () => {
  const a = m4.create();
  m4.fromEulerYXZ(a, 12.5, -3.2, 8.1, 0.35, -1.1, 0.12, 1.5, 0.8, 2.0);
  const inv = m4.create();
  assert.ok(m4.invert(inv, a));
  const prod = m4.create();
  m4.multiply(prod, a, inv);
  for (let i = 0; i < 16; i++) {
    const exp = i % 5 === 0 ? 1 : 0;
    assert.ok(Math.abs(prod[i] - exp) < 1e-4, `entry ${i}: got ${prod[i]}, expected ${exp}`);
  }
});

test('frustum culling keeps visible AABBs and rejects behind-camera boxes', () => {
  const proj = m4.create();
  const view = m4.create();
  const vp = m4.create();
  m4.perspective(proj, Math.PI / 3, 16 / 9, 0.5, 100);
  m4.lookAt(view, [0, 2, 10], [0, 2, 0], [0, 1, 0]);
  m4.multiply(vp, proj, view);
  const planes = extractFrustum(vp);

  assert.equal(frustumIntersectsAABB(planes, { minX: -1, minY: 1, minZ: -2, maxX: 1, maxY: 3, maxZ: 2 }), true);
  assert.equal(frustumIntersectsAABB(planes, { minX: -1, minY: 1, minZ: 20, maxX: 1, maxY: 3, maxZ: 24 }), false);
  assert.equal(frustumIntersectsAABB(planes, { minX: 40, minY: 1, minZ: -2, maxX: 44, maxY: 3, maxZ: 2 }), false);
});

test('rayFromNDC & rayIntersectAABB hit centered target accurately', () => {
  const proj = m4.create();
  const view = m4.create();
  const vp = m4.create();
  const invVP = m4.create();
  m4.perspective(proj, Math.PI / 3, 16 / 9, 0.5, 100);
  m4.lookAt(view, [0, 0, 10], [0, 0, 0], [0, 1, 0]);
  m4.multiply(vp, proj, view);
  assert.ok(m4.invert(invVP, vp));

  const ray = rayFromNDC(0, 0, invVP);
  const hit = rayIntersectAABB(ray, { minX: -1, minY: -1, minZ: -1, maxX: 1, maxY: 1, maxZ: 1 });
  assert.ok(hit !== null && Math.abs(hit - 8.5) < 0.25, `unexpected hit dist: ${hit}`);
  const miss = rayIntersectAABB(ray, { minX: 5, minY: -1, minZ: -1, maxX: 7, maxY: 1, maxZ: 1 });
  assert.equal(miss, null);
});

test('damp converges monotonically toward target', () => {
  let v = 0;
  for (let i = 0; i < 60; i++) v = damp(v, 5, 6, 1 / 60);
  assert.ok(v > 4.95 && v <= 5.0001);
});
