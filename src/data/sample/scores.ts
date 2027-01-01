// Synthetic Piotroski F-score and Magic Formula rankings for sample mode.
// Every figure here is made up for tests and demonstration, never real company data.

import type {
  MagicPoint,
  PiotroskiCheckId,
  PiotroskiChecks,
  PiotroskiYear,
  StockScoresResponse,
} from '../contract';
import { shiftMonths } from '../../lib/isoDate';
import { addDays, SAMPLE_AS_OF } from './dates';
import { byText, r2, rngFor } from './rng';
import { SAMPLE_SOURCE } from './types';
import { SAMPLE_EDGE } from './universe';

const CHECK_IDS: readonly PiotroskiCheckId[] = [
  'profit',
  'cash_flow',
  'roa_up',
  'cash_over_profit',
  'debt_down',
  'liquidity_up',
  'no_new_shares',
  'margin_up',
  'turnover_up',
];

const INDIA_EXCLUDED_MAGIC = new Set([
  'AXISBANK',
  'HDFCBANK',
  'ICICIBANK',
  'INDUSINDBK',
  'KOTAKBANK',
  'SBIN',
  'BAJAJFINSV',
  'BAJFINANCE',
  'HDFCLIFE',
  'SBILIFE',
  'SHRIRAMFIN',
  'NTPC',
  'POWERGRID',
]);

const INDIA_UNSCORED_PIOTROSKI = new Set([
  'AXISBANK',
  'HDFCBANK',
  'ICICIBANK',
  'INDUSINDBK',
  'KOTAKBANK',
  'SBIN',
  'HDFCLIFE',
  'SBILIFE',
]);

const INDIA_PERIOD_ENDS = ['2023-03-31', '2024-03-31', '2025-03-31', '2026-03-31'] as const;
const US_PERIOD_ENDS = ['2022-12-31', '2023-12-31', '2024-12-31', '2025-12-31'] as const;

const RANKING_DATES: readonly string[] = [
  '2024-06-28',
  '2024-07-31',
  '2024-08-30',
  '2024-09-30',
  '2024-10-31',
  '2024-11-29',
  '2024-12-31',
  '2025-01-31',
  '2025-02-28',
  '2025-03-31',
  '2025-04-30',
  '2025-05-30',
  '2025-06-30',
  '2025-07-31',
  '2025-08-29',
  '2025-09-30',
  '2025-10-31',
  '2025-11-28',
  '2025-12-31',
  '2026-01-30',
  '2026-02-27',
  '2026-03-31',
  '2026-04-30',
  '2026-05-29',
  '2026-06-30',
  '2026-07-31',
  '2026-08-31',
  '2026-09-30',
  '2026-10-30',
  '2026-11-30',
  SAMPLE_AS_OF,
];

export interface SampleScoreTarget {
  symbol: string;
  unscoredPiotroski: boolean;
  magicExcludedSector: boolean;
  noData: boolean;
}

export interface SampleScoreSummary {
  f_score: number | null;
  magic_rank: number | null;
  magic_ranked: number | null;
}

function buildChecks(rand: () => number, unscored: boolean): { checks: PiotroskiChecks; score: number | null } {
  const checks = {} as PiotroskiChecks;
  if (unscored) {
    checks.profit = rand() < 0.9;
    checks.cash_flow = rand() < 0.7;
    checks.roa_up = rand() < 0.55;
    checks.cash_over_profit = rand() < 0.5;
    checks.debt_down = null;
    checks.liquidity_up = null;
    checks.no_new_shares = rand() < 0.65;
    checks.margin_up = null;
    checks.turnover_up = null;
    return { checks, score: null };
  }
  let passed = 0;
  for (const id of CHECK_IDS) {
    const pass = rand() < (id === 'profit' || id === 'cash_flow' ? 0.85 : 0.58);
    checks[id] = pass;
    if (pass) passed += 1;
  }
  return { checks, score: passed };
}

function buildPiotroskiYears(
  seed: number,
  country: 'in' | 'us',
  symbol: string,
  unscored: boolean,
  noData: boolean,
): PiotroskiYear[] {
  if (noData) return [];
  const periodEnds = country === 'in' ? INDIA_PERIOD_ENDS : US_PERIOD_ENDS;
  const rand = rngFor(seed, `${country}:piotroski:${symbol}`);
  return periodEnds.map((periodEnd, idx) => {
    const estimated = idx === 0 && rand() < 0.35;
    const lagDays = estimated ? (country === 'in' ? 60 : 90) : 38 + Math.floor(rand() * 20);
    const { checks, score } = buildChecks(rand, unscored);
    return {
      period_end: periodEnd,
      known_from: addDays(periodEnd, lagDays),
      known_from_estimated: estimated,
      score,
      checks,
    };
  });
}

