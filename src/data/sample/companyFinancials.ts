// Synthetic sample NSE filings (shareholding, financial performance, and extended fundamentals).
// Every number here is made up for sample mode and tests — not real company filings.

import type {
  FinancialPerformanceResponse,
  FinancialPeriod,
  ShareholdingQuarter,
  ShareholdingResponse,
  StockFundamentals,
} from '../contract';
import { NotFoundError } from '../errors';
import { r2, rngFor } from './rng';
import { SAMPLE_SOURCE, type World } from './types';
import { SAMPLE_EDGE } from './universe';

const CRORE = 1e7;

const BANK_SYMBOLS = new Set(['AXISBANK', 'HDFCBANK', 'ICICIBANK', 'INDUSINDBK', 'KOTAKBANK', 'SBIN']);

const SECTOR_MAP: Record<string, { sector: string; industry: string; sectorPe: number }> = {
  AXISBANK: { sector: 'Financial Services', industry: 'Private Sector Bank', sectorPe: 15.8 },
  HDFCBANK: { sector: 'Financial Services', industry: 'Private Sector Bank', sectorPe: 15.8 },
  ICICIBANK: { sector: 'Financial Services', industry: 'Private Sector Bank', sectorPe: 15.8 },
  INDUSINDBK: { sector: 'Financial Services', industry: 'Private Sector Bank', sectorPe: 15.8 },
  KOTAKBANK: { sector: 'Financial Services', industry: 'Private Sector Bank', sectorPe: 15.8 },
  SBIN: { sector: 'Financial Services', industry: 'Public Sector Bank', sectorPe: 11.4 },
  BAJAJFINSV: { sector: 'Financial Services', industry: 'Financial Services', sectorPe: 21.6 },
  BAJFINANCE: { sector: 'Financial Services', industry: 'NBFC', sectorPe: 21.6 },
  HDFCLIFE: { sector: 'Financial Services', industry: 'Life Insurance', sectorPe: 44.2 },
  SBILIFE: { sector: 'Financial Services', industry: 'Life Insurance', sectorPe: 44.2 },
  SHRIRAMFIN: { sector: 'Financial Services', industry: 'NBFC', sectorPe: 21.6 },
  JIOFIN: { sector: 'Exchange Traded Fund', industry: 'Mutual Fund Scheme', sectorPe: 0 },
  ETERNAL: { sector: 'Consumer Services', industry: 'E-Retail / E-Commerce', sectorPe: 58.4 },
  HCLTECH: { sector: 'Information Technology', industry: 'IT Services', sectorPe: 28.1 },
  INFY: { sector: 'Information Technology', industry: 'IT Services', sectorPe: 28.1 },
  TCS: { sector: 'Information Technology', industry: 'IT Services', sectorPe: 28.1 },
  TECHM: { sector: 'Information Technology', industry: 'IT Services', sectorPe: 28.1 },
  WIPRO: { sector: 'Information Technology', industry: 'IT Services', sectorPe: 28.1 },
  CIPLA: { sector: 'Healthcare', industry: 'Pharmaceuticals', sectorPe: 31.5 },
  DRREDDY: { sector: 'Healthcare', industry: 'Pharmaceuticals', sectorPe: 31.5 },
  SUNPHARMA: { sector: 'Healthcare', industry: 'Pharmaceuticals', sectorPe: 31.5 },
  APOLLOHOSP: { sector: 'Healthcare', industry: 'Hospitals', sectorPe: 48.2 },
  COALINDIA: { sector: 'Energy', industry: 'Coal', sectorPe: 14.3 },
  ONGC: { sector: 'Energy', industry: 'Oil & Gas', sectorPe: 14.3 },
  RELIANCE: { sector: 'Energy', industry: 'Refineries & Marketing', sectorPe: 16.9 },
  NTPC: { sector: 'Utilities', industry: 'Power Generation', sectorPe: 18.7 },
  POWERGRID: { sector: 'Utilities', industry: 'Power Transmission', sectorPe: 18.7 },
  'BAJAJ-AUTO': { sector: 'Automobile', industry: 'Two & Three Wheelers', sectorPe: 24.4 },
  EICHERMOT: { sector: 'Automobile', industry: 'Two & Three Wheelers', sectorPe: 24.4 },
  HEROMOTOCO: { sector: 'Automobile', industry: 'Two & Three Wheelers', sectorPe: 24.4 },
  'M&M': { sector: 'Automobile', industry: 'Passenger Cars & Utility', sectorPe: 24.4 },
  MARUTI: { sector: 'Automobile', industry: 'Passenger Cars & Utility', sectorPe: 24.4 },
  TATAMOTORS: { sector: 'Automobile', industry: 'Passenger Cars & Utility', sectorPe: 24.4 },
  HINDUNILVR: { sector: 'Fast Moving Consumer Goods', industry: 'Diversified FMCG', sectorPe: 46.8 },
  ITC: { sector: 'Fast Moving Consumer Goods', industry: 'Diversified FMCG', sectorPe: 46.8 },
  NESTLEIND: { sector: 'Fast Moving Consumer Goods', industry: 'Packaged Foods', sectorPe: 46.8 },
  TATACONSUM: { sector: 'Fast Moving Consumer Goods', industry: 'Packaged Foods', sectorPe: 46.8 },
  HINDALCO: { sector: 'Metals & Mining', industry: 'Aluminium', sectorPe: 14.9 },
  JSWSTEEL: { sector: 'Metals & Mining', industry: 'Steel', sectorPe: 14.9 },
  TATASTEEL: { sector: 'Metals & Mining', industry: 'Steel', sectorPe: 14.9 },
  GRASIM: { sector: 'Construction Materials', industry: 'Cement', sectorPe: 33.0 },
  ULTRACEMCO: { sector: 'Construction Materials', industry: 'Cement', sectorPe: 33.0 },
};

