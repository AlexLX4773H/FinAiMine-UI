/** Pure mutual fund historical and expected-return calculators. */

import { fullDate } from '../../lib/format';
import { addYearsIso, buildSchedule, dayDiff, roundPaise } from './schedule';
import type { CalculatorNavPoint } from './types';
import { solveXirr, type CashFlow } from './xirr';

export const STAMP_DUTY_START = '2020-07-01';
export const STAMP_DUTY_RATE_PCT = 0.005;
const MAX_GAP_DAYS = 7;

export interface GrowthPoint {
  date: string;
  invested: number;
  value: number;
}

export interface InvestmentInput {
  mode: 'historical' | 'estimate';
  investment: 'sip' | 'lump_sum';
  amount: number;
  start: string;
  end: string;
  sip_day: number;
  annual_step_up_pct: number;
  assumed_return_pct: number | null;
  include_stamp_duty: boolean;
}

export interface InvestmentResult {
  invested: number;
  stamp_duty: number;
  units: number | null;
  value: number;
  gain: number;
  absolute_return_pct: number | null;
  cagr_pct: number | null;
  xirr_pct: number | null;
  first_purchase: string;
  valuation_date: string;
  instalments: number;
  points: GrowthPoint[];
  warnings: string[];
}

export type HistoricalProblem =
  | {
      kind: 'nav_gap';
      scheduledDate: string;
      previousNavDate: string | null;
      nextNavDate: string;
      gapDays: number;
      message: string;
    }
  | {
      kind: 'no_nav';
      message: string;
    }
  | {
      kind: 'no_instalments';
      message: string;
    };

export type HistoricalOutcome =
  | { ok: true; result: InvestmentResult }
  | { ok: false; problem: HistoricalProblem };

export interface EstimateInput {
  investment: 'sip' | 'lump_sum';
  amount: number;
  years: number;
  annual_return_pct: number;
  annual_step_up_pct?: number;
  start_date?: string;
}

export function stampDutyFor(amount: number, purchaseDate: string, includeStampDuty: boolean): number {
  if (!includeStampDuty || purchaseDate < STAMP_DUTY_START || amount <= 0) return 0;
  return (amount * STAMP_DUTY_RATE_PCT) / (100 + STAMP_DUTY_RATE_PCT);
}

function normaliseNavs(nav: readonly CalculatorNavPoint[]): CalculatorNavPoint[] {
  const byDate = new Map<string, number>();
  for (const pt of nav) {
    if (!Number.isFinite(pt.nav) || pt.nav <= 0) continue;
    byDate.set(pt.date, pt.nav);
  }
  return [...byDate.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, value]) => ({ date, nav: value }));
}

