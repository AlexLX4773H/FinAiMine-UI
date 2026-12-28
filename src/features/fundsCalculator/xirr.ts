/** Bounded bisection XIRR solver using exact 365-day year fractions. */

import { parseIsoDay } from './schedule';

export interface CashFlow {
  /** Calendar date (YYYY-MM-DD). */
  date: string;
  /** Signed cash flow in rupees (negative = outflow/invested, positive = inflow/value). */
  amount: number;
}

const MIN_RATE = -0.9999;
const MAX_ITERATIONS = 120;
const TOLERANCE = 1e-10;
const BRACKET_LOWS = [-0.9999, -0.99, -0.9, -0.75, -0.5, -0.25, -0.1, 0, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 100, 1000] as const;

interface AggregatedFlow {
  years: number;
  amount: number;
}

function npv(flows: readonly AggregatedFlow[], rate: number): number {
  const base = 1 + rate;
  if (!(base > 0) || !Number.isFinite(base)) return Number.NaN;
  let total = 0;
  for (const flow of flows) {
    const term = flow.amount / Math.pow(base, flow.years);
    if (!Number.isFinite(term)) return Number.NaN;
    total += term;
    if (!Number.isFinite(total)) return Number.NaN;
  }
  return total;
}

/**
 * Solves `sum(cf_i / (1 + r)^((d_i - d_0)/365)) = 0` and returns annualised percentage `r * 100`.
 * Returns `null` when cash flows lack both signs, span zero days, overflow, or have no bracketed root.
 */
export function solveXirr(cashFlows: readonly CashFlow[]): number | null {
  if (cashFlows.length < 2) return null;

  const byDay = new Map<number, number>();
  for (const cf of cashFlows) {
    if (!Number.isFinite(cf.amount) || cf.amount === 0) continue;
    const day = parseIsoDay(cf.date);
    if (day === null) return null;
    byDay.set(day, (byDay.get(day) ?? 0) + cf.amount);
  }

  const nonZero = [...byDay.entries()]
    .filter(([, amount]) => Math.abs(amount) > 1e-12)
    .sort((a, b) => a[0] - b[0]);

  if (nonZero.length < 2) return null;
  const firstDay = nonZero[0][0];
  const lastDay = nonZero[nonZero.length - 1][0];
  if (lastDay <= firstDay) return null;

  let hasPositive = false;
  let hasNegative = false;
  const flows: AggregatedFlow[] = nonZero.map(([day, amount]) => {
    if (amount > 0) hasPositive = true;
    if (amount < 0) hasNegative = true;
    return { years: (day - firstDay) / 365, amount };
  });

  if (!hasPositive || !hasNegative) return null;

  // Check exact zero rate first.
  const f0 = npv(flows, 0);
  if (Number.isFinite(f0) && Math.abs(f0) < TOLERANCE) return 0;

  let lo: number | null = null;
  let hi: number | null = null;
  let fLo = Number.NaN;

  // Scan ordered grid points for a sign change (preferring realistic rates near 0).
  const ordered = [...BRACKET_LOWS].filter((r) => r >= MIN_RATE);
  let prevR: number | null = null;
  let prevF = Number.NaN;

  for (const r of ordered) {
    const f = npv(flows, r);
    if (!Number.isFinite(f)) continue;
    if (Math.abs(f) < TOLERANCE) return r * 100;
    if (prevR !== null && Number.isFinite(prevF) && Math.sign(prevF) !== Math.sign(f)) {
      lo = prevR;
      hi = r;
      fLo = prevF;
      break;
    }
    prevR = r;
    prevF = f;
  }

  if (lo === null || hi === null || !Number.isFinite(fLo)) {
    return null;
  }

  let low: number = lo;
  let high: number = hi;
  let fLow: number = fLo;

  for (let iter = 0; iter < MAX_ITERATIONS; iter += 1) {
    const mid = (low + high) / 2;
    const fMid = npv(flows, mid);
    if (!Number.isFinite(fMid)) return null;
    if (Math.abs(fMid) < TOLERANCE || Math.abs(high - low) < 1e-12) {
      return mid * 100;
    }
    if (Math.sign(fMid) === Math.sign(fLow)) {
      low = mid;
      fLow = fMid;
    } else {
      high = mid;
    }
  }

  const finalRate = (low + high) / 2;
  return Number.isFinite(finalRate) ? finalRate * 100 : null;
}