const DEFAULT_SECTOR = { sector: 'Diversified', industry: 'Industrial', sectorPe: 26.5 };

// Newest first for shareholding (matches API contract).
const SHAREHOLDING_QUARTERS: readonly string[] = [
  '2026-09-30',
  '2026-06-30',
  '2026-03-31',
  '2025-12-31',
  '2025-09-30',
  '2025-06-30',
  '2025-03-31',
  '2024-12-31',
];

const SHAREHOLDING_PUBLISHED: readonly string[] = [
  '2026-10-19T14:20:00+05:30',
  '2026-07-18T15:05:00+05:30',
  '2026-04-20T16:10:00+05:30',
  '2026-01-19T13:45:00+05:30',
  '2025-10-21T14:30:00+05:30',
  '2025-07-17T15:15:00+05:30',
  '2025-04-18T16:00:00+05:30',
  '2025-01-20T14:00:00+05:30',
];

// Oldest first for financial performance (matches API contract).
const FIN_QUARTERS: readonly { start: string; end: string; published: string }[] = [
  { start: '2024-10-01', end: '2024-12-31', published: '2025-02-04T17:10:00+05:30' },
  { start: '2025-01-01', end: '2025-03-31', published: '2025-05-08T18:00:00+05:30' },
  { start: '2025-04-01', end: '2025-06-30', published: '2025-07-29T17:25:00+05:30' },
  { start: '2025-07-01', end: '2025-09-30', published: '2025-11-04T16:50:00+05:30' },
  { start: '2025-10-01', end: '2025-12-31', published: '2026-02-03T17:15:00+05:30' },
  { start: '2026-01-01', end: '2026-03-31', published: '2026-05-07T18:10:00+05:30' },
  { start: '2026-04-01', end: '2026-06-30', published: '2026-07-30T17:20:00+05:30' },
  { start: '2026-07-01', end: '2026-09-30', published: '2026-10-29T17:40:00+05:30' },
];

const FIN_YEARS: readonly { start: string; end: string; published: string }[] = [
  { start: '2021-04-01', end: '2022-03-31', published: '2022-05-12T18:00:00+05:30' },
  { start: '2022-04-01', end: '2023-03-31', published: '2023-05-11T18:00:00+05:30' },
  { start: '2023-04-01', end: '2024-03-31', published: '2024-05-09T18:00:00+05:30' },
  { start: '2024-04-01', end: '2025-03-31', published: '2025-05-08T18:00:00+05:30' },
  { start: '2025-04-01', end: '2026-03-31', published: '2026-05-07T18:10:00+05:30' },
];

