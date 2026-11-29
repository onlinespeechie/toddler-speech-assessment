// Child's age in whole months plus leftover days, same month arithmetic the assessment route uses for its age gate.
export function ageAt(dob: Date, now: Date): { months: number; days: number } {
  let months = (now.getFullYear() - dob.getFullYear()) * 12 + (now.getMonth() - dob.getMonth());
  if (now.getDate() < dob.getDate()) months--;
  // Date of the last monthly anniversary, clamped to month end (31 Jan + 1 month = 28 Feb).
  const last = new Date(dob.getFullYear(), dob.getMonth() + months + 1, 0).getDate();
  const anniv = new Date(dob.getFullYear(), dob.getMonth() + months, Math.min(dob.getDate(), last));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return { months, days: Math.max(0, Math.round((+today - +anniv) / 86400000)) };
}

// V1.03 covered range: 9 months 0 days to 44 months 30 days, i.e. 9..44 whole months.
export const outOfRangeReason = (months: number): 'too young' | 'too old' | null =>
  months < 9 ? 'too young' : months > 44 ? 'too old' : null;
