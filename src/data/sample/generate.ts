// The sample DataSource: a deterministic, contract-conforming world for sample mode and the Playwright tests.
// Every number is synthetic. See universe.ts for what is real (names) and what is not (everything else).

import type { FundNav, FundsResponse, IndexHistory, StockHistory, StocksResponse } from '../contract';
import { NotFoundError } from '../errors';
import type { DataSource } from '../types';
import { SAMPLE_AS_OF } from './dates';
import { newsResponse } from './news';
import { overview } from './overview';
import { search } from './search';
import { SAMPLE_SOURCE, SPARK_LEN, type FundData, type StockData, type World } from './types';
import { buildWorld, inRange } from './world';

export function createSampleSource(seed = 20261209): DataSource {
  let world: World | undefined;
  const get = (): World => (world ??= buildWorld(seed));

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

  return {
    me: async () => ({ username: 'sample', role: 'admin' }),
    overview: async () => overview(get()),
    stocks: async (): Promise<StocksResponse> => ({
      as_of: SAMPLE_AS_OF,
      source: SAMPLE_SOURCE,
      nifty_spark_30: get().niftyBars.slice(-SPARK_LEN).map((b): number | null => b.close),
      stocks: get().stocks.map((s) => s.row),
    }),
    stock: async (symbol) => stockOf(symbol).detail,
    stockHistory: async (symbol, range): Promise<StockHistory> => {
      const { history } = stockOf(symbol);
      return { ...history, bars: inRange(history.bars, range) };
    },
    niftyHistory: async (range): Promise<IndexHistory> => ({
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
  };
}
