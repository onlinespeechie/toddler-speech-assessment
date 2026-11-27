// Delay flags, V1.03 (handover tab 9). Pure function, see delayFlag.test.ts.
import type { Band, Get, StageKey } from './commStage.ts';

export type DelayFlag = { level: 'Severe delay' | 'Early concern'; tagId: number };

const SEVERE_ENGAGER = 26319137, SEVERE_EXPLORER = 26319138;
const EARLY_UNDER_18 = 26359391, EARLY_ENGAGER = 26319139, EARLY_EXPLORER = 26319140;

// First match wins; Word Connector and Conversationalist are never flagged.
// ageMonths is the child's exact age in whole months (not the band).
export function delayFlag(band: Band, ageMonths: number, stage: StageKey, get: Get): DelayFlag | null {
  const none = (q: string) => get(q) === 'rarely_not_yet';
  const notYet = (q: string) => get(q) === 'not_yet';
  const early = (tagId: number): DelayFlag => ({ level: 'Early concern', tagId });

  if (stage === 'engager' && ageMonths >= 30) return { level: 'Severe delay', tagId: SEVERE_ENGAGER };
  if (stage === 'word_explorer' && ageMonths >= 36) return { level: 'Severe delay', tagId: SEVERE_EXPLORER };

  if (band === '10' && none('Q29') && none('Q30') && none('Q31')) return early(EARLY_UNDER_18);
  if (band === '12' && none('Q31') && none('Q40')) return early(EARLY_UNDER_18);
  if (band === '14' && none('Q40') && notYet('Q36')) return early(EARLY_UNDER_18);
  if (band === '15-16' && none('Q40') && notYet('Q37')) return early(EARLY_UNDER_18);
  if (band === '17-18' && none('Q40') && notYet('Q41')) return early(EARLY_UNDER_18);
  if (band === '19-20' && notYet('Q41') && notYet('Q46')) return early(EARLY_ENGAGER);
  if (band === '21-22' && notYet('Q49') && notYet('Q50')) return early(EARLY_ENGAGER);
  if (stage === 'engager' && ageMonths >= 23 && ageMonths <= 29) return early(EARLY_ENGAGER);
  if (stage === 'word_explorer' && ageMonths >= 30 && ageMonths <= 35) return early(EARLY_EXPLORER);
  return null;
}
