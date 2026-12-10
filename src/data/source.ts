import { env } from '../env';
import type {
  DateRange,
  FundDetail,
  FundNav,
  FundsResponse,
  IndexHistory,
  MarketOverview,
  Me,
  NewsQuery,
  NewsResponse,
  SearchResponse,
  StockDetail,
  StockHistory,
  StocksResponse,
} from './contract';
import { createHttpSource } from './http';
import { createSampleSource } from './sample/generate';

export interface DataSource {
  me(): Promise<Me>;
  overview(): Promise<MarketOverview>;
  stocks(): Promise<StocksResponse>;
  stock(symbol: string): Promise<StockDetail>;
  stockHistory(symbol: string, range?: DateRange): Promise<StockHistory>;
  niftyHistory(range?: DateRange): Promise<IndexHistory>;
  funds(): Promise<FundsResponse>;
  fund(code: string): Promise<FundDetail>;
  fundNav(code: string, range?: DateRange): Promise<FundNav>;
  news(q: NewsQuery & { cursor?: string }): Promise<NewsResponse>;
  search(q: string): Promise<SearchResponse>;
}

export const DEV_USER: Me = { username: 'dev', role: 'admin' };

/** In dev auth mode there is no sign-in, whichever source serves the data. */
export function withDevAuth(source: DataSource): DataSource {
  return { ...source, me: async () => DEV_USER };
}

function pickSource(): DataSource {
  const base = env.dataMode === 'sample' ? createSampleSource() : createHttpSource(env.apiUrl);
  return env.authMode === 'dev' ? withDevAuth(base) : base;
}

export const dataSource: DataSource = pickSource();
