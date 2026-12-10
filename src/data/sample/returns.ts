// The contract's calendar-window return rules, applied to a generated series.

import { addDays, addMonths } from './dates';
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
  return 'days' in w ? addDays(date, -w.days) : addMonths(date, -w.months);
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
