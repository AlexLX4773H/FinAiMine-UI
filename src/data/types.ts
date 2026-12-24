import type {
  AccessRequestBody,
  DateRange,
  EmailUpdateBody,
  FundDetail,
  FundNav,
  FundsResponse,
  HoldingInput,
  IndexHistory,
  MarketOverview,
  MatchQuery,
  MatchResponse,
  Me,
  NewsQuery,
  NewsResponse,
  OkResponse,
  PasswordChangeBody,
  PortfolioItem,
  PortfolioOverview,
  PortfoliosResponse,
  Profile,
  SearchResponse,
  StockDetail,
  StockHistory,
  StocksResponse,
  TrackingCandidate,
  TrackingRequest,
  TrackResult,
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
  /** The reads name the user: a page asks before the gate has recorded who is signed in. */
  portfolios(expectedUser: string): Promise<PortfoliosResponse>;
  /** `id` is a portfolio's, or `all`. */
  portfolio(id: string, expectedUser: string): Promise<PortfolioOverview>;
  matchHoldings(rows: MatchQuery[]): Promise<MatchResponse>;
  trackHoldings(keys: string[]): Promise<TrackResult[]>;
  createPortfolio(name: string, holdings: HoldingInput[]): Promise<PortfolioItem>;
  replaceHoldings(id: string, version: number, holdings: HoldingInput[]): Promise<PortfolioItem>;
  renamePortfolio(id: string, version: number, name: string): Promise<void>;
  deletePortfolio(id: string, version: number): Promise<void>;
}
