import { describe, expect, it } from 'vitest';
import { solveXirr } from './xirr';

describe('solveXirr', () => {
  it('solves an exact 1-year 12% return', () => {
    const r = solveXirr([
      { date: '2025-01-01', amount: -100000 },
      { date: '2026-01-01', amount: 112000 },
    ]);
    expect(r).not.toBeNull();
    expect(r!).toBeCloseTo(12, 4);
  });

  it('solves a negative return', () => {
    const r = solveXirr([
      { date: '2025-01-01', amount: -100000 },
      { date: '2026-01-01', amount: 80000 },
    ]);
    expect(r).not.toBeNull();
    expect(r!).toBeCloseTo(-20, 4);
  });

  it('aggregates same-day cash flows', () => {
    const r = solveXirr([
      { date: '2025-01-01', amount: -50000 },
      { date: '2025-01-01', amount: -50000 },
      { date: '2026-01-01', amount: 110000 },
    ]);
    expect(r).not.toBeNull();
    expect(r!).toBeCloseTo(10, 4);
  });

  it('solves irregular cash flows', () => {
    const r = solveXirr([
      { date: '2024-01-01', amount: -10000 },
      { date: '2024-07-02', amount: -10000 },
      { date: '2025-01-01', amount: 22200 },
    ]);
    expect(r).not.toBeNull();
    expect(r!).toBeGreaterThan(10);
    expect(r!).toBeLessThan(20);
  });

  it('returns null when cash flows have one sign or zero duration', () => {
    expect(solveXirr([{ date: '2025-01-01', amount: -1000 }, { date: '2026-01-01', amount: -1000 }])).toBeNull();
    expect(solveXirr([{ date: '2025-01-01', amount: -1000 }, { date: '2025-01-01', amount: 1100 }])).toBeNull();
  });
});
