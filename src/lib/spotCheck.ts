// Task 9: spot-check export. Pure functions (see spotCheck.test.ts); the DB reading lives in the API route.
import { ageAt } from './ageAt.ts';
import { bandForAge } from './commStage.ts';

export type SubRow = {
  id: string; createdAt: Date; childDob: Date; parentName: string; parentEmail: string; totalScore: number;
  scoreStatus: string; communicationStage: string; speechClarity: string | null; delayFlag: string | null; delayFlagTagId: number | null;
  answers: { questionId: string; value: string }[];
};
export type QInfo = { id: string; code: string | null; options: { text: string; weight: number }[] };

// Kit tag ids the quiz applies (same ids as the submit route).
const SCORE_TAG: Record<string, number> = { Delayed: 3672935, 'At Risk': 3672943, 'On Track': 3672966 };
const STAGE_TAG: Record<string, number> = {
  ENGAGER: 3672938, 'ENGAGER (EARLY COMMUNICATION CONCERN)': 3672938, 'WORD EXPLORER': 3673005, 'SINGLE WORD USER': 3673005,
  'WORD CONNECTOR': 3719653, 'PHRASE USER': 3719653, CONVERSATIONALIST: 3719655,
};
const CLARITY_TAG = 20536350;
const qkey = (code: string) => code.split('_')[0]; // same convention the stage rules use

export const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function buildSpotCheck(subs: SubRow[], questions: QInfo[], allSubs: Pick<SubRow, 'id' | 'createdAt' | 'parentEmail'>[] = subs) {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const qCols = [...new Set(questions.map((q) => q.code).filter((c): c is string => !!c && /^Q\d+/.test(c)).map(qkey))]
    .sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)) || a.localeCompare(b)); // Q64 < Q64a < Q64b, not input order
  const header = ['Submission ID', 'Date/time (UTC)', 'Parent name', 'Parent email', 'Child date of birth', 'Age at completion (months)', 'Age band',
    ...qCols, 'Total score', 'Result', 'Communication stage', 'Speech clarity 1', 'Speech clarity 2', 'Speech clarity 3',
    'Speech clarity average', 'Speech clarity concern', 'Delay flag', 'Kit tags applied (derived)', 'Repeat quiz', 'Previous submission ID'];

  // oldest first per parent, so "previous" is the submission just before this one
  const byEmail = new Map<string, typeof allSubs>();
  for (const s of [...allSubs].sort((a, b) => +a.createdAt - +b.createdAt)) {
    const k = s.parentEmail.toLowerCase();
    byEmail.set(k, [...(byEmail.get(k) ?? []), s]);
  }

  const rows = subs.map((s) => {
    const { months, days } = ageAt(s.childDob, s.createdAt);
    const answers: Record<string, string> = {};
    const clarity: { text: string; weight: number | null }[] = [];
    for (const a of s.answers) {
      const q = byId.get(a.questionId);
      if (!q?.code) continue;
      if (q.code.startsWith('ICS')) clarity.push({ text: a.value, weight: q.options.find((o) => o.text === a.value)?.weight ?? null });
      else answers[qkey(q.code)] = a.value;
    }
    const weights = clarity.map((c) => c.weight).filter((w): w is number => w != null);
    const avg = weights.length ? (weights.reduce((x, y) => x + y, 0) / weights.length).toFixed(2) : '';
    const concern = s.speechClarity ? (s.speechClarity === 'SPEECH CLARITY CONCERN' ? 'yes' : 'no') : '';
    const tags = [SCORE_TAG[s.scoreStatus], STAGE_TAG[s.communicationStage], s.speechClarity === 'SPEECH CLARITY CONCERN' ? CLARITY_TAG : null, s.delayFlagTagId]
      .filter((t): t is number => t != null);
    const earlier = (byEmail.get(s.parentEmail.toLowerCase()) ?? []).filter((x) => +x.createdAt < +s.createdAt || (+x.createdAt === +s.createdAt && x.id < s.id));
    const prev = earlier.length ? earlier[earlier.length - 1].id : '';
    return [s.id, s.createdAt.toISOString().slice(0, 19).replace('T', ' '), s.parentName, s.parentEmail, s.childDob.toISOString().slice(0, 10),
      `${months}`, months >= 0 ? bandForAge(months, days) : '', ...qCols.map((c) => answers[c] ?? ''), s.totalScore, s.scoreStatus, s.communicationStage,
      clarity[0]?.text ?? '', clarity[1]?.text ?? '', clarity[2]?.text ?? '', avg, concern, s.delayFlag ?? 'none', tags.join(' '),
      prev ? 'yes' : 'no', prev];
  });
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}
