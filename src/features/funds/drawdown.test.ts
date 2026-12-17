import { describe, expect, it } from 'vitest';
import { maxDrawdown } from './drawdown';

const at = (nav: number | null, i: number) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, nav });
const series = (...navs: Array<number | null>) => navs.map(at);

/** The fall in percent is arithmetic on floats: its dates are exact, its size is to a hair. */
function expectFall(actual: ReturnType<typeof maxDrawdown>, pct: number, peakDate: string, troughDate: string) {
  expect(actual).not.toBeNull();
  expect(actual?.pct).toBeCloseTo(pct, 9);
  expect(actual?.peakDate).toBe(peakDate);
  expect(actual?.troughDate).toBe(troughDate);
}

describe('maxDrawdown', () => {
  it('drawdown finds peak to trough', () => {
    // Rises to 120 on the 3rd, falls to 90 on the 6th (a 25% fall), then recovers to 110.
    expectFall(maxDrawdown(series(100, 110, 120, 105, 95, 90, 100, 110)), -25, '2026-12-03', '2026-12-06');
  });

  it('is negative, in percent, and measured from the running peak and not from the start', () => {
    expectFall(maxDrawdown(series(50, 100, 80)), -20, '2026-12-02', '2026-12-03');
  });

  it('takes the worst of several falls, not the first or the last', () => {
    expectFall(maxDrawdown(series(100, 90, 120, 60, 130, 117)), -50, '2026-12-03', '2026-12-04');
  });

  it('drawdown null for flat or short series', () => {
    expect(maxDrawdown([])).toBeNull();
    expect(maxDrawdown(series(100))).toBeNull();
    expect(maxDrawdown(series(null, 100, null))).toBeNull();
    expect(maxDrawdown(series(null, null))).toBeNull();
    expect(maxDrawdown(series(100, 100, 100))).toBeNull();
    // Never falls below an earlier high.
    expect(maxDrawdown(series(100, 101, 103, 103, 110))).toBeNull();
  });

  it('skips a missing NAV without breaking the running peak', () => {
    // The peak of 120 is before the gaps; the fall to 96 is measured from it, across the nulls.
    expectFall(maxDrawdown(series(100, 120, null, null, 96, null, 108)), -20, '2026-12-02', '2026-12-05');
  });

  it('does not count a missing NAV as a fall to zero', () => {
    expect(maxDrawdown(series(100, null, 105))).toBeNull();
  });

  it('keeps the dates of the points given, and ignores a NAV that is not a usable number', () => {
    // 0 and NaN are not NAVs: the fall is 120 to 90.
    expectFall(maxDrawdown(series(100, Number.NaN, 120, 0, 90)), -25, '2026-12-03', '2026-12-05');
  });
});