// Clearly synthetic Swiggy-like loss-making profile (not real company data).
const LOSS_MAKING_SHAREHOLDING: readonly [number, number, number][] = [
  [0, 33.85, 9.72],
  [0, 31.4, 11.15],
  [0, 29.8, 12.6],
  [0, 27.95, 14.05],
  [0, 26.2, 15.1],
  [0, 24.5, 15.8],
  [0, 22.9, 16.4],
  [0, 21.1, 17.2],
];

const LOSS_MAKING_QUARTERS_CR: readonly [number, number][] = [
  [3920, -540],
  [4410, -680],
  [4950, -610],
  [5480, -790],
  [6010, -720],
  [6540, -640],
  [7020, -830],
  [7580, -890],
];

const LOSS_MAKING_YEARS_CR: readonly [number, number][] = [
  [6120, -2950],
  [8450, -3420],
  [11280, -2180],
  [15640, -2620],
  [23480, -2940],
];

export function isBankSymbol(symbol: string): boolean {
  return BANK_SYMBOLS.has(symbol.toUpperCase());
}

export function sampleFundamentals(
  seed: number,
  symbol: string,
  refClose: number,
  base: { pe: number; pb: number; marketCap: number; margin: number; revenue: number; debtToEquity: number; dividendYield: number },
): StockFundamentals {
  const upper = symbol.toUpperCase();
  if (upper === SAMPLE_EDGE.noFilings) {
    return {
      period: null,
      pe: null,
      pb: null,
      eps: null,
      market_cap: base.marketCap,
      dividend_yield_pct: null,
      profit_margin_pct: null,
      debt_to_equity: null,
      revenue: null,
      net_income: null,
      scope: null,
      price_as_of: '2026-12-09',
      ttm_end: null,
      balance_as_of: null,
      profile_as_of: '2026-12-09',
      sector: 'Exchange Traded Fund',
      industry: 'Mutual Fund Scheme',
      sector_pe: null,
      roe_pct: null,
      book_value: null,
      face_value: null,
      issued_shares: null,
      metric_sources: { market_cap: 'sample' },
    };
  }

  const info = SECTOR_MAP[upper] ?? DEFAULT_SECTOR;
  const fr = rngFor(seed, `fund-ext:${upper}`);
  const faceValues = [1, 2, 5, 10];
  const faceValue = faceValues[Math.floor(fr() * faceValues.length)];
  const issuedShares = Math.round(base.marketCap / refClose);

  if (upper === SAMPLE_EDGE.lossMaking) {
    const ttmProfit = (-790 - 720 - 640 - 890) * CRORE;
    const ttmRevenue = (5480 + 6010 + 6540 + 7580) * CRORE;
    const eps = r2(ttmProfit / issuedShares);
    const bookValue = r2(refClose / 4.2);
    const roePct = r2((eps / bookValue) * 100);
    return {
      period: '2026-09-30',
      pe: null,
      pb: r2(refClose / bookValue),
      eps,
      market_cap: base.marketCap,
      dividend_yield_pct: 0,
      profit_margin_pct: r2((ttmProfit / ttmRevenue) * 100),
      debt_to_equity: 0.14,
      revenue: ttmRevenue,
      net_income: ttmProfit,
      scope: 'consolidated',
      price_as_of: '2026-12-09',
      ttm_end: '2026-09-30',
      balance_as_of: '2026-09-30',
      profile_as_of: '2026-12-09',
      sector: info.sector,
      industry: info.industry,
      sector_pe: info.sectorPe,
      roe_pct: roePct,
      book_value: bookValue,
      face_value: 1,
      issued_shares: issuedShares,
      metric_sources: {
        pe: 'sample_nse',
        pb: 'sample_nse',
        eps: 'sample_nse',
        roe_pct: 'sample_nse',
        book_value: 'sample_nse',
        face_value: 'sample_nse',
        sector_pe: 'sample_nse',
        market_cap: 'sample_nse',
        debt_to_equity: 'sample_nse',
        dividend_yield_pct: 'sample_nse',
      },
    };
  }

  const bank = isBankSymbol(upper);
  const eps = r2(refClose / base.pe);
  const bookValue = r2(refClose / base.pb);
  const roePct = r2((eps / bookValue) * 100);

  return {
    period: '2026-09-30',
    pe: base.pe,
    pb: base.pb,
    eps,
    market_cap: base.marketCap,
    dividend_yield_pct: base.dividendYield,
    profit_margin_pct: base.margin,
    debt_to_equity: bank ? null : base.debtToEquity,
    revenue: base.revenue,
    net_income: Math.round((base.revenue * base.margin) / 100),
    scope: 'consolidated',
    price_as_of: '2026-12-09',
    ttm_end: '2026-09-30',
    balance_as_of: '2026-09-30',
    profile_as_of: '2026-12-09',
    sector: info.sector,
    industry: info.industry,
    sector_pe: info.sectorPe > 0 ? info.sectorPe : null,
    roe_pct: roePct,
    book_value: bookValue,
    face_value: faceValue,
    issued_shares: issuedShares,
    metric_sources: {
      pe: 'sample_nse',
      pb: 'sample_nse',
      eps: 'sample_nse',
      roe_pct: 'sample_nse',
      book_value: 'sample_nse',
      face_value: 'sample_nse',
      sector_pe: 'sample_nse',
      market_cap: 'sample_nse',
      dividend_yield_pct: 'sample_yahoo',
      ...(bank ? {} : { debt_to_equity: 'sample_nse' }),
    },
  };
}

