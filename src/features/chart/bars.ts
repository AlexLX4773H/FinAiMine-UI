// Daily bars to weekly and monthly ones, and a range of them. Pure and free of the time zone: a bar's `date` is
// an IST calendar date written `yyyy-mm-dd`, so every step here is integer arithmetic on that text, never a local `Date`.
import type { IndexBar } from '../../data/contract';
import type { Interval, RangeKey } from '../../lib/prefs/schema';
import { shiftMonths } from '../markets/niftyRange';

export interface Bar {
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
  delivery_pct: number | null;
  delivery_spike: boolean;
  avg_sentiment: number | null;
  news_count: number | null;
  /** The Nifty 50 close for this date, once aligned (`alignNifty`). Absent or `null` when the index has none for it. */
  nifty?: number | null;
}

const DAY_MS = 86_400_000;
/** A range counts as covered when the history starts within this many days of where the range does (the same slack as the Nifty panel). */
const SLACK_DAYS = 7;

const RANGE_MONTHS: Record<Exclude<RangeKey, 'YTD' | 'All'>, number> = {
  '1M': 1,
  '3M': 3,
  '6M': 6,
  '1Y': 12,
  '3Y': 36,
  '5Y': 60,
};

function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

/** The day number of the Monday that starts this date's Monday-to-Sunday week (1 Jan 1970 was a Thursday). */
function weekStart(date: string): number {
  const n = dayNumber(date);
  return n - ((n + 3) % 7);
}

function periodKey(date: string, interval: 'W' | 'M'): string {
  switch (interval) {
    case 'W':
      return String(weekStart(date));
    case 'M':
      return date.slice(0, 7);
    default: {
      const unreachable: never = interval;
      return unreachable;
    }
  }
}

function present(values: Array<number | null>): number[] {
  return values.filter((v): v is number => v !== null);
}

function sumOrNull(values: Array<number | null>): number | null {
  const found = present(values);
  return found.length === 0 ? null : found.reduce((a, b) => a + b, 0);
}

function meanOrNull(values: Array<number | null>): number | null {
  const found = present(values);
  return found.length === 0 ? null : found.reduce((a, b) => a + b, 0) / found.length;
}

function maxOrNull(values: Array<number | null>): number | null {
  const found = present(values);
  return found.length === 0 ? null : Math.max(...found);
}

function minOrNull(values: Array<number | null>): number | null {
  const found = present(values);
  return found.length === 0 ? null : Math.min(...found);
}

function merge(group: readonly Bar[]): Bar {
  const opens = present(group.map((b) => b.open));
  const closes = present(group.map((b) => b.close));
  return {
    date: group[group.length - 1].date,
    open: opens.length === 0 ? null : opens[0],
    high: maxOrNull(group.map((b) => b.high)),
    low: minOrNull(group.map((b) => b.low)),
    close: closes.length === 0 ? null : closes[closes.length - 1],
    volume: sumOrNull(group.map((b) => b.volume)),
    delivery_pct: meanOrNull(group.map((b) => b.delivery_pct)),
    delivery_spike: group.some((b) => b.delivery_spike),
    avg_sentiment: meanOrNull(group.map((b) => b.avg_sentiment)),
    news_count: sumOrNull(group.map((b) => b.news_count)),
    // The period's close is its last session's, so the index is read on the same session.
    ...(group.some((b) => b.nifty !== undefined) ? { nifty: group[group.length - 1].nifty ?? null } : {}),
  };
}

/** Weekly (Monday to Sunday) or monthly (calendar) bars from daily ones. A period with no value for a field keeps `null` there. */
export function aggregate(bars: Bar[], interval: Interval): Bar[] {
  if (interval === 'D') return bars.slice();
  const out: Bar[] = [];
  let group: Bar[] = [];
  let key = '';
  for (const bar of bars) {
    const k = periodKey(bar.date, interval);
    if (group.length > 0 && k !== key) {
      out.push(merge(group));
      group = [];
    }
    key = k;
    group.push(bar);
  }
  if (group.length > 0) out.push(merge(group));
  return out;
}

/** The first date a range covers, counted from the last bar. `null` for All. */
function rangeFrom(lastDate: string, range: RangeKey): string | null {
  switch (range) {
    case 'All':
      return null;
    case 'YTD':
      return `${lastDate.slice(0, 4)}-01-01`;
    case '1M':
    case '3M':
    case '6M':
    case '1Y':
    case '3Y':
    case '5Y':
      return shiftMonths(lastDate, -RANGE_MONTHS[range]);
    default: {
      const unreachable: never = range;
      return unreachable;
    }
  }
}

/** The bars inside a range, counted back in calendar months from the last bar (the API contract's rule). YTD starts at the first session of the year. */
export function sliceRange(bars: Bar[], range: RangeKey): Bar[] {
  if (bars.length === 0) return [];
  const from = rangeFrom(bars[bars.length - 1].date, range);
  return from === null ? bars.slice() : bars.filter((b) => b.date >= from);
}

/** Whether the history reaches back far enough to show a range. YTD and All need only some history. */
export function rangeAvailable(bars: Bar[], range: RangeKey): boolean {
  if (bars.length === 0) return false;
  if (range === 'YTD' || range === 'All') return true;
  const from = rangeFrom(bars[bars.length - 1].date, range);
  if (from === null) return true;
  return dayNumber(bars[0].date) <= dayNumber(from) + SLACK_DAYS;
}

/** Whole calendar months between the first and last bar. */
export function historyMonths(bars: Bar[]): number {
  if (bars.length === 0) return 0;
  const [y1, m1, d1] = bars[0].date.split('-').map(Number);
  const [y2, m2, d2] = bars[bars.length - 1].date.split('-').map(Number);
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
}

/** Why a range is off: the history is only this long. */
export function unavailableReason(bars: Bar[]): string {
  const months = historyMonths(bars);
  if (months < 1) return 'Less than 1 month of history';
  return `Only ${months} ${months === 1 ? 'month' : 'months'} of history`;
}

/** The Nifty 50 close on each bar's own date. A date the index has no close for gets `null`: nothing is carried over. */
export function alignNifty(bars: Bar[], nifty: readonly IndexBar[] | undefined): Bar[] {
  if (nifty === undefined) return bars;
  const byDate = new Map(nifty.map((b) => [b.date, b.close]));
  return bars.map((b) => ({ ...b, nifty: byDate.get(b.date) ?? null }));
}

const FIELDS: ReadonlyArray<keyof Bar> = [
  'date',
  'open',
  'high',
  'low',
  'close',
  'volume',
  'delivery_pct',
  'delivery_spike',
  'avg_sentiment',
  'news_count',
  'nifty',
];

/** Whether two lists hold the same figures, so a refetch that changed nothing is not mistaken for new data. */
export function sameBars(a: readonly Bar[], b: readonly Bar[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((bar, i) => FIELDS.every((field) => (bar[field] ?? null) === (b[i][field] ?? null)));
}
