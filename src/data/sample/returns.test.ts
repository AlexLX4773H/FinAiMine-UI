import { describe, expect, it } from 'vitest';
import { diff, previousReturn, valueOnOrBefore, windowCagr, windowReturn } from './returns';

describe('valueOnOrBefore', () => {
  const dates = ['2026-01-02', '2026-01-05', '2026-01-06'];
  const vals = [10, 11, 12];

  it('takes the last value on or before the target', () => {
    expect(valueOnOrBefore(dates, vals, '2026-01-05')).toBe(11);
    expect(valueOnOrBefore(dates, vals, '2026-01-04')).toBe(10);
    expect(valueOnOrBefore(dates, vals, '2030-01-01')).toBe(12);
  });

  it('is null when the history starts after the target', () => {
    expect(valueOnOrBefore(dates, vals, '2026-01-01')).toBeNull();
  });

  it('skips missing values going back', () => {
    expect(valueOnOrBefore(dates, [10, null, null], '2026-01-06')).toBe(10);
    expect(valueOnOrBefore(dates, [null, null, 12], '2026-01-05')).toBeNull();
  });
});

describe('windowReturn', () => {
  const dates = ['2026-11-27', '2026-12-01', '2026-12-02', '2026-12-04', '2026-12-09'];
  const vals = [100, 102, 104, 105, 110];

  it('compares with the last value on or before the same date one window earlier', () => {
    // 1w back from 12-09 is 12-02, which is a session.
    expect(windowReturn(dates, vals, { days: 7 })).toBe(5.77);
    // 1m back is 11-09, before the history starts.
    expect(windowReturn(dates, vals, { months: 1 })).toBeNull();
  });

  it('falls back to the previous session when the window date is not one', () => {
    const d = ['2026-11-26', '2026-11-30', '2026-12-09'];
    // 9 days back is 11-30, a session.
    expect(windowReturn(d, [50, 60, 66], { days: 9 })).toBe(10);
    // 10 days back is 11-29 (a Sunday), so the start is the 11-26 session.
    expect(windowReturn(d, [50, 60, 66], { days: 10 })).toBe(32);
  });

  it('clamps the day when a month is shorter', () => {
    // 31 Mar minus 1 month is 28 Feb.
    expect(windowReturn(['2026-02-27', '2026-02-28', '2026-03-31'], [10, 20, 30], { months: 1 })).toBe(50);
    // 29 Feb 2024 minus 12 months is 28 Feb 2023.
    expect(windowReturn(['2023-02-27', '2023-02-28', '2024-02-29'], [10, 20, 30], { months: 12 })).toBe(50);
  });

  it('is null when the start value is not positive', () => {
    expect(windowReturn(['2026-12-02', '2026-12-09'], [0, 110], { days: 7 })).toBeNull();
    expect(windowReturn(['2026-12-02', '2026-12-09'], [-5, 110], { days: 7 })).toBeNull();
  });

  it('is null when the latest value is missing or the history is too short', () => {
    expect(windowReturn(dates, [100, 102, 104, 105, null], { days: 7 })).toBeNull();
    expect(windowReturn(['2026-12-09'], [110], { days: 7 })).toBeNull();
    expect(windowReturn([], [], { days: 7 })).toBeNull();
  });
});

describe('windowCagr', () => {
  it('annualises over the window', () => {
    expect(windowCagr(['2024-12-09', '2026-12-09'], [100, 200], 2)).toBe(41.42);
  });

  it('is null when the start value is not positive', () => {
    expect(windowCagr(['2024-12-09', '2026-12-09'], [0, 200], 2)).toBeNull();
  });

  it('is null when the history does not reach back N years', () => {
    expect(windowCagr(['2025-12-09', '2026-12-09'], [100, 200], 2)).toBeNull();
  });
});

describe('previousReturn and diff', () => {
  it('compares the last two values and nulls on missing data', () => {
    expect(previousReturn([100, 101])).toBe(1);
    expect(previousReturn([100, null])).toBeNull();
    expect(previousReturn([null, 101])).toBeNull();
    expect(previousReturn([101])).toBeNull();
  });

  it('subtracts and rounds, or is null', () => {
    expect(diff(1.24, 0.5)).toBe(0.74);
    expect(diff(null, 0.5)).toBeNull();
    expect(diff(1, null)).toBeNull();
  });
});
