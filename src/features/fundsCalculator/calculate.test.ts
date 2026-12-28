import { describe, expect, it } from 'vitest';
import { calculateEstimate, calculateHistorical, stampDutyFor } from './calculate';

describe('calculateEstimate (hand-worked numbers from decisions.md)', () => {
  it('matches standard Indian SIP calculator: ₹5,000/month, 12%, 10 years -> ~₹11,61,695', () => {
    const result = calculateEstimate({
      investment: 'sip',
      amount: 5000,
      years: 10,
      annual_return_pct: 12,
      start_date: '2026-01-01',
    });
    expect(result).not.toBeNull();
    expect(result!.invested).toBe(600000);
    expect(Math.round(result!.value)).toBe(1161695);
    expect(result!.gain).toBeCloseTo(result!.value - 600000, 4);
  });

  it('matches standard lump sum formula: ₹1,00,000, 12%, 10 years -> ₹3,10,585', () => {
    const result = calculateEstimate({
      investment: 'lump_sum',
      amount: 100000,
      years: 10,
      annual_return_pct: 12,
      start_date: '2026-01-01',
    });
    expect(result).not.toBeNull();
    expect(result!.invested).toBe(100000);
    expect(Math.round(result!.value)).toBe(310585);
    expect(result!.cagr_pct).toBe(12);
  });

  it('handles 0% return without divide by zero', () => {
    const result = calculateEstimate({
      investment: 'sip',
      amount: 1000,
      years: 2,
      annual_return_pct: 0,
      start_date: '2026-01-01',
    });
    expect(result!.invested).toBe(24000);
    expect(result!.value).toBe(24000);
    expect(result!.gain).toBe(0);
  });

  it('stays numerically stable for a tiny expected return (1e-14%)', () => {
    const result = calculateEstimate({
      investment: 'sip',
      amount: 5000,
      years: 10,
      annual_return_pct: 1e-14,
      start_date: '2026-01-01',
    });
    expect(result).not.toBeNull();
    expect(result!.invested).toBe(600000);
    expect(Number.isFinite(result!.value)).toBe(true);
    expect(result!.value).toBeGreaterThanOrEqual(600000);
    expect(result!.value).toBeCloseTo(600000, 2);
  });
});

describe('stampDutyFor', () => {
  it('applies 0.005% only from 2020-07-01', () => {
    expect(stampDutyFor(10000, '2020-06-30', true)).toBe(0);
    const duty = stampDutyFor(10000, '2020-07-01', true);
    expect(duty).toBeCloseTo((10000 * 0.005) / 100.005, 8);
  });
});

