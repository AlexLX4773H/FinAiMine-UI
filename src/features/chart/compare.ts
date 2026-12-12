// Compare overlays (design 9.4): the series ids a layout stores, the percentage maths and the colours. Pure: nothing here
// reads the chart, so the adapter, the workspace and the tests all rest on the same few functions.
import { nextSeriesColor } from './indicators/catalog';

/** At most this many series are compared with the stock. */
export const MAX_COMPARE = 4;
/** The Nifty 50 is one id in a layout: a one-click chip, always silver. */
export const NIFTY_ID = 'nifty50';
export const NIFTY_LABEL = 'Nifty 50';
const FUND_PREFIX = 'fund:';

/** Why the popover will not add another series: shown in a tooltip on every control that adds. */
export const FULL_REASON = `Compare up to ${MAX_COMPARE} series. Remove one to add another.`;

export type CompareTarget =
  | { kind: 'nifty' }
  | { kind: 'stock'; symbol: string }
  | { kind: 'fund'; code: string };

/** What a stored id names: `"nifty50"`, a stock symbol, or `fund:<code>`. */
export function compareTarget(id: string): CompareTarget {
  if (id === NIFTY_ID) return { kind: 'nifty' };
  if (id.startsWith(FUND_PREFIX)) return { kind: 'fund', code: id.slice(FUND_PREFIX.length) };
  return { kind: 'stock', symbol: id };
}

export const fundCompareId = (code: string): string => `${FUND_PREFIX}${code}`;

/** Symbols are upper case; the Nifty's id and a fund's code are kept as they are. */
function canonical(id: string): string {
  const text = id.trim();
  return text === NIFTY_ID || text.startsWith(FUND_PREFIX) ? text : text.toUpperCase();
}

/**
 * A list of ids as a layout may keep it: no blanks, no repeats, and no more than {@link MAX_COMPARE}: a fifth is refused.
 * `own` is the stock whose chart this is, which is never compared with itself.
 */
export function sanitizeCompare(ids: readonly string[], own?: string): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const raw of ids) {
    const id = canonical(raw);
    if (id === '' || seen.has(id) || (own !== undefined && id === canonical(own))) continue;
    seen.add(id);
    kept.push(id);
    if (kept.length === MAX_COMPARE) break;
  }
  return kept;
}

export interface ClosePoint {
  date: string;
  close: number | null;
}

export interface PctPoint {
  date: string;
  pct: number | null;
}

/** The percent change from `reference` to `close`. Missing stays missing: never a 0. */
export function pctChange(close: number | null, reference: number | null): number | null {
  if (close === null || reference === null || reference === 0) return null;
  return ((close - reference) / reference) * 100;
}

/** The first index from `first` to `last` (inclusive) that has a close: where a line starts at 0. `-1` when none has. */
export function referenceIndex(closeAt: (index: number) => number | null, first: number, last: number): number {
  for (let i = Math.max(first, 0); i <= last; i += 1) {
    if (closeAt(i) !== null) return i;
  }
  return -1;
}

/**
 * Percent change from the first non-null close on or after `startDate` (`yyyy-mm-dd`). Dates before it are on the same
 * scale, so they read above or below 0. A date with no close stays null, and so does every date when none has one.
 */
export function rebase(points: readonly ClosePoint[], startDate: string): PctPoint[] {
  const start = points.findIndex((p) => p.date >= startDate && p.close !== null);
  const reference = start < 0 ? null : points[start].close;
  return points.map((p) => ({ date: p.date, pct: pctChange(p.close, reference) }));
}

/**
 * The first bar that is on screen: the first from `from` (the library's first visible bar, which can be a bar or two off
 * the left edge) whose centre is at or right of the plot's left edge. `centerX` is `null` where it cannot be known.
 */
export function firstVisibleIndex(from: number, to: number, centerX: (index: number) => number | null): number {
  let i = Math.max(from, 0);
  while (i < to - 1) {
    const x = centerX(i);
    if (x === null || x >= 0) break;
    i += 1;
  }
  return i;
}

/**
 * A series' close for each bar, for bars that may be a week or a month. The close of a bar is the last point in the bar's
 * own span (after the bar before it, up to its date), and a bar whose span has no point has none: nothing is carried over.
 * `dates` and `points` are oldest first.
 */
export function alignToBars(dates: readonly string[], points: readonly ClosePoint[]): (number | null)[] {
  const out: (number | null)[] = [];
  let p = 0;
  dates.forEach((date, i) => {
    // Points up to the bar before are in an earlier span, and ones before the first bar are in none: not this bar's.
    while (p < points.length && (i === 0 ? points[p].date < date : points[p].date <= dates[i - 1])) p += 1;
    let close: number | null = null;
    let found = false;
    while (p < points.length && points[p].date <= date) {
      close = points[p].close;
      found = true;
      p += 1;
    }
    out.push(found ? close : null);
  });
  return out;
}

/**
 * Each id's colour. The Nifty is always silver. Another series keeps the colour it had (`previous`) while it stays on the
 * chart, so taking one off never repaints the rest; a new one takes the next free colour of the series palette, one that
 * is not in `taken` (the colours of the indicators on the price pane, which share the plot with the lines) while there is one.
 */
export function assignColors(
  ids: readonly string[],
  previous: ReadonlyMap<string, string>,
  palette: readonly string[],
  silver: string,
  taken: readonly string[] = [],
): Map<string, string> {
  const colors = new Map<string, string>();
  const used: string[] = [...taken];
  ids.forEach((id) => {
    const kept = previous.get(id);
    if (id === NIFTY_ID) colors.set(id, silver);
    else if (kept !== undefined && palette.includes(kept)) {
      colors.set(id, kept);
      used.push(kept);
    }
  });
  ids.forEach((id) => {
    if (colors.has(id)) return;
    const colour = nextSeriesColor(used, palette);
    colors.set(id, colour);
    used.push(colour);
  });
  return colors;
}
