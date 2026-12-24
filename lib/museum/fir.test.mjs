import test from 'node:test';
import assert from 'node:assert/strict';
import { firSeason } from './fir-spec.ts';

test('the fir stands from Advent until Epiphany', () => {
  for (const [y, m, d, up] of [[2026, 11, 30, false], [2026, 12, 1, true], [2026, 12, 31, true], [2027, 1, 6, true], [2027, 1, 7, false], [2027, 6, 1, false]]) {
    assert.equal(firSeason(new Date(y, m - 1, d)), up, `${y}-${m}-${d}`);
  }
});
