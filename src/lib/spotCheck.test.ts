// Run: node --test src/lib/spotCheck.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSpotCheck, csvCell, type QInfo, type SubRow } from './spotCheck.ts';

const D = (s: string) => new Date(s + 'T00:00:00Z');
const qs: QInfo[] = [
  { id: 'q41', code: 'Q41', options: [] },
  { id: 'q9', code: 'Q9', options: [] },
  { id: 'i1', code: 'ICS-1', options: [{ text: 'Mostly clear', weight: 10 }, { text: 'Hard to understand', weight: 0 }] },
  { id: 'i2', code: 'ICS-2', options: [{ text: 'Mostly clear', weight: 10 }, { text: 'Hard to understand', weight: 0 }] },
];
const sub = (o: Partial<SubRow>): SubRow => ({
  id: 's1', createdAt: D('2026-11-30'), childDob: D('2024-03-15'), parentName: 'A, B', parentEmail: 'p@x.com', totalScore: 40,
  scoreStatus: 'Delayed', communicationStage: 'WORD EXPLORER', speechClarity: 'NO CONCERN', delayFlag: 'Early concern', delayFlagTagId: 26319140,
  answers: [{ questionId: 'q41', value: 'Yes' }, { questionId: 'i1', value: 'Mostly clear' }, { questionId: 'i2', value: 'Hard to understand' }], ...o,
});

test('one row per submission, columns in question order, derived fields', () => {
  const lines = buildSpotCheck([sub({})], qs).trim().split('\n');
  assert.equal(lines.length, 2);
  const [h, r] = lines.map((l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')));
  const col = (name: string) => r[h.indexOf(name)];
  assert.ok(h.indexOf('Q9') < h.indexOf('Q41'));           // numeric order, not alphabetical
  assert.equal(col('Parent name'), 'A, B');                 // comma survives quoting
  assert.equal(col('Age at completion (months)'), '32');
  assert.equal(col('Q41'), 'Yes');
  assert.equal(col('Q9'), '');                              // not shown = blank
  assert.equal(col('Speech clarity average'), '5.00');
  assert.equal(col('Speech clarity concern'), 'no');
  assert.equal(col('Kit tags applied (derived)'), '3672935 3673005 26319140');
  assert.equal(col('Repeat quiz'), 'no');
});

test('repeat quiz links to the previous submission, case-insensitive email', () => {
  const first = sub({ id: 'a', createdAt: D('2026-09-01'), parentEmail: 'P@X.com' });
  const second = sub({ id: 'b', createdAt: D('2026-11-30') });
  const csv = buildSpotCheck([second], qs, [first, second]).trim().split('\n')[1];
  assert.ok(csv.endsWith('yes,a'));
});

test('csv quoting', () => assert.equal(csvCell('a"b,c'), '"a""b,c"'));

test('suffixed question codes sort Q64, Q64a, Q64b; old early-concern stage still gets the Engager tag', () => {
  const q = ['Q64b', 'Q64', 'Q9', 'Q64a'].map((c) => ({ id: c, code: c, options: [] }));
  const h = buildSpotCheck([], q).trim().split(',');
  assert.deepEqual(h.filter((x) => /^Q/.test(x)), ['Q9', 'Q64', 'Q64a', 'Q64b']);
  const row = buildSpotCheck([sub({ communicationStage: 'ENGAGER (EARLY COMMUNICATION CONCERN)', delayFlagTagId: null, delayFlag: null })], qs).trim().split('\n')[1];
  assert.ok(row.includes('3672935 3672938'));
});
