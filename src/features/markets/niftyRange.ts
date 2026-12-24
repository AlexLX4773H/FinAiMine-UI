interface Dated {
  date: string;
}

export type RangeId = '1M' | '3M' | '6M' | '1Y';

export interface RangeOption {
  value: RangeId;
  label: string;
  months: number;
}

export const RANGES: readonly RangeOption[] = [
  { value: '1M', label: '1M', months: 1 },
  { value: '3M', label: '3M', months: 3 },
  { value: '6M', label: '6M', months: 6 },
  { value: '1Y', label: '1Y', months: 12 },
];

/** A range counts as covered when the history starts within this many days of where the range does. */
const SLACK_DAYS = 7;
const DAY_MS = 86_400_000;

function toMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function toIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Calendar months from a `YYYY-MM-DD` date, clamping the day to the target month's length. */
export function shiftMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return toIso(Date.UTC(year, month, Math.min(d, daysInMonth)));
}

/** The bars of the last `months` months, counted back from the last session. */
export function barsFor<Bar extends Dated>(bars: readonly Bar[], months: number): Bar[] {
  if (bars.length === 0) return [];
  const from = shiftMonths(bars[bars.length - 1].date, -months);
  return bars.filter((bar) => bar.date >= from);
}

/** Whether there is enough history to show that range. */
export function isAvailable(bars: readonly Dated[], months: number): boolean {
  if (bars.length === 0) return false;
  const from = toMs(shiftMonths(bars[bars.length - 1].date, -months));
  return toMs(bars[0].date) <= from + SLACK_DAYS * DAY_MS;
}

/** The range to draw: the one asked for if the history reaches back that far, else the longest that does, else all of it. */
export function effectiveRange(bars: readonly Dated[], wanted: RangeId): RangeId | null {
  const available = RANGES.filter((r) => isAvailable(bars, r.months));
  if (available.some((r) => r.value === wanted)) return wanted;
  return available.length > 0 ? available[available.length - 1].value : null;
}

/** The bars that range draws. */
export function barsInRange<Bar extends Dated>(bars: readonly Bar[], wanted: RangeId): readonly Bar[] {
  const months = RANGES.find((r) => r.value === effectiveRange(bars, wanted))?.months;
  return months === undefined ? bars : barsFor(bars, months);
}