function latestFScore(years: PiotroskiYear[], asOf: string): number | null {
  for (let i = years.length - 1; i >= 0; i -= 1) {
    const y = years[i];
    if (y.known_from <= asOf && shiftMonths(y.period_end, 18) >= asOf) {
      return y.score;
    }
  }
  return null;
}

export function indiaScoreTargets(symbols: readonly string[]): SampleScoreTarget[] {
  return symbols.map((symbol) => ({
    symbol,
    unscoredPiotroski: INDIA_UNSCORED_PIOTROSKI.has(symbol),
    magicExcludedSector: INDIA_EXCLUDED_MAGIC.has(symbol),
    noData: symbol === SAMPLE_EDGE.noFilings,
  }));
}

export function usScoreTargets(
  stocks: readonly { symbol: string; sector: string; industry: string }[],
): SampleScoreTarget[] {
  return stocks.map((s) => ({
    symbol: s.symbol,
    unscoredPiotroski: /bank|insurance/i.test(s.industry),
    magicExcludedSector: s.sector === 'Financials' || s.sector === 'Utilities',
    noData: false,
  }));
}

export function buildSampleScoresMap(
  seed: number,
  country: 'in' | 'us',
  targets: readonly SampleScoreTarget[],
): Map<string, StockScoresResponse> {
  const result = new Map<string, StockScoresResponse>();
  const eligible = targets.filter((t) => !t.magicExcludedSector && !t.noData);
  const pointsBySymbol = new Map<string, MagicPoint[]>();
  for (const t of eligible) pointsBySymbol.set(t.symbol, []);

  // Only rank when there are at least 10 eligible stocks, matching the contract rule.
  if (eligible.length >= 10) {
    const baseMetrics = new Map<string, { ey: number; roc: number }>();
    for (const t of eligible) {
      const r = rngFor(seed, `${country}:magic:${t.symbol}`);
      baseMetrics.set(t.symbol, { ey: 2 + r() * 14, roc: 6 + r() * 48 });
    }
    const ranked = eligible.length;
    for (let dIdx = 0; dIdx < RANKING_DATES.length; dIdx += 1) {
      const date = RANKING_DATES[dIdx];
      const rows = eligible.map((t) => {
        const base = baseMetrics.get(t.symbol)!;
        const r = rngFor(seed, `${country}:magic:${t.symbol}:${dIdx}`);
        const ey = r2(Math.max(0.5, base.ey + (r() - 0.5) * 3.5));
        const roc = r2(Math.max(1, base.roc + (r() - 0.5) * 8));
        return { symbol: t.symbol, ey, roc, eyRank: 0, rocRank: 0 };
      });

      const byEy = [...rows].sort((a, b) => b.ey - a.ey || byText(a.symbol, b.symbol));
      byEy.forEach((item, i) => {
        item.eyRank = i + 1;
      });
      const byRoc = [...rows].sort((a, b) => b.roc - a.roc || byText(a.symbol, b.symbol));
      byRoc.forEach((item, i) => {
        item.rocRank = i + 1;
      });
      const combined = [...rows].sort(
        (a, b) => a.eyRank + a.rocRank - (b.eyRank + b.rocRank) || b.ey - a.ey || byText(a.symbol, b.symbol),
      );
      combined.forEach((item, i) => {
        pointsBySymbol.get(item.symbol)!.push({
          date,
          rank: i + 1,
          ranked,
          earnings_yield_pct: item.ey,
          return_on_capital_pct: item.roc,
        });
      });
    }
  }

  for (const t of targets) {
    const piotroski = buildPiotroskiYears(seed, country, t.symbol, t.unscoredPiotroski, t.noData);
    if (t.noData) {
      result.set(t.symbol, {
        symbol: t.symbol,
        source: SAMPLE_SOURCE,
        piotroski: [],
        magic: { reason: 'no_data', points: [] },
      });
    } else if (t.magicExcludedSector) {
      result.set(t.symbol, {
        symbol: t.symbol,
        source: SAMPLE_SOURCE,
        piotroski,
        magic: { reason: 'sector', points: [] },
      });
    } else {
      const points = pointsBySymbol.get(t.symbol) ?? [];
      result.set(t.symbol, {
        symbol: t.symbol,
        source: SAMPLE_SOURCE,
        piotroski,
        magic: { reason: points.length > 0 ? null : 'no_data', points },
      });
    }
  }

  return result;
}

export function summariseSampleScores(scores: StockScoresResponse | undefined): SampleScoreSummary {
  if (!scores) return { f_score: null, magic_rank: null, magic_ranked: null };
  const last = scores.magic.points.length > 0 ? scores.magic.points[scores.magic.points.length - 1] : null;
  return {
    f_score: latestFScore(scores.piotroski, SAMPLE_AS_OF),
    magic_rank: last?.rank ?? null,
    magic_ranked: last?.ranked ?? null,
  };
}
