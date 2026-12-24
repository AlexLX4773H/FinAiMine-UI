import type {
  AccessRequestBody,
  DateRange,
  EmailUpdateBody,
  FundDetail,
  FundNav,
  FundsResponse,
  IndexHistory,
  MarketOverview,
  Me,
  NewsQuery,
  NewsResponse,
  OkResponse,
  PasswordChangeBody,
  Profile,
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
  profile(expectedUser: string): Promise<Profile>;
  updateEmail(body: EmailUpdateBody, expectedUser: string): Promise<OkResponse>;
  changePassword(body: PasswordChangeBody, expectedUser: string): Promise<OkResponse>;
  createAccessRequest(body: AccessRequestBody, expectedUser: string): Promise<OkResponse>;
  withdrawAccessRequest(id: string, expectedUser: string): Promise<OkResponse>;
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