function findFirstNavOnOrAfter(navs: readonly CalculatorNavPoint[], dateIso: string): number {
  let lo = 0;
  let hi = navs.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (navs[mid].date < dateIso) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function findLastNavOnOrBefore(navs: readonly CalculatorNavPoint[], dateIso: string): number {
  let lo = 0;
  let hi = navs.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (navs[mid].date <= dateIso) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export interface HistoricalOptions {
  /** Overall earliest NAV date known for the fund (distinguishes young funds from gaps). */
  firstNavDate?: string | null;
  /** Override effective start date (used when aligning Direct and Regular comparisons). */
  effectiveStart?: string | null;
  /** Override valuation end date (used when aligning Direct and Regular comparisons). */
  commonEnd?: string | null;
}

/**
 * Computes exact historical SIP or lump-sum performance using published NAVs.
 * Always buys on the first available NAV on or after the scheduled date, values on
 * the last available NAV on or before the end date, and deducts 0.005% stamp duty
 * from 1 Jul 2020 when `include_stamp_duty` is true.
 *
 * Returns a typed problem instead of silently moving instalments when a purchase
 * would have to wait more than 7 calendar days for a NAV.
 */
export function calculateHistorical(
  input: InvestmentInput,
  rawNav: readonly CalculatorNavPoint[],
  options: HistoricalOptions = {},
): HistoricalOutcome {
  const navs = normaliseNavs(rawNav);
  if (navs.length === 0) {
    return {
      ok: false,
      problem: { kind: 'no_nav', message: 'No NAV data is available for this period.' },
    };
  }

  const warnings: string[] = [];
  const targetEnd = options.commonEnd && options.commonEnd < input.end ? options.commonEnd : input.end;
  const valIdx = findLastNavOnOrBefore(navs, targetEnd);
  if (valIdx < 0) {
    return {
      ok: false,
      problem: { kind: 'no_nav', message: `No NAV is available on or before ${fullDate(targetEnd)}.` },
    };
  }
  const valNav = navs[valIdx];

  const earliestKnown = options.firstNavDate ?? navs[0].date;
  let effectiveStart = options.effectiveStart ?? input.start;
  if (earliestKnown > effectiveStart) {
    warnings.push(
      `This fund started on ${fullDate(earliestKnown)}, after your start date (${fullDate(effectiveStart)}). Calculated from its first NAV.`,
    );
    effectiveStart = earliestKnown;
  }
  if (effectiveStart > valNav.date) {
    return {
      ok: false,
      problem: {
        kind: 'no_instalments',
        message: 'No instalments fall within the available NAV dates for this period.',
      },
    };
  }

  const schedule = buildSchedule({
    investment: input.investment,
    amount: input.amount,
    start: effectiveStart,
    end: valNav.date,
    sip_day: input.sip_day,
    annual_step_up_pct: input.annual_step_up_pct,
  });
  if (schedule.length === 0) {
    return {
      ok: false,
      problem: {
        kind: 'no_instalments',
        message: 'No instalments fall within this period. Choose a wider date range or a different SIP day.',
      },
    };
  }

  const purchasesByIndex = new Map<number, { gross: number; duty: number; units: number }>();
  const cashFlows: CashFlow[] = [];
  let invested = 0;
  let stampDuty = 0;
  let units = 0;
  let instalments = 0;
  let firstPurchaseIdx = Number.MAX_SAFE_INTEGER;

  for (const item of schedule) {
    const idx = findFirstNavOnOrAfter(navs, item.date);
    if (idx >= navs.length || idx > valIdx) continue;
    const buyNav = navs[idx];
    const gap = dayDiff(item.date, buyNav.date);
    if (gap !== null && gap > MAX_GAP_DAYS) {
      const previousNavDate = idx > 0 ? navs[idx - 1].date : null;
      const gapSpan = previousNavDate
        ? `between ${fullDate(previousNavDate)} and ${fullDate(buyNav.date)}`
        : `from ${fullDate(item.date)} to ${fullDate(buyNav.date)}`;
      return {
        ok: false,
        problem: {
          kind: 'nav_gap',
          scheduledDate: item.date,
          previousNavDate,
          nextNavDate: buyNav.date,
          gapDays: gap,
          message: `There is a NAV gap ${gapSpan}, so the purchase scheduled for ${fullDate(item.date)} would wait ${gap} days for a NAV.`,
        },
      };
    }

    const duty = stampDutyFor(item.amount, buyNav.date, input.include_stamp_duty);
    const netAmount = item.amount - duty;
    const boughtUnits = netAmount / buyNav.nav;

    invested += item.amount;
    stampDuty += duty;
    units += boughtUnits;
    instalments += 1;
    if (idx < firstPurchaseIdx) firstPurchaseIdx = idx;

    const prev = purchasesByIndex.get(idx);
    if (prev) {
      prev.gross += item.amount;
      prev.duty += duty;
      prev.units += boughtUnits;
    } else {
      purchasesByIndex.set(idx, { gross: item.amount, duty, units: boughtUnits });
    }
    cashFlows.push({ date: buyNav.date, amount: -item.amount });
  }

  if (instalments === 0 || invested <= 0) {
    return {
      ok: false,
      problem: {
        kind: 'no_instalments',
        message: 'No eligible instalments fall within the available NAV dates for this period.',
      },
    };
  }

  const valGap = dayDiff(valNav.date, targetEnd);
  if (valGap !== null && valGap > MAX_GAP_DAYS) {
    warnings.push(
      `The last available NAV is dated ${fullDate(valNav.date)}, before your end date (${fullDate(targetEnd)}). Valued on ${fullDate(valNav.date)}.`,
    );
  }

  const value = units * valNav.nav;
  const gain = value - invested;
  const absoluteReturnPct = (gain / invested) * 100;
  const firstPurchase = navs[firstPurchaseIdx].date;
  const elapsedDays = dayDiff(firstPurchase, valNav.date) ?? 0;

  let cagrPct: number | null = null;
  if (input.investment === 'lump_sum' && elapsedDays > 0 && value > 0) {
    const rawCagr = (Math.pow(value / invested, 365 / elapsedDays) - 1) * 100;
    cagrPct = Number.isFinite(rawCagr) ? rawCagr : null;
  }

  let xirrPct: number | null = null;
  if (elapsedDays > 0 && value >= 0) {
    cashFlows.push({ date: valNav.date, amount: value });
    xirrPct = solveXirr(cashFlows);
    if (xirrPct === null && elapsedDays > 0) {
      warnings.push('Could not compute an annualised XIRR for these cash flows.');
    }
  }

  const points: GrowthPoint[] = [];
  let runningInvested = 0;
  let runningUnits = 0;
  for (let i = firstPurchaseIdx; i <= valIdx; i += 1) {
    const buy = purchasesByIndex.get(i);
    if (buy) {
      runningInvested += buy.gross;
      runningUnits += buy.units;
    }
    points.push({
      date: navs[i].date,
      invested: runningInvested,
      value: runningUnits * navs[i].nav,
    });
  }

  return {
    ok: true,
    result: {
      invested,
      stamp_duty: stampDuty,
      units,
      value,
      gain,
      absolute_return_pct: absoluteReturnPct,
      cagr_pct: cagrPct,
      xirr_pct: xirrPct,
      first_purchase: firstPurchase,
      valuation_date: valNav.date,
      instalments,
      points,
      warnings,
    },
  };
}

/**
 * Expected-return calculator matching standard Indian online calculators:
 * - SIP: monthly rate `i = (annual_return_pct / 100) / 12`, instalment at the start of
 *   each month (`FV = P * ((1 + i)^n - 1) / i * (1 + i)` when step-up is 0).
 * - Lump sum: `FV = P * (1 + r)^years`.
 */
export function calculateEstimate(input: EstimateInput): InvestmentResult | null {
  const { investment, amount, years, annual_return_pct: annualPct } = input;
  const stepUpPct = Math.max(0, input.annual_step_up_pct ?? 0);
  const startDate = input.start_date ?? new Date().toISOString().slice(0, 10);

  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (!Number.isFinite(years) || years <= 0 || years > 50) return null;
  if (!Number.isFinite(annualPct) || annualPct <= -100 || annualPct > 100) return null;

  const r = annualPct / 100;
  const step = stepUpPct / 100;
  const totalMonths = Math.round(years * 12);
  const points: GrowthPoint[] = [];

  if (investment === 'lump_sum') {
    const invested = amount;
    const value = invested * Math.pow(1 + r, years);
    const gain = value - invested;
    const wholeYears = Math.ceil(years);
    points.push({ date: startDate, invested, value: invested });
    for (let y = 1; y <= wholeYears; y += 1) {
      const t = Math.min(y, years);
      points.push({
        date: addYearsIso(startDate, y),
        invested,
        value: invested * Math.pow(1 + r, t),
      });
    }
    return {
      invested,
      stamp_duty: 0,
      units: null,
      value,
      gain,
      absolute_return_pct: invested > 0 ? (gain / invested) * 100 : null,
      cagr_pct: annualPct,
      xirr_pct: null,
      first_purchase: startDate,
      valuation_date: addYearsIso(startDate, Math.round(years)),
      instalments: 1,
      points,
      warnings: [],
    };
  }

  // SIP with start-of-month instalments and monthly rate = annual / 12.
  const monthlyRate = r / 12;
  let invested = 0;
  let value = 0;

  points.push({ date: startDate, invested: 0, value: 0 });
  for (let m = 0; m < totalMonths; m += 1) {
    const yearIdx = Math.floor(m / 12);
    const contribution = step > 0 ? roundPaise(amount * Math.pow(1 + step, yearIdx)) : amount;
    invested += contribution;
    value = (value + contribution) * (1 + monthlyRate);
    if ((m + 1) % 12 === 0 || m === totalMonths - 1) {
      const yLabel = Math.ceil((m + 1) / 12);
      points.push({
        date: addYearsIso(startDate, yLabel),
        invested,
        value,
      });
    }
  }

  // Match the exact closed-form SIP identity when there is no step-up.
  if (step === 0) {
    invested = amount * totalMonths;
    if (monthlyRate === 0) {
      value = invested;
    } else {
      const growthFactor = Math.expm1(totalMonths * Math.log1p(monthlyRate)) / monthlyRate;
      value = amount * growthFactor * (1 + monthlyRate);
    }
    if (points.length > 0) {
      points[points.length - 1] = {
        ...points[points.length - 1],
        invested,
        value,
      };
    }
  }

  const gain = value - invested;
  return {
    invested,
    stamp_duty: 0,
    units: null,
    value,
    gain,
    absolute_return_pct: invested > 0 ? (gain / invested) * 100 : null,
    cagr_pct: null,
    xirr_pct: null,
    first_purchase: startDate,
    valuation_date: addYearsIso(startDate, Math.round(years)),
    instalments: totalMonths,
    points,
    warnings: [],
  };
}
