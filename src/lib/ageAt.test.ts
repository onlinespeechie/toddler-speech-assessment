// Run: node --test src/lib/ageAt.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { ageAt, outOfRangeReason } from './ageAt.ts';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

test('months and days', () => {
  assert.deepEqual(ageAt(d(2026, 3, 18), d(2026, 11, 30)), { months: 8, days: 12 });
  assert.deepEqual(ageAt(d(2022, 8, 27), d(2026, 11, 30)), { months: 51, days: 3 });
  assert.deepEqual(ageAt(d(2026, 1, 31), d(2026, 3, 1)), { months: 1, days: 1 }); // 31 Jan + 1 month clamps to 28 Feb
});

test('range edges', () => {
  assert.equal(outOfRangeReason(8), 'too young');
  assert.equal(outOfRangeReason(9), null);
  assert.equal(outOfRangeReason(44), null);
  assert.equal(outOfRangeReason(45), 'too old');
});
