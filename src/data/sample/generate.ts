// The sample DataSource: a deterministic, contract-conforming world for sample mode and the Playwright tests.
// Every number is synthetic. See universe.ts for what is real (names) and what is not (everything else).

import type { CountryId } from '../../app/country/country';
import { createCalculatorSampleSource } from '../../features/fundsCalculator/sample';
import type {
  FundNav,
  FundsResponse,
  IndexHistory,
  Me,
  StockHistory,
  StocksResponse,
  TrackingCandidate,
  TrackingRequest,
} from '../contract';
import { ActionError, NotFoundError, UsAccessDeniedError } from '../errors';
import { canSeeUs } from '../session';
import type { DataSource } from '../types';
import { buildSampleFinancialPerformance, buildSampleShareholding } from './companyFinancials';
import { SAMPLE_AS_OF } from './dates';
import { buildSampleIntraday } from './intraday';
import { newsResponse } from './news';
import { overview } from './overview';
import { createSamplePortfolios } from './portfolio';
import { buildSampleBoard, buildSampleForecasts, buildSampleLatest, buildSampleStockPredictions } from './predictions';
import { search } from './search';
import { SAMPLE_SOURCE, SPARK_LEN, type FundData, type StockData, type World } from './types';
import { EXTRA_SAMPLE_US_CANDIDATES, SAMPLE_US_COUNT_STORAGE_KEY } from './usUniverse';
import {
  buildUsWorld,
  newYorkOffset,
  usFinancialPerformance,
  usIndexHistory,
  usIntraday,
  usNewsResponse,
  usOverview,
  usPredictionsBoard,
  usPredictionsLatest,
  usPredictionsStock,
  usSearch,
  usShareholding,
  type UsWorld,
} from './usWorld';
import { buildWorld, inRange } from './world';

const EXTRA_SAMPLE_CANDIDATES: readonly TrackingCandidate[] = [
  { symbol: 'TATAPOWER', name: 'Tata Power Company Limited', exchange: 'NSE', type: 'EQUITY' },
  { symbol: 'TRENT', name: 'Trent Limited', exchange: 'NSE', type: 'EQUITY' },
  { symbol: 'ZOMATO', name: 'Zomato Limited', exchange: 'NSE', type: 'EQUITY' },
  { symbol: 'HAL', name: 'Hindustan Aeronautics Limited', exchange: 'NSE', type: 'EQUITY' },
];

export interface SampleSourceOptions {
  /** Override the simulated signed-in account (for example, to test a Reader in sample mode). */
  me?: Me;
}

const DEFAULT_SAMPLE_ME: Me = {
  username: 'sample',
  account_id: 'sample-account',
  role: 'admin',
  predictions: true,
  us_access: true,
  workspace_url: null,
};