describe('calculateHistorical', () => {
  it('computes exact lump sum units, stamp duty, gain and CAGR', () => {
    const outcome = calculateHistorical(
      {
        mode: 'historical',
        investment: 'lump_sum',
        amount: 100000,
        start: '2025-01-01',
        end: '2026-01-01',
        sip_day: 1,
        annual_step_up_pct: 0,
        assumed_return_pct: null,
        include_stamp_duty: true,
      },
      [
        { date: '2025-01-02', nav: 100 }, // holiday on Jan 1 -> buy on Jan 2
        { date: '2026-01-01', nav: 120 },
      ],
      { firstNavDate: '2020-01-01' },
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const res = outcome.result;
    const duty = (100000 * 0.005) / 100.005;
    const expectedUnits = (100000 - duty) / 100;
    expect(res.first_purchase).toBe('2025-01-02');
    expect(res.valuation_date).toBe('2026-01-01');
    expect(res.stamp_duty).toBeCloseTo(duty, 6);
    expect(res.units).toBeCloseTo(expectedUnits, 6);
    expect(res.value).toBeCloseTo(expectedUnits * 120, 4);
    expect(res.cagr_pct!).toBeGreaterThan(20); // 364 days < 365 days
  });

  it('starts at first NAV with a warning when a fund is younger than requested start', () => {
    const outcome = calculateHistorical(
      {
        mode: 'historical',
        investment: 'sip',
        amount: 1000,
        start: '2020-01-01',
        end: '2025-03-01',
        sip_day: 1,
        annual_step_up_pct: 0,
        assumed_return_pct: null,
        include_stamp_duty: true,
      },
      [
        { date: '2025-01-01', nav: 10 },
        { date: '2025-02-01', nav: 11 },
        { date: '2025-03-01', nav: 12 },
      ],
      { firstNavDate: '2025-01-01' },
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.result.first_purchase).toBe('2025-01-01');
    expect(outcome.result.instalments).toBe(3);
    expect(outcome.result.warnings.some((w) => w.includes('started on'))).toBe(true);
  });

  it('returns a typed nav_gap problem instead of silently moving instalments', () => {
    const startGap = calculateHistorical(
      {
        mode: 'historical',
        investment: 'lump_sum',
        amount: 10000,
        start: '2025-01-01',
        end: '2025-02-01',
        sip_day: 1,
        annual_step_up_pct: 0,
        assumed_return_pct: null,
        include_stamp_duty: true,
      },
      [
        { date: '2025-01-15', nav: 50 },
        { date: '2025-02-01', nav: 55 },
      ],
      { firstNavDate: '2020-01-01' },
    );
    expect(startGap.ok).toBe(false);
    if (startGap.ok) return;
    expect(startGap.problem.kind).toBe('nav_gap');
    if (startGap.problem.kind !== 'nav_gap') return;
    expect(startGap.problem.scheduledDate).toBe('2025-01-01');
    expect(startGap.problem.previousNavDate).toBeNull();
    expect(startGap.problem.nextNavDate).toBe('2025-01-15');
    expect(startGap.problem.gapDays).toBe(14);
    expect(startGap.problem.message).toMatch(/1 Jan 2025/);
    expect(startGap.problem.message).toMatch(/15 Jan 2025/);

    const midGap = calculateHistorical(
      {
        mode: 'historical',
        investment: 'sip',
        amount: 1000,
        start: '2025-01-01',
        end: '2025-03-01',
        sip_day: 1,
        annual_step_up_pct: 0,
        assumed_return_pct: null,
        include_stamp_duty: true,
      },
      [
        { date: '2025-01-01', nav: 10 },
        { date: '2025-01-20', nav: 10.5 },
        { date: '2025-02-15', nav: 11 },
        { date: '2025-03-01', nav: 12 },
      ],
      { firstNavDate: '2020-01-01' },
    );
    expect(midGap.ok).toBe(false);
    if (midGap.ok) return;
    expect(midGap.problem.kind).toBe('nav_gap');
    if (midGap.problem.kind !== 'nav_gap') return;
    expect(midGap.problem.previousNavDate).toBe('2025-01-20');
    expect(midGap.problem.nextNavDate).toBe('2025-02-15');
    expect(midGap.problem.message).toMatch(/20 Jan 2025/);
    expect(midGap.problem.message).toMatch(/15 Feb 2025/);
  });

  it('values on the last available NAV and says so plainly when it is more than 7 days before end', () => {
    const outcome = calculateHistorical(
      {
        mode: 'historical',
        investment: 'lump_sum',
        amount: 10000,
        start: '2025-01-01',
        end: '2025-03-01',
        sip_day: 1,
        annual_step_up_pct: 0,
        assumed_return_pct: null,
        include_stamp_duty: true,
      },
      [
        { date: '2025-01-01', nav: 100 },
        { date: '2025-02-01', nav: 110 },
      ],
      { firstNavDate: '2020-01-01' },
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.result.valuation_date).toBe('2025-02-01');
    expect(outcome.result.warnings.some((w) => w.includes('last available NAV') && w.includes('1 Feb 2025'))).toBe(true);
  });

  it('returns null CAGR when annualised growth overflows to a non-finite number', () => {
    const outcome = calculateHistorical(
      {
        mode: 'historical',
        investment: 'lump_sum',
        amount: 1000,
        start: '2025-01-01',
        end: '2025-01-02',
        sip_day: 1,
        annual_step_up_pct: 0,
        assumed_return_pct: null,
        include_stamp_duty: false,
      },
      [
        { date: '2025-01-01', nav: 1 },
        { date: '2025-01-02', nav: 100 },
      ],
      { firstNavDate: '2020-01-01' },
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.result.cagr_pct).toBeNull();
  });

  it('returns no_instalments when no scheduled purchase fits in the period', () => {
    const outcome = calculateHistorical(
      {
        mode: 'historical',
        investment: 'sip',
        amount: 1000,
        start: '2025-01-10',
        end: '2025-01-20',
        sip_day: 25,
        annual_step_up_pct: 0,
        assumed_return_pct: null,
        include_stamp_duty: true,
      },
      [
        { date: '2025-01-10', nav: 10 },
        { date: '2025-01-20', nav: 11 },
      ],
      { firstNavDate: '2020-01-01' },
    );
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.problem.kind).toBe('no_instalments');
  });
});
