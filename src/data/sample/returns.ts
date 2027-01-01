// The contract's calendar-window return rules, applied to a generated series.

import type { MapRange } from '../contract';
import { shiftMonths } from '../../lib/isoDate';
import { addDays } from './dates';
import { r2 } from './rng';
import type { Series } from './types';

export type Window = { days: number } | { months: number };

/** Last non-null value on or before `target`, or null when the history doesn't reach back that far. */
export function valueOnOrBefore(dates: string[], vals: Series, target: string): number | null {
  let lo = 0;
  let hi = dates.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] <= target) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  while (idx >= 0 && vals[idx] === null) idx--;
  return idx < 0 ? null : vals[idx];
}

function windowStart(date: string, w: Window): string {
  return 'days' in w ? addDays(date, -w.days) : shiftMonths(date, -w.months);
}

export function windowReturn(dates: string[], vals: Series, w: Window): number | null {
  const end = vals[vals.length - 1];
  if (end === null || end === undefined) return null;
  const start = valueOnOrBefore(dates, vals, windowStart(dates[dates.length - 1], w));
  return start === null || start <= 0 ? null : r2((end / start - 1) * 100);
}

export function windowCagr(dates: string[], vals: Series, years: number): number | null {
  const end = vals[vals.length - 1];
  if (end === null || end === undefined) return null;
  const start = valueOnOrBefore(dates, vals, windowStart(dates[dates.length - 1], { months: years * 12 }));
  return start === null || start <= 0 ? null : r2(((end / start) ** (1 / years) - 1) * 100);
}

/** Return against the previous session. */
export function previousReturn(vals: Series): number | null {
  const end = vals[vals.length - 1];
  const prev = vals[vals.length - 2];
  if (end === null || end === undefined || prev === null || prev === undefined) return null;
  return r2((end / prev - 1) * 100);
}

export const diff = (a: number | null, b: number | null) => (a === null || b === null ? null : r2(a - b));

function returnFrom(end: number | null | undefined, start: number | null | undefined): number | null {
  if (end === null || end === undefined || start === null || start === undefined || start <= 0) return null;
  return r2((end / start - 1) * 100);
}

/** Return over all 15 map ranges from a daily close or NAV series. Missing history stays null. */
export function returnsMap(dates: string[], vals: Series): Record<MapRange, number | null> {
  const lastIdx = vals.length - 1;
  const end = lastIdx >= 0 ? vals[lastIdx] : null;
  const lastDate = lastIdx >= 0 ? dates[lastIdx] : null;
  const firstVal = vals.find((v) => v !== null && v > 0) ?? null;
  const prevYearEnd = lastDate ? `${Number(lastDate.slice(0, 4)) - 1}-12-31` : null;
  return {
    '1D': previousReturn(vals),
    '2D': returnFrom(end, lastIdx >= 2 ? vals[lastIdx - 2] : null),
    '1W': windowReturn(dates, vals, { days: 7 }),
    '2W': windowReturn(dates, vals, { days: 14 }),
    '1M': windowReturn(dates, vals, { months: 1 }),
    '2M': windowReturn(dates, vals, { months: 2 }),
    '3M': windowReturn(dates, vals, { months: 3 }),
    '6M': windowReturn(dates, vals, { months: 6 }),
    YTD: prevYearEnd ? returnFrom(end, valueOnOrBefore(dates, vals, prevYearEnd)) : null,
    '1Y': windowReturn(dates, vals, { months: 12 }),
    '2Y': windowReturn(dates, vals, { months: 24 }),
    '3Y': windowReturn(dates, vals, { months: 36 }),
    '5Y': windowReturn(dates, vals, { months: 60 }),
    '10Y': windowReturn(dates, vals, { months: 120 }),
    All: returnFrom(end, firstVal),
  };
}