function sampleUsTargetCount(): number | undefined {
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(SAMPLE_US_COUNT_STORAGE_KEY) === '503') {
      return 503;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function createUsSampleSource(seed: number, currentMe: Me): DataSource {
  let usWorld: UsWorld | undefined;
  let usWorldCount: number | undefined;
  const requests = new Map<string, TrackingRequest>();
  const getUs = (): UsWorld => {
    const wanted = sampleUsTargetCount();
    if (!usWorld || usWorldCount !== wanted) {
      usWorld = buildUsWorld(seed, wanted);
      usWorldCount = wanted;
    }
    return usWorld;
  };
  const assertUsAccess = () => {
    if (!canSeeUs(currentMe)) throw new UsAccessDeniedError();
  };
  const usStockOf = (symbol: string) => {
    assertUsAccess();
    const found = getUs().stockBySymbol.get(symbol.toUpperCase());
    if (!found) throw new NotFoundError(`FinAiMine doesn't track ${symbol}.`);
    return found;
  };
  const allUsCandidates = (): TrackingCandidate[] => {
    const tracked: TrackingCandidate[] = getUs().stocks.map((s) => ({
      symbol: s.row.symbol,
      name: s.row.name,
      exchange: s.info.exchange,
      type: 'EQUITY',
    }));
    const seen = new Set(tracked.map((c) => c.symbol.toUpperCase()));
    return [...tracked, ...EXTRA_SAMPLE_US_CANDIDATES.filter((c) => !seen.has(c.symbol.toUpperCase()))];
  };
  const indiaBase = createSampleSource(seed, 'in', { me: currentMe });

  return {
    ...indiaBase,
    overview: async () => {
      assertUsAccess();
      return usOverview(getUs());
    },
    stocks: async (): Promise<StocksResponse> => {
      assertUsAccess();
      return {
        as_of: SAMPLE_AS_OF,
        source: SAMPLE_SOURCE,
        nifty_spark_30: getUs().indexBars.slice(-SPARK_LEN).map((b): number | null => b.close),
        stocks: getUs().stocks.map((s) => s.row),
      };
    },
    stock: async (symbol) => usStockOf(symbol).detail,
    stockHistory: async (symbol, range): Promise<StockHistory> => {
      const { history } = usStockOf(symbol);
      return { ...history, bars: inRange(history.bars, range) };
    },
    stockIntraday: async (symbol, sessions) => {
      assertUsAccess();
      return usIntraday(seed, getUs(), symbol, sessions);
    },
    stockShareholding: async (symbol) => {
      assertUsAccess();
      return usShareholding(seed, getUs(), symbol);
    },
    stockFinancialPerformance: async (symbol) => {
      assertUsAccess();
      return usFinancialPerformance(seed, getUs(), symbol);
    },
    stockScores: async (symbol) => usStockOf(symbol).scores,
    predictionsBoard: async () => {
      assertUsAccess();
      return usPredictionsBoard(seed, getUs());
    },
    predictionsLatest: async ({ model, horizon }) => {
      assertUsAccess();
      return usPredictionsLatest(seed, getUs(), model, horizon);
    },
    predictionsStock: async (symbol, { model, horizon }) => {
      assertUsAccess();
      return usPredictionsStock(seed, getUs(), symbol, model, horizon);
    },
    indexHistory: async (range): Promise<IndexHistory> => {
      assertUsAccess();
      return usIndexHistory(getUs(), range);
    },
    news: async (q) => {
      assertUsAccess();
      return usNewsResponse(getUs(), q);
    },
    search: async (q) => {
      assertUsAccess();
      return usSearch(getUs(), q);
    },
    trackingSearch: async (q) => {
      assertUsAccess();
      const needle = q.trim().toLowerCase();
      if (!needle) return [];
      return allUsCandidates().filter(
        (c) => c.symbol.toLowerCase().includes(needle) || c.name.toLowerCase().includes(needle),
      );
    },
    trackingRequests: async () => {
      assertUsAccess();
      return [...requests.values()];
    },
    requestTracking: async (symbol) => {
      assertUsAccess();
      const normalized = symbol.trim().toUpperCase();
      const existing = requests.get(normalized);
      if (existing) return existing;
      const candidate = allUsCandidates().find((c) => c.symbol.toUpperCase() === normalized);
      const tracked = getUs().stockBySymbol.has(normalized);
      const timestamp = `${SAMPLE_AS_OF}T10:00:00${newYorkOffset(SAMPLE_AS_OF)}`;
      const entry: TrackingRequest = {
        symbol: candidate?.symbol ?? normalized,
        name: candidate?.name ?? normalized,
        exchange: candidate?.exchange ?? 'NASDAQ',
        type: candidate?.type ?? 'EQUITY',
        requested_at: timestamp,
        configured: tracked,
        configured_at: tracked ? timestamp : null,
      };
      requests.set(normalized, entry);
      return entry;
    },
  };
}

export function createSampleSource(
  seed = 20261209,
  country: CountryId = 'in',
  options: SampleSourceOptions = {},
): DataSource {
  const currentMe = options.me ?? DEFAULT_SAMPLE_ME;
  if (country === 'us') {
    return createUsSampleSource(seed, currentMe);
  }

  let world: World | undefined;
  const requests = new Map<string, TrackingRequest>();
  const get = (): World => (world ??= buildWorld(seed));

  const allCandidates = (): TrackingCandidate[] => {
    const tracked: TrackingCandidate[] = get().stocks.map((s) => ({
      symbol: s.row.symbol,
      name: s.row.name,
      exchange: 'NSE',
      type: 'EQUITY',
    }));
    const seen = new Set(tracked.map((c) => c.symbol.toUpperCase()));
    return [...tracked, ...EXTRA_SAMPLE_CANDIDATES.filter((c) => !seen.has(c.symbol.toUpperCase()))];
  };

  const requestTracking = async (symbol: string): Promise<TrackingRequest> => {
    const normalized = symbol.trim().toUpperCase();
    const existing = requests.get(normalized);
    if (existing) return existing;
    const candidate = allCandidates().find((c) => c.symbol.toUpperCase() === normalized);
    const tracked = get().stockBySymbol.has(normalized);
    const entry: TrackingRequest = {
      symbol: candidate?.symbol ?? normalized,
      name: candidate?.name ?? normalized,
      exchange: candidate?.exchange ?? 'NSE',
      type: candidate?.type ?? 'EQUITY',
      requested_at: `${SAMPLE_AS_OF}T10:00:00+05:30`,
      configured: tracked,
      configured_at: tracked ? `${SAMPLE_AS_OF}T10:00:00+05:30` : null,
    };
    requests.set(normalized, entry);
    return entry;
  };

  const stockOf = (symbol: string): StockData => {
    const found = get().stockBySymbol.get(symbol.toUpperCase());
    if (!found) throw new NotFoundError(`FinAiMine doesn't track ${symbol}.`);
    return found;
  };
  const fundOf = (code: string): FundData => {
    const found = get().fundByCode.get(code);
    if (!found) throw new NotFoundError(`FinAiMine doesn't track ${code}.`);
    return found;
  };

  const sampleAccountDisabled = 'Account changes are disabled in sample mode.';

  return {
    me: async () => currentMe,
    profile: async (expectedUser) => ({
      username: expectedUser || currentMe.username,
      role: currentMe.role,
      email: null,
      access_request: null,
    }),
    updateEmail: async () => {
      throw new ActionError(sampleAccountDisabled, 403);
    },
    changePassword: async () => {
      throw new ActionError(sampleAccountDisabled, 403);
    },
    createAccessRequest: async () => {
      throw new ActionError(sampleAccountDisabled, 403);
    },
    withdrawAccessRequest: async () => {
      throw new ActionError(sampleAccountDisabled, 403);
    },
    overview: async () => overview(get()),
    stocks: async (): Promise<StocksResponse> => ({
      as_of: SAMPLE_AS_OF,
      source: SAMPLE_SOURCE,
      nifty_spark_30: get().niftyBars.slice(-SPARK_LEN).map((b): number | null => b.close),
      stocks: get().stocks.map((s) => s.row),
    }),
    stock: async (symbol) => {
      const detail = stockOf(symbol).detail;
      return { ...detail, forecasts: buildSampleForecasts(seed, detail.symbol, detail.quote.close) };
    },
    stockHistory: async (symbol, range): Promise<StockHistory> => {
      const { history } = stockOf(symbol);
      return { ...history, bars: inRange(history.bars, range) };
    },
    stockIntraday: async (symbol, sessions) => buildSampleIntraday(seed, get(), symbol, sessions),
    stockShareholding: async (symbol, limit) => buildSampleShareholding(seed, get(), symbol, limit),
    stockFinancialPerformance: async (symbol) => buildSampleFinancialPerformance(seed, get(), symbol),
    stockScores: async (symbol) => stockOf(symbol).scores,
    predictionsBoard: async () => buildSampleBoard(seed, get()),
    predictionsLatest: async ({ model, horizon }) => buildSampleLatest(seed, get(), model, horizon),
    predictionsStock: async (symbol, { model, horizon }) => buildSampleStockPredictions(seed, get(), symbol, model, horizon),
    indexHistory: async (range): Promise<IndexHistory> => ({
      as_of: SAMPLE_AS_OF,
      source: SAMPLE_SOURCE,
      bars: inRange(get().niftyBars, range),
    }),
    funds: async (): Promise<FundsResponse> => ({
      as_of: SAMPLE_AS_OF,
      source: SAMPLE_SOURCE,
      funds: get().funds.map((f) => f.row),
    }),
    fund: async (code) => fundOf(code).detail,
    fundNav: async (code, range): Promise<FundNav> => {
      const { nav } = fundOf(code);
      return { ...nav, points: inRange(nav.points, range) };
    },
    news: async (q) => newsResponse(get(), q),
    search: async (q) => search(get(), q),
    trackingSearch: async (q) => {
      const needle = q.trim().toLowerCase();
      if (!needle) return [];
      return allCandidates().filter(
        (c) => c.symbol.toLowerCase().includes(needle) || c.name.toLowerCase().includes(needle),
      );
    },
    trackingRequests: async () => [...requests.values()],
    requestTracking,
    ...createSamplePortfolios(get, allCandidates, {
      requested: (symbol) => requests.has(symbol),
      request: requestTracking,
    }),
    ...createCalculatorSampleSource(seed),
  };
}
