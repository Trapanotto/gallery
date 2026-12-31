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

function run(budget, tier, fps, seconds) {
  for (let i = 0; i < fps * seconds; i++) {
    const change = budget.sample(tier, 1 / fps);
    if (change) return change;
  }
}

test('Ultra requires sustained headroom and a failed trial has a cooldown', () => {
  const b = new FrameBudget('high');
  assert.equal(run(b, 'high', 60, 9), undefined);
  assert.equal(run(b, 'high', 60, 2), 'ultra');
  assert.equal(run(b, 'ultra', 40, 6), 'high');
  assert.equal(b.scale, 1);
  assert.equal(run(b, 'high', 60, 55), undefined);
  assert.equal(run(b, 'high', 60, 7), 'ultra');
});

test('mobile, standard and data saver do not trigger Ultra streaming', () => {
  for (const tier of ['standard', 'mobile']) {
    assert.equal(run(new FrameBudget(tier), tier, 120, 20), undefined);
  }
  assert.equal(run(new FrameBudget('high', true), 'high', 60, 15), undefined);
  const uneven = new FrameBudget('high');
  // Fast on average, but every tenth frame misses the refresh deadline.
  for (let i = 0; i < 1300; i++) {
    assert.equal(uneven.sample('high', i % 10 ? 0.01 : 0.04), undefined);
  }
});

test('Ultra supersamples ordinary displays without unbounded HiDPI allocations', () => {
  assert.equal(renderRatio('ultra', 1920, 1080, 1), 1.25);
  assert.equal(renderRatio('ultra', 1280, 720, 0.5), 0.5);
  const ratio = renderRatio('ultra', 5120, 2880, 3);
  assert.ok(Math.floor(5120 * ratio) * Math.floor(2880 * ratio) <= 9437184);
});
