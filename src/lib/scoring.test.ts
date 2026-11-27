// Run: node --test src/lib/scoring.test.ts   (case numbers are tab 7 "#")
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreOutcome, speechClarityConcern } from './scoring.ts';

test('case 27: Usually x3 (avg 4.0) is no concern', () => assert.equal(speechClarityConcern([4, 4, 4]), false));
test('case 28: Usually, Sometimes, Rarely (avg 3.0) is a concern', () => assert.equal(speechClarityConcern([4, 3, 2]), true));
test('case 29: Always, Always, Sometimes (avg 4.3) is no concern', () => assert.equal(speechClarityConcern([5, 5, 3]), false));
test('no ICS answers is no concern', () => assert.equal(speechClarityConcern([]), false));

test('case 30/31: 34-38 mo', () => {
  assert.equal(scoreOutcome(36, 0, 42), 'At Risk');
  assert.equal(scoreOutcome(36, 0, 45), 'On Track');
});
test('case 32: 12 mo 19 / 20 / 35', () => {
  assert.deepEqual([19, 20, 35].map((s) => scoreOutcome(12, 0, s)), ['Delayed', 'At Risk', 'On Track']);
});
test('case 36: 10 mo 24 / 25 / 40', () => {
  assert.deepEqual([24, 25, 40].map((s) => scoreOutcome(10, 0, s)), ['Delayed', 'At Risk', 'On Track']);
});
test('14 mo uses 19 / 34', () => {
  assert.deepEqual([19, 20, 34, 35].map((s) => scoreOutcome(14, 5, s)), ['Delayed', 'At Risk', 'At Risk', 'On Track']);
});
test('band edges by days', () => {
  assert.equal(scoreOutcome(25, 15, 26), 'At Risk'); // 23-25 mo: 0-25 / 26-40
  assert.equal(scoreOutcome(28, 15, 30), 'At Risk'); // 25-28: 26-40, 30 is At Risk
  assert.equal(scoreOutcome(28, 16, 30), 'Delayed'); // 28-31: 0-30
  assert.equal(scoreOutcome(34, 15, 26), 'At Risk'); // 31-34: 26-35
  assert.equal(scoreOutcome(34, 16, 30), 'Delayed'); // 34-38: 0-30
});
