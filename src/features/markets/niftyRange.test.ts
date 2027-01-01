import { describe, expect, it } from 'vitest';
import type { IndexBar } from '../../data/contract';
import { shiftMonths } from '../../lib/isoDate';
import { RANGES, barsFor, isAvailable } from './niftyRange';

/** One bar per weekday from `from` to `to`, inclusive. */
function weekdays(from: string, to: string): IndexBar[] {
  const out: IndexBar[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push({ date: d.toISOString().slice(0, 10), close: 100 });
  }
  return out;
}

describe('shiftMonths', () => {
  it('moves by calendar months and clamps to the end of a short month', () => {
    expect(shiftMonths('2026-12-09', -3)).toBe('2026-09-09');
    expect(shiftMonths('2026-12-09', -12)).toBe('2025-12-09');
    expect(shiftMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(shiftMonths('2026-01-15', -1)).toBe('2025-12-15');
  });
});

describe('ranges', () => {
  const year = weekdays('2025-12-09', '2026-12-09');
  const months = Object.fromEntries(RANGES.map((r) => [r.value, r.months]));

  it('cuts the bars to the months asked for, counted back from the last session', () => {
    const bars = barsFor(year, months['1M']);
    expect(bars[0].date >= '2026-11-09').toBe(true);
    expect(bars[bars.length - 1].date).toBe('2026-12-09');
    expect(barsFor(year, months['1Y'])).toHaveLength(year.length);
  });

  it('is available when the history reaches back that far', () => {
    for (const r of RANGES) expect(isAvailable(year, r.months)).toBe(true);
  });

  it('is not available when it does not, so the control can say why', () => {
    const short = weekdays('2026-10-01', '2026-12-09');
    expect(isAvailable(short, months['1M'])).toBe(true);
    expect(isAvailable(short, months['3M'])).toBe(false);
    expect(isAvailable(short, months['1Y'])).toBe(false);
    expect(isAvailable([], months['1M'])).toBe(false);
  });

  it('allows a few days of slack, because the first session may fall on a weekend', () => {
    const bars = weekdays('2025-12-12', '2026-12-09');
    expect(isAvailable(bars, months['1Y'])).toBe(true);
  });
});
