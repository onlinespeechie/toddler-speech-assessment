// Communication stage rules, V1.03 (handover spreadsheet tab 5 "Communication Stage Logic v4").
// Pure functions, no imports, so they can be tested on their own (see commStage.test.ts).

export type StageKey = 'engager' | 'word_explorer' | 'word_connector' | 'conversationalist';
export type Band =
  | '10' | '12' | '14' | '15-16' | '17-18' | '19-20' | '21-22'
  | '23-25' | '25-28' | '28-31' | '31-34' | '34-38' | '39-44';
export type Ans = 'always_mostly' | 'sometimes' | 'rarely_not_yet' | 'yes' | 'not_yet';
// Look up a parent's answer by question code ("Q56"). undefined = question not shown or not answered.
export type Get = (q: string) => Ans | undefined;

// Task 1 (rename) = change these values, nothing else. Until then the quiz keeps sending the old names to Kit, the DB and the admin.
export const STAGE_LABEL: Record<StageKey, string> = {
  engager: 'ENGAGER',
  word_explorer: 'SINGLE WORD USER',
  word_connector: 'PHRASE USER',
  conversationalist: 'CONVERSATIONALIST',
};

export function normaliseAnswer(text: string | undefined | null): Ans | undefined {
  const t = (text ?? '').toLowerCase().replace(/\s+/g, '');
  if (t === 'always/mostly' || t === 'always' || t === 'mostly') return 'always_mostly';
  if (t === 'sometimes') return 'sometimes';
  if (t === 'rarely/notyet' || t === 'rarely') return 'rarely_not_yet';
  if (t === 'yes') return 'yes';
  if (t === 'notyet') return 'not_yet';
  return undefined;
}

// Age band from completed months + extra days (tab 3 ranges). Ages outside 9-44 months use the nearest band;
// ponytail: Task 8 decides what to do with out-of-range children.
export function bandForAge(m: number, d: number): Band {
  if (m <= 10) return '10';
  if (m <= 12) return '12';
  if (m <= 14) return '14';
  if (m <= 16) return '15-16';
  if (m <= 18) return '17-18';
  if (m <= 20) return '19-20';
  if (m <= 22) return '21-22';
  if (m < 25 || (m === 25 && d <= 15)) return '23-25';
  if (m < 28 || (m === 28 && d <= 15)) return '25-28';
  if (m < 31 || (m === 31 && d <= 15)) return '28-31';
  if (m < 34 || (m === 34 && d <= 15)) return '31-34';
  if (m <= 38) return '34-38';
  return '39-44';
}

export function commStage(band: Band, get: Get): StageKey {
  const am = (q: string) => get(q) === 'always_mostly';
  const some = (q: string) => get(q) === 'sometimes';
  const sob = (q: string) => am(q) || some(q); // "Sometimes or better"
  const yes = (q: string) => get(q) === 'yes';

  switch (band) {
    case '10':
    case '12':
      return 'engager';

    case '14':
      return yes('Q41') && sob('Q40') ? 'word_explorer' : 'engager';

    case '15-16':
    case '17-18':
    case '19-20': {
      if (!yes('Q41')) return 'engager';
      const vocabOk = band === '19-20' ? yes('Q49') : true;
      return vocabOk && (am('Q44') || (some('Q44') && am('Q42'))) ? 'word_connector' : 'word_explorer';
    }

    case '21-22':
      if (!yes('Q49')) return yes('Q50') ? 'word_explorer' : 'engager';
      if (am('Q56') && sob('Q44')) return 'conversationalist';
      if (am('Q56')) return yes('Q48') ? 'conversationalist' : 'word_connector';
      if (am('Q44') || (some('Q44') && some('Q56'))) return 'word_connector';
      return 'word_explorer';

    case '23-25':
      if (!yes('Q50')) return 'engager';
      if (am('Q56') && sob('Q44')) return 'conversationalist';
      if (am('Q56')) return yes('Q53') ? 'conversationalist' : 'word_connector';
      if (
        am('Q44') ||
        (some('Q44') && (some('Q56') || am('Q52') || (yes('Q53') && sob('Q58')))) ||
        (am('Q52') && (sob('Q58') || yes('Q53')))
      ) return 'word_connector';
      return 'word_explorer';

    case '25-28':
    case '28-31': {
      if (!yes('Q54')) return 'engager';
      if (am('Q56') && sob('Q66')) return 'conversationalist';
      if (am('Q56')) {
        const tie = band === '25-28' ? yes('Q53') : am('Q58');
        return tie ? 'conversationalist' : 'word_connector';
      }
      if (some('Q56') || sob('Q66')) {
        const extra = sob('Q58') || (band === '25-28' && yes('Q53'));
        return extra ? 'word_connector' : 'word_explorer';
      }
      return 'word_explorer';
    }

    case '31-34':
    case '34-38':
    case '39-44': {
      const fourth = band === '31-34' ? 'Q67' : 'Q64';
      if (!(sob('Q58') || sob('Q56') || sob('Q66') || sob(fourth))) return 'engager';
      if (am('Q56')) return 'conversationalist';
      if (band !== '31-34' && some('Q56') && am('Q64')) return 'conversationalist';
      if (!(sob('Q66') || some('Q56'))) return 'word_explorer';
      return sob('Q58') ? 'word_connector' : 'word_explorer';
    }
  }
}
