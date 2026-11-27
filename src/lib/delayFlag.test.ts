// Run: node --test src/lib/delayFlag.test.ts   (case numbers are tab 7 "#")
import test from 'node:test';
import assert from 'node:assert/strict';
import { delayFlag, staleFlagTags } from './delayFlag.ts';
import { bandForAge, type Ans, type StageKey } from './commStage.ts';

const R: Ans = 'rarely_not_yet', S: Ans = 'sometimes', N: Ans = 'not_yet';
const flag = (months: number, stage: StageKey, a: Record<string, Ans> = {}) =>
  delayFlag(bandForAge(months, 0), months, stage, (q) => a[q]);

test('case 18: 32 mo Engager = severe, Engager tag', () => assert.deepEqual(flag(32, 'engager'), { level: 'Severe delay', tagId: 26319137 }));
test('case 19: 26 mo Engager = early concern', () => assert.deepEqual(flag(26, 'engager'), { level: 'Early concern', tagId: 26319139 }));
test('case 20: 34 mo Word Explorer = early concern', () => assert.deepEqual(flag(34, 'word_explorer'), { level: 'Early concern', tagId: 26319140 }));
test('case 21: 40 mo Word Explorer = severe', () => assert.deepEqual(flag(40, 'word_explorer'), { level: 'Severe delay', tagId: 26319138 }));
test('case 22: 12 mo Q31 + Q40 rarely = early, under 18', () => assert.deepEqual(flag(12, 'engager', { Q31: R, Q40: R }), { level: 'Early concern', tagId: 26359391 }));
test('case 23: 17 mo Q40 rarely + Q41 not yet = early, under 18', () => assert.deepEqual(flag(17, 'engager', { Q40: R, Q41: N }), { level: 'Early concern', tagId: 26359391 }));
test('case 24: 30 mo Word Connector never flagged', () => assert.equal(flag(30, 'word_connector'), null));
test('case 34: 10 mo Q29/Q30/Q31 all rarely = early, under 18', () => assert.deepEqual(flag(10, 'engager', { Q29: R, Q30: R, Q31: R }), { level: 'Early concern', tagId: 26359391 }));
test('case 35: 10 mo with Q30 Sometimes = no flag', () => assert.equal(flag(10, 'engager', { Q29: R, Q30: S, Q31: R }), null));
test('severe wins over early rules', () => assert.equal(flag(30, 'engager', { Q40: R, Q41: N })?.level, 'Severe delay'));
test('29 mo Engager is early, 30 mo is severe', () => {
  assert.equal(flag(29, 'engager')?.level, 'Early concern');
  assert.equal(flag(30, 'engager')?.level, 'Severe delay');
});
test('35 mo Word Explorer early, 36 severe', () => {
  assert.equal(flag(35, 'word_explorer')?.level, 'Early concern');
  assert.equal(flag(36, 'word_explorer')?.level, 'Severe delay');
});
test('Conversationalist and Word Connector at 40 mo: none', () => {
  assert.equal(flag(40, 'conversationalist'), null);
  assert.equal(flag(40, 'word_connector'), null);
});

const row = (id: string, dob: string, tag: number | null) => ({ id, childDob: new Date(dob), delayFlagTagId: tag });
test('case 25: repeat quiz, same DOB, Early concern then Severe: old tag removed', () => {
  assert.deepEqual(staleFlagTags([row('a', '2024-07-01', 26319139), row('b', '2024-07-01', 26319137)], 'b'), [26319139]);
});
test('repeat quiz, same DOB, no longer flagged: old tag removed', () => {
  assert.deepEqual(staleFlagTags([row('a', '2024-07-01', 26319139), row('b', '2024-07-01', null)], 'b'), [26319139]);
});
test('repeat quiz, same DOB, same flag: nothing removed', () => {
  assert.deepEqual(staleFlagTags([row('a', '2024-07-01', 26319139), row('b', '2024-07-01', 26319139)], 'b'), []);
});
test('case 26: different DOB, child A flag stays when child B is not flagged', () => {
  assert.deepEqual(staleFlagTags([row('a', '2024-07-01', 26319139), row('b', '2025-09-01', null)], 'b'), []);
});
test('child B repeats unflagged while child C holds the same tag: tag stays', () => {
  assert.deepEqual(staleFlagTags([row('a', '2024-07-01', 26319139), row('c', '2023-01-01', 26319139), row('b', '2024-07-01', null)], 'b'), []);
});
