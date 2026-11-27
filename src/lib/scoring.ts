// Overall score outcome and speech clarity, V1.03 (handover tabs 3 and 4). Pure functions, see scoring.test.ts.

// [from months, from days, to months, to days, Delayed up to, At Risk up to]. Above At Risk = On Track.
const CUTOFFS: [number, number, number, number, number, number][] = [
  [9, 0, 10, 31, 24, 39],
  [11, 0, 12, 31, 19, 34],
  [13, 0, 14, 31, 19, 34],
  [15, 0, 16, 31, 20, 30],
  [17, 0, 18, 31, 15, 30],
  [19, 0, 20, 31, 20, 35],
  [21, 0, 22, 31, 15, 30],
  [23, 0, 25, 15, 25, 40],
  [25, 16, 28, 15, 25, 40],
  [28, 16, 31, 15, 30, 44],
  [31, 16, 34, 15, 25, 35],
  [34, 16, 38, 31, 30, 44],
  [39, 0, 44, 31, 25, 35],
];

export function scoreOutcome(ageMonths: number, ageDays: number, score: number): 'Delayed' | 'At Risk' | 'On Track' {
  const age = ageMonths * 32 + ageDays; // days < 32, so this orders (months, days) pairs correctly
  const row = CUTOFFS.find(([m1, d1, m2, d2]) => age >= m1 * 32 + d1 && age <= m2 * 32 + d2);
  if (!row) return 'On Track'; // outside 9-44 months: Task 8 decides
  return score <= row[4] ? 'Delayed' : score <= row[5] ? 'At Risk' : 'On Track';
}

// ICS answer weights (Always 5 ... Never 1). Concern when the average is 3.0 or below; the old strangers rule is gone.
export function speechClarityConcern(weights: number[]): boolean {
  return weights.length > 0 && weights.reduce((a, b) => a + b, 0) / weights.length <= 3.0;
}