function withPeriodChanges(
  raw: ReadonlyArray<{ start: string; end: string; published: string; revenue: number | null; profit: number | null }>,
): FinancialPeriod[] {
  return raw.map((item, idx) => {
    const prev = idx > 0 ? raw[idx - 1] : null;
    const revChange = item.revenue !== null && prev?.revenue != null ? item.revenue - prev.revenue : null;
    const revChangePct =
      revChange !== null && prev?.revenue != null && prev.revenue !== 0 ? r2((revChange / Math.abs(prev.revenue)) * 100) : null;
    const profChange = item.profit !== null && prev?.profit != null ? item.profit - prev.profit : null;
    const profChangePct =
      profChange !== null && prev?.profit != null && prev.profit !== 0 ? r2((profChange / Math.abs(prev.profit)) * 100) : null;
    return {
      period_start: item.start,
      period_end: item.end,
      published_at: item.published,
      revenue: item.revenue,
      profit: item.profit,
      revenue_change: revChange,
      revenue_change_pct: revChangePct,
      profit_change: profChange,
      profit_change_pct: profChangePct,
      comparison_end: prev ? prev.end : null,
      source: 'NSE',
    };
  });
}

export function buildSampleShareholding(seed: number, world: World, symbol: string, limit = 20): ShareholdingResponse {
  const upper = symbol.toUpperCase();
  const stock = world.stockBySymbol.get(upper);
  if (!stock) throw new NotFoundError(`FinAiMine doesn't track ${symbol}.`);

  const bounded = Math.max(1, Math.min(48, Math.floor(limit)));
  if (upper === SAMPLE_EDGE.noFilings) {
    return { symbol: upper, source: SAMPLE_SOURCE, quarters: [] };
  }

  let quarters: ShareholdingQuarter[];
  if (upper === SAMPLE_EDGE.lossMaking) {
    quarters = SHAREHOLDING_QUARTERS.map((qEnd, i) => {
      const [promoters, dii, fii] = LOSS_MAKING_SHAREHOLDING[i];
      const pub = r2(100 - promoters - dii - fii);
      return {
        quarter_end: qEnd,
        published_at: SHAREHOLDING_PUBLISHED[i],
        promoters_pct: promoters,
        dii_pct: dii,
        fii_pct: fii,
        public_pct: pub,
        mutual_funds_pct: r2(dii * 0.68),
        government_pct: null,
        coverage: 'complete',
        source: 'NSE',
      };
    });
  } else {
    const rand = rngFor(seed, `shp:${upper}`);
    const baseProm = isBankSymbol(upper) ? r2(15 + rand() * 30) : r2(32 + rand() * 40);
    const baseDii = r2(10 + rand() * 18);
    const baseFii = r2(10 + rand() * 20);
    quarters = SHAREHOLDING_QUARTERS.map((qEnd, i) => {
      const drift = i * 0.25;
      const promoters = r2(Math.max(0, Math.min(75, baseProm + (rand() - 0.5) * 0.8)));
      // Demonstrate an older partial quarter without DII/FII split.
      if (i === SHAREHOLDING_QUARTERS.length - 1) {
        return {
          quarter_end: qEnd,
          published_at: SHAREHOLDING_PUBLISHED[i],
          promoters_pct: promoters,
          dii_pct: null,
          fii_pct: null,
          public_pct: null,
          mutual_funds_pct: null,
          government_pct: null,
          coverage: 'partial',
          source: 'NSE',
        };
      }
      const dii = r2(Math.max(2, Math.min(40, baseDii - drift + (rand() - 0.5) * 1.4)));
      const fii = r2(Math.max(2, Math.min(40, baseFii + drift * 0.7 + (rand() - 0.5) * 1.6)));
      const pub = r2(Math.max(0, 100 - promoters - dii - fii));
      return {
        quarter_end: qEnd,
        published_at: SHAREHOLDING_PUBLISHED[i],
        promoters_pct: promoters,
        dii_pct: dii,
        fii_pct: fii,
        public_pct: pub,
        mutual_funds_pct: r2(dii * 0.62),
        government_pct: upper === 'SBIN' ? r2(promoters * 0.99) : null,
        coverage: 'complete',
        source: 'NSE',
      };
    });
  }

  return { symbol: upper, source: SAMPLE_SOURCE, quarters: quarters.slice(0, bounded) };
}

