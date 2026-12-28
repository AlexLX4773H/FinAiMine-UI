/** Date-only Gregorian UTC helpers and SIP / lump-sum purchase schedule builder. */

export interface ScheduledContribution {
  /** Scheduled calendar date (YYYY-MM-DD). */
  date: string;
  /** Gross contribution in rupees, rounded to paise. */
  amount: number;
}

export interface ScheduleInput {
  investment: 'sip' | 'lump_sum';
  amount: number;
  start: string;
  end: string;
  sip_day: number;
  annual_step_up_pct: number;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function parseIsoDay(iso: string): number | null {
  const m = ISO_DATE_RE.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return Math.floor(dt.getTime() / MS_PER_DAY);
}

export function formatIsoDay(dayNum: number): string {
  const dt = new Date(dayNum * MS_PER_DAY);
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function dayDiff(startIso: string, endIso: string): number | null {
  const a = parseIsoDay(startIso);
  const b = parseIsoDay(endIso);
  if (a === null || b === null) return null;
  return b - a;
}

export function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function addYearsIso(iso: string, years: number): string {
  const m = ISO_DATE_RE.exec(iso.trim());
  if (!m) return iso;
  const year = Number(m[1]) + years;
  const month = Number(m[2]);
  const day = Math.min(Number(m[3]), daysInMonth(year, month));
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function roundPaise(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Generates gross rupee contribution dates between `start` and `end` inclusive.
 * SIP instalments clamp days 29-31 to month-end and apply `annual_step_up_pct` after
 * every 12 scheduled instalments.
 */
export function buildSchedule(input: ScheduleInput): ScheduledContribution[] {
  const startDay = parseIsoDay(input.start);
  const endDay = parseIsoDay(input.end);
  if (startDay === null || endDay === null || startDay > endDay) return [];
  if (!Number.isFinite(input.amount) || input.amount <= 0) return [];

  if (input.investment === 'lump_sum') {
    return [{ date: formatIsoDay(startDay), amount: roundPaise(input.amount) }];
  }

  const sipDay = Math.min(31, Math.max(1, Math.trunc(input.sip_day || 1)));
  const stepUp = Number.isFinite(input.annual_step_up_pct) && input.annual_step_up_pct > 0
    ? input.annual_step_up_pct / 100
    : 0;

  const startDt = new Date(startDay * MS_PER_DAY);
  const endDt = new Date(endDay * MS_PER_DAY);
  let year = startDt.getUTCFullYear();
  let month = startDt.getUTCMonth() + 1; // 1..12
  const endYear = endDt.getUTCFullYear();
  const endMonth = endDt.getUTCMonth() + 1;

  const out: ScheduledContribution[] = [];
  let instalmentIdx = 0;

  while (year < endYear || (year === endYear && month <= endMonth)) {
    const clampedDay = Math.min(sipDay, daysInMonth(year, month));
    const dateIso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
    const dNum = parseIsoDay(dateIso)!;

    if (dNum >= startDay && dNum <= endDay) {
      const yearsElapsed = Math.floor(instalmentIdx / 12);
      const amount = roundPaise(input.amount * Math.pow(1 + stepUp, yearsElapsed));
      out.push({ date: dateIso, amount });
      instalmentIdx += 1;
    }

    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  return out;
}
