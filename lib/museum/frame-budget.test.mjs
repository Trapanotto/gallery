import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameBudget, renderRatio } from './frame-budget.ts';

test('pixel ceilings hold after rotation and resizing, including HiDPI screens', () => {
  for (const [w, h] of [[412, 915], [915, 412], [3840, 2160], [1366, 768]]) {
    for (const [tier, cap] of [['mobile', 921600], ['standard', 1500000]]) {
      const ratio = renderRatio(tier, w, h, 3);
      assert.ok(Math.floor(w * ratio) * Math.floor(h * ratio) <= cap);
      assert.equal(renderRatio(tier, w, h, 3, 0.8), ratio * 0.8);
    }
  }
  assert.equal(renderRatio('mobile', 320, 480, 3), 1.2);
  assert.equal(renderRatio('high', 3840, 2160, 1), 1);
});

test('slow frames lower resolution first and a break clears downgrade history', () => {
  const budget = new FrameBudget();
  const sample = () => {
    let result;
    for (let i = 0; i < 25; i++) result = budget.sample('standard', 0.1);
    return result;
  };
  assert.equal(sample(), undefined);
  assert.equal(budget.scale, 0.82);
  sample();
  assert.equal(budget.scale, 0.7);
  assert.equal(sample(), undefined);
  budget.reset();
  assert.equal(sample(), undefined);
  assert.equal(sample(), 'mobile');
  assert.equal(budget.scale, 1);
});