export function buildSampleFinancialPerformance(
  seed: number,
  world: World,
  symbol: string,
): FinancialPerformanceResponse {
  const upper = symbol.toUpperCase();
  const stock = world.stockBySymbol.get(upper);
  if (!stock) throw new NotFoundError(`FinAiMine doesn't track ${symbol}.`);

  if (upper === SAMPLE_EDGE.noFilings) {
    return {
      symbol: upper,
      source: SAMPLE_SOURCE,
      scope: null,
      quarters: [],
      years: [],
    };
  }

  if (upper === SAMPLE_EDGE.lossMaking) {
    return {
      symbol: upper,
      source: SAMPLE_SOURCE,
      scope: 'consolidated',
      quarters: withPeriodChanges(
        FIN_QUARTERS.map((q, i) => ({
          ...q,
          revenue: LOSS_MAKING_QUARTERS_CR[i][0] * CRORE,
          profit: LOSS_MAKING_QUARTERS_CR[i][1] * CRORE,
        })),
      ),
      years: withPeriodChanges(
        FIN_YEARS.map((y, i) => ({
          ...y,
          revenue: LOSS_MAKING_YEARS_CR[i][0] * CRORE,
          profit: LOSS_MAKING_YEARS_CR[i][1] * CRORE,
        })),
      ),
    };
  }

  const rand = rngFor(seed, `finperf:${upper}`);
  const annualRev = stock.detail.fundamentals?.revenue ?? 20_000 * CRORE;
  const marginPct = stock.detail.fundamentals?.profit_margin_pct ?? 12;
  const qBaseRev = annualRev / 4;

  const qRaw = FIN_QUARTERS.map((q, i) => {
    const growth = 1 + (i - FIN_QUARTERS.length + 1) * 0.03;
    const rev = Math.round(qBaseRev * growth * (0.94 + rand() * 0.12));
    // Include one modest loss quarter on Tata Motors for realism in the bar chart.
    const lossDip = upper === 'TATAMOTORS' && i === 4;
    const profit = lossDip
      ? -Math.round(rev * 0.04)
      : Math.round((rev * (marginPct + (rand() - 0.5) * 4)) / 100);
    return { ...q, revenue: rev, profit };
  });

  const yRaw = FIN_YEARS.map((y, i) => {
    const growth = Math.pow(1.09, i - FIN_YEARS.length + 1);
    const rev = Math.round(annualRev * growth * (0.96 + rand() * 0.08));
    const profit = Math.round((rev * (marginPct + (rand() - 0.5) * 3)) / 100);
    return { ...y, revenue: rev, profit };
  });

  return {
    symbol: upper,
    source: SAMPLE_SOURCE,
    scope: 'consolidated',
    quarters: withPeriodChanges(qRaw),
    years: withPeriodChanges(yRaw),
  };
}
