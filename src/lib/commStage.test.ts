// Run: node --test src/lib/commStage.test.ts
// Cases are the communication-stage rows of handover spreadsheet tab 7 (numbers match the "#" column).
import test from 'node:test';
import assert from 'node:assert/strict';
import { commStage, bandForAge, normaliseAnswer, STAGE_LABEL, type Ans, type Band, type StageKey } from './commStage.ts';

const AM: Ans = 'always_mostly', S: Ans = 'sometimes', R: Ans = 'rarely_not_yet', Y: Ans = 'yes', N: Ans = 'not_yet';
const run = (band: Band, a: Record<string, Ans>): StageKey => commStage(band, (q) => a[q]);

const cases: [number, Band, Record<string, Ans>, StageKey][] = [
  [1, '23-25', { Q50: Y, Q44: AM, Q52: AM, Q53: Y, Q56: AM, Q58: AM }, 'conversationalist'],
  [2, '23-25', { Q44: S, Q52: S, Q56: S, Q50: Y }, 'word_connector'],
  [3, '34-38', { Q56: S, Q58: S }, 'word_connector'],
  [4, '34-38', { Q62: Y }, 'engager'],
  [5, '39-44', { Q64: AM }, 'word_explorer'],
  [6, '31-34', { Q58: S, Q60: Y }, 'word_explorer'],
  [7, '23-25', { Q44: R, Q52: S, Q50: Y }, 'word_explorer'],
  [8, '39-44', { Q58: S, Q64: S }, 'word_explorer'],
  [9, '15-16', { Q41: N, Q42: S }, 'engager'],
  [10, '19-20', { Q41: Y, Q49: N, Q44: AM }, 'word_explorer'],
  [11, '28-31', { Q54: Y, Q58: S, Q66: S, Q56: R }, 'word_connector'],
  [12, '31-34', { Q56: AM }, 'conversationalist'],
  [13, '14', { Q41: Y, Q40: AM, Q37: N }, 'word_explorer'],
  [14, '14', { Q41: Y, Q40: R }, 'engager'],
  [15, '12', { Q31: AM, Q40: AM, Q34: Y }, 'engager'],
  [16, '21-22', { Q49: Y, Q44: R, Q56: AM, Q48: Y }, 'conversationalist'],
  [17, '34-38', { Q56: S, Q64: AM, Q58: S, Q66: S }, 'conversationalist'],
  [33, '10', { Q29: AM, Q30: AM, Q31: AM }, 'engager'],
];

for (const [n, band, a, want] of cases) {
  test(`tab 7 case ${n}: ${band} -> ${want}`, () => assert.equal(run(band, a), want));
}

test('age bands', () => {
  assert.equal(bandForAge(9, 0), '10');
  assert.equal(bandForAge(11, 5), '12');
  assert.equal(bandForAge(14, 30), '14');
  assert.equal(bandForAge(25, 15), '23-25');
  assert.equal(bandForAge(25, 16), '25-28');
  assert.equal(bandForAge(28, 16), '28-31');
  assert.equal(bandForAge(34, 16), '34-38');
  assert.equal(bandForAge(39, 0), '39-44');
});

test('answer text from the quiz maps to values', () => {
  assert.equal(normaliseAnswer('Always/Mostly'), 'always_mostly');
  assert.equal(normaliseAnswer('Always / Mostly'), 'always_mostly');
  assert.equal(normaliseAnswer('Rarely/Not Yet'), 'rarely_not_yet');
  assert.equal(normaliseAnswer('Not yet'), 'not_yet');
});

test('old names are still what gets sent until Task 1', () => {
  assert.equal(STAGE_LABEL.word_connector, 'PHRASE USER');
  assert.equal(STAGE_LABEL.word_explorer, 'SINGLE WORD USER');
});
