import { describe, expect, it } from 'vitest';
import { addYearsIso, buildSchedule, dayDiff } from './schedule';

describe('buildSchedule', () => {
  it('handles leap years and month-end clamping for SIP day 31', () => {
    const out = buildSchedule({
      investment: 'sip',
      amount: 1000,
      start: '2024-01-01',
      end: '2024-04-30',
      sip_day: 31,
      annual_step_up_pct: 0,
    });
    expect(out.map((s) => s.date)).toEqual([
      '2024-01-31',
      '2024-02-29',
      '2024-03-31',
      '2024-04-30',
    ]);
  });

  it('uses Feb 28 on non-leap years and respects start boundary', () => {
    const out = buildSchedule({
      investment: 'sip',
      amount: 1000,
      start: '2025-01-15',
      end: '2025-03-10',
      sip_day: 10,
      annual_step_up_pct: 0,
    });
    expect(out.map((s) => s.date)).toEqual(['2025-02-10', '2025-03-10']);
  });

  it('applies annual step-up after every 12 instalments', () => {
    const out = buildSchedule({
      investment: 'sip',
      amount: 1000,
      start: '2024-01-01',
      end: '2025-01-10',
      sip_day: 1,
      annual_step_up_pct: 10,
    });
    expect(out).toHaveLength(13);
    expect(out[11].amount).toBe(1000);
    expect(out[12].amount).toBe(1100);
  });

  it('returns one entry for lump sum', () => {
    const out = buildSchedule({
      investment: 'lump_sum',
      amount: 50000,
      start: '2023-06-15',
      end: '2025-06-15',
      sip_day: 1,
      annual_step_up_pct: 10,
    });
    expect(out).toEqual([{ date: '2023-06-15', amount: 50000 }]);
  });

  it('computes UTC day diffs and leap-safe year shifts', () => {
    expect(dayDiff('2024-02-28', '2024-03-01')).toBe(2);
    expect(addYearsIso('2024-02-29', 1)).toBe('2025-02-28');
  });
});
