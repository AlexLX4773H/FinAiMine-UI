import type { CalculatorSource } from '../features/fundsCalculator/types';
import type {
  AccessRequestBody,
  DateRange,
  EmailUpdateBody,
  FinancialPerformanceResponse,
  FundDetail,
  FundNav,
  FundsResponse,
  HoldingInput,
  IndexHistory,
  IntradaySessions,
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
  PredictionBoard,
  PredictionHorizonId,
  PredictionLatest,
  PredictionStockHistory,
  Profile,
  SearchResponse,
  ShareholdingResponse,
  StockDetail,
  StockHistory,
  StockIntraday,
  StockScoresResponse,
  StocksResponse,
  TrackingCandidate,
  TrackingRequest,
  TrackResult,
} from './contract';

/** What every page reads from. Implemented by the HTTP source and the sample source. */
export interface DataSource extends CalculatorSource {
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
  stockIntraday(symbol: string, sessions: IntradaySessions): Promise<StockIntraday>;
  stockShareholding(symbol: string, limit?: number): Promise<ShareholdingResponse>;
  stockFinancialPerformance(symbol: string): Promise<FinancialPerformanceResponse>;
  stockScores(symbol: string): Promise<StockScoresResponse>;
  predictionsBoard(): Promise<PredictionBoard>;
  predictionsLatest(params: { model?: string; horizon?: PredictionHorizonId }): Promise<PredictionLatest>;
  predictionsStock(symbol: string, params: { model?: string; horizon?: PredictionHorizonId }): Promise<PredictionStockHistory>;
  indexHistory(range?: DateRange): Promise<IndexHistory>;
  funds(): Promise<FundsResponse>;
  fund(code: string): Promise<FundDetail>;
  fundNav(code: string, range?: DateRange): Promise<FundNav>;
  news(q: NewsQuery & { cursor?: string }): Promise<NewsResponse>;
  search(q: string): Promise<SearchResponse>;
  trackingSearch(q: string, expectedUser?: string, expectedAccountId?: string): Promise<TrackingCandidate[]>;
  trackingRequests(expectedUser?: string, expectedAccountId?: string): Promise<TrackingRequest[]>;
  requestTracking(symbol: string, expectedUser?: string, expectedAccountId?: string): Promise<TrackingRequest>;
  /** The reads and writes name the user and account id they were started for, so accounts can never mix. */
  portfolios(expectedUser: string, expectedAccountId?: string): Promise<PortfoliosResponse>;
  /** `id` is a portfolio's, or `all`. */
  portfolio(id: string, expectedUser: string, expectedAccountId?: string): Promise<PortfolioOverview>;
  matchHoldings(rows: MatchQuery[], expectedUser: string, expectedAccountId?: string): Promise<MatchResponse>;
  trackHoldings(keys: string[], expectedUser: string, expectedAccountId?: string): Promise<TrackResult[]>;
  createPortfolio(name: string, holdings: HoldingInput[], expectedUser: string, expectedAccountId?: string): Promise<PortfolioItem>;
  replaceHoldings(id: string, version: number, holdings: HoldingInput[], expectedUser: string, expectedAccountId?: string): Promise<PortfolioItem>;
  renamePortfolio(id: string, version: number, name: string, expectedUser: string, expectedAccountId?: string): Promise<void>;
  deletePortfolio(id: string, version: number, expectedUser: string, expectedAccountId?: string): Promise<void>;
}
