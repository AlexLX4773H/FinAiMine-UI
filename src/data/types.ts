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
  TrackingCandidate,
  TrackingRequest,
} from './contract';

/** What every page reads from. Implemented by the HTTP source and the sample source. */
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
  trackingSearch(q: string): Promise<TrackingCandidate[]>;
  trackingRequests(): Promise<TrackingRequest[]>;
  requestTracking(symbol: string): Promise<TrackingRequest>;
}
