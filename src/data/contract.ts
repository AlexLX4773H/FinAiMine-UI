export type {
  CalculatorNavItem,
  CalculatorNavPoint,
  CalculatorNavRequest,
  CalculatorNavResponse,
  CalculatorNavSource,
  CalculatorNavStatus,
  CalculatorOption,
  CalculatorPlan,
  CalculatorScheme,
  CalculatorSearchResponse,
  CalculatorSource,
} from '../features/fundsCalculator/types';

// TypeScript mirror of docs/superpowers/specs/2026-12-10-platform-api-contract.md.
// FinAiMine-AI mirrors the same contract in api/schemas.py. Change both together, contract file first.
// Units: prices in rupees, `_pct` fields are percent numbers (1.24 = +1.24%), `_pts` are percentage points.
// Missing is null. No numeric field is 0 because data is missing.

/** 30 closes or NAVs, oldest first, one per session. */
export type Spark = (number | null)[];

export type SentimentLabel = 'bullish' | 'bearish' | 'neutral';

export type Role = 'viewer' | 'reader' | 'reader_plus' | 'writer' | 'contributor' | 'admin';

export type AccessRequestRole = 'reader' | 'reader_plus' | 'writer' | 'contributor';
export type AccessRequestStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'cancelled';

export interface AccessRequest {
  /** Positive decimal string. */
  id: string;
  requested_role: AccessRequestRole;
  reason: string;
  status: AccessRequestStatus;
  /** UTC ISO 8601 timestamp. */
  created_at: string;
}

/** Present on every top-level response that describes warehouse data. */
export interface Provenance {
  /** Latest session or NAV date described, or null when there is no data. */
  as_of: string | null;
  /** Comma-separated table keys. "sample" for the sample source. */
  source: string;
}

export interface Sentiment7d {
  bullish: number;
  bearish: number;
  neutral: number;
  avg: number | null;
}

export interface RowModel {
  predicted_return_pct: number;
  implied_close: number;
  beats_baseline: boolean;
}

export interface StockRow {
  symbol: string;
  ticker: string;
  name: string;
  /** An https link to the company's logo. Null when none is known, absent on Data versions before it. */
  logo_url?: string | null;
  /** Session of `close`. */
  date: string | null;
  close: number | null;
  change: number | null;
  ret_1d_pct: number | null;
  ret_1w_pct: number | null;
  ret_1m_pct: number | null;
  ret_1y_pct: number | null;
  excess_1d_pts: number | null;
  excess_1m_pts: number | null;
  rsi_14: number | null;
  delivery_pct: number | null;
  delivery_avg_20_pct: number | null;
  delivery_spike: boolean;
  sentiment_7d: Sentiment7d;
  model: RowModel | null;
  pe: number | null;
  market_cap: number | null;
  /** Annualised. */
  volatility_20d_pct: number | null;
  /** 0..1, where close sits in the 52-week range. */
  pos_52w: number | null;
  above_sma_200: boolean | null;
  /** Latest Piotroski F-score (0..9), null when unavailable; absent on older Data servers. */
  f_score?: number | null;
  /** Latest Magic Formula rank (1 = best), null when unranked; absent on older Data servers. */
  magic_rank?: number | null;
  /** Number of stocks ranked in the latest Magic Formula run; absent on older Data servers. */
  magic_ranked?: number | null;
  spark_30: Spark;
}

export interface FundRow {
  code: string;
  name: string;
  nav: number | null;
  nav_date: string | null;
  ret_1d_pct: number | null;
  ret_1m_pct: number | null;
  ret_6m_pct: number | null;
  ret_1y_pct: number | null;
  cagr_3y_pct: number | null;
  spark_30: Spark;
}

export interface DayCounts {
  date: string;
  bullish: number;
  bearish: number;
  neutral: number;
}

export interface MostCovered {
  symbol: string;
  count: number;
}

// GET /api/me
export interface Me {
  username: string;
  /** Opaque, permanent account identifier. A recreated account with the same name gets a new one. */
  account_id?: string;
  role: Role;
  predictions: boolean;
  /** Present on Data servers with US stocks support; strictly true grants access to the US screen. */
  us_access?: boolean;
  /**
   * Present on current Data servers (`null` suppresses workspace/wiki links).
   * Omitted (`undefined`) only on older Data versions so the client falls back to `role !== 'viewer'`.
   */
  workspace_url?: string | null;
}

// GET /api/me/profile
export interface Profile {
  username: string;
  role: Role;
  email: string | null;
  access_request: AccessRequest | null;
}

export interface EmailUpdateBody {
  email: string;
}

export interface PasswordChangeBody {
  current: string;
  new: string;
  confirm: string;
}

export interface AccessRequestBody {
  requested_role: AccessRequestRole;
  reason?: string;
}

export interface OkResponse {
  ok: true;
}

export interface SignupEnabledResponse {
  enabled: boolean;
}

// GET /api/market/overview
export interface IndexBar {
  date: string;
  close: number | null;
}

export interface NiftyOverview {
  close: number | null;
  change: number | null;
  change_pct: number | null;
  date: string | null;
  bars_1y: IndexBar[];
}

export interface MarketIndexOverview extends NiftyOverview {
  id: string;
  name: string;
}

export interface Breadth {
  up: number;
  down: number;
  unchanged: number;
  missing: number;
  delivery_spikes: number;
}

export interface Movers {
  gainers: StockRow[];
  losers: StockRow[];
  delivery_spikes: StockRow[];
  most_news: StockRow[];
}

export type MapRange =
  | '1D'
  | '2D'
  | '1W'
  | '2W'
  | '1M'
  | '2M'
  | '3M'
  | '6M'
  | 'YTD'
  | '1Y'
  | '2Y'
  | '3Y'
  | '5Y'
  | '10Y'
  | 'All';

export interface MapTile {
  symbol: string;
  name: string;
  market_cap: number | null;
  ret_1d_pct: number | null;
  /** Absent on older Data servers. New servers send all 15 keys; null means history is too short. */
  returns_pct?: Partial<Record<MapRange, number | null>>;
  /** Ids of indexes this stock belongs to (`nifty50`, `niftybank`, `sensex`, `sp500`). Absent on older servers; null while no list has been read. */
  maps?: string[] | null;
}

export interface SessionCounts {
  bullish: number;
  bearish: number;
  neutral: number;
}

export interface OverviewSentiment {
  last_session: SessionCounts;
  daily_14: DayCounts[];
  /** Top 5, last session. */
  most_covered: MostCovered[];
}

export interface TopEstimate {
  symbol: string;
  name: string;
  predicted_return_pct: number;
  implied_close: number;
}

export interface OverviewModel {
  as_of_date: string | null;
  rows_total: number;
  rows_beating: number;
  /** Median over latest rows. */
  test_direction_accuracy_pct: number | null;
  baseline_direction_accuracy_pct: number | null;
  /** At most 5, only from rows with beats_baseline = true. Empty when rows_beating is 0. */
  top_up: TopEstimate[];
  top_down: TopEstimate[];
}

export interface MarketOverview extends Provenance {
  nifty: NiftyOverview;
  /** Registry indexes available for the country, in display order. Absent on older Data servers. */
  indexes?: MarketIndexOverview[];
  breadth: Breadth;
  movers: Movers;
  map: MapTile[];
  sentiment: OverviewSentiment;
  /** Null when predictions are hidden for the signed-in user. */
  model: OverviewModel | null;
}

// GET /api/stocks
export interface StocksResponse extends Provenance {
  nifty_spark_30: Spark;
  stocks: StockRow[];
}

// GET /api/stocks/{symbol}
export interface StockQuote {
  date: string | null;
  close: number | null;
  change: number | null;
  change_pct: number | null;
  excess_1d_pts: number | null;
  prev_close: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  delivery_qty: number | null;
  delivery_pct: number | null;
  delivery_avg_20_pct: number | null;
  delivery_spike: boolean;
  week_52_high: number | null;
  week_52_low: number | null;
  pos_52w: number | null;
}

export interface StockTechnicals {
  rsi_14: number | null;
  macd: number | null;
  macd_signal: number | null;
  macd_hist: number | null;
  sma_20: number | null;
  sma_50: number | null;
  sma_200: number | null;
  atr_14: number | null;
  volatility_20d_pct: number | null;
}

export interface StockModel {
  as_of_date: string;
  predicted_return_pct: number;
  implied_close: number;
  baseline_return_pct: number;
  beats_baseline: boolean;
  test_direction_accuracy_pct: number | null;
  baseline_direction_accuracy_pct: number | null;
  test_mae_return_pct: number | null;
  baseline_mae_return_pct: number | null;
  model_version: string;
  horizon: string;
  train_end_date: string | null;
}

export interface StockFundamentals {
  period: string | null;
  pe: number | null;
  pb: number | null;
  eps: number | null;
  market_cap: number | null;
  dividend_yield_pct: number | null;
  profit_margin_pct: number | null;
  debt_to_equity: number | null;
  revenue: number | null;
  net_income: number | null;
  /** Optional extensions from newer Data servers with NSE filings. */
  scope?: 'consolidated' | 'standalone' | null;
  price_as_of?: string | null;
  ttm_end?: string | null;
  balance_as_of?: string | null;
  profile_as_of?: string | null;
  industry?: string | null;
  sector?: string | null;
  sector_pe?: number | null;
  roe_pct?: number | null;
  book_value?: number | null;
  face_value?: number | null;
  issued_shares?: number | null;
  metric_sources?: Record<string, string>;
}

// GET /api/stocks/{symbol}/shareholding?limit=20
export interface ShareholdingQuarter {
  quarter_end: string;
  published_at: string | null;
  promoters_pct: number | null;
  dii_pct: number | null;
  fii_pct: number | null;
  public_pct: number | null;
  mutual_funds_pct: number | null;
  government_pct: number | null;
  coverage: 'complete' | 'partial' | 'invalid';
  source: string;
}

export interface ShareholdingSnapshot {
  as_of: string;
  insiders_pct: number | null;
  institutions_pct: number | null;
}

export interface IndiaShareholdingResponse {
  symbol: string;
  source: string;
  quarters: ShareholdingQuarter[];
}

export interface UsShareholdingResponse {
  symbol: string;
  source: string;
  snapshots: ShareholdingSnapshot[];
}

export type ShareholdingResponse = IndiaShareholdingResponse | UsShareholdingResponse;

// GET /api/stocks/{symbol}/financial-performance
export interface FinancialPeriod {
  period_start: string | null;
  period_end: string;
  published_at: string | null;
  revenue: number | null;
  profit: number | null;
  revenue_change: number | null;
  revenue_change_pct: number | null;
  profit_change: number | null;
  profit_change_pct: number | null;
  comparison_end: string | null;
  source: string;
  /** True when derived from annual minus 9-month filings (US Q4 SEC filings). */
  derived?: boolean;
}

export interface FinancialPerformanceResponse {
  symbol: string;
  source: string;
  scope: 'consolidated' | 'standalone' | null;
  quarters: FinancialPeriod[];
  years: FinancialPeriod[];
}

// GET /api/stocks/{symbol}/scores
export type PiotroskiCheckId =
  | 'profit'
  | 'cash_flow'
  | 'roa_up'
  | 'cash_over_profit'
  | 'debt_down'
  | 'liquidity_up'
  | 'no_new_shares'
  | 'margin_up'
  | 'turnover_up';

export type PiotroskiChecks = Record<PiotroskiCheckId, boolean | null>;

export interface PiotroskiYear {
  period_end: string;
  known_from: string;
  known_from_estimated: boolean;
  /** 0..9, null unless all nine checks are known. */
  score: number | null;
  checks: PiotroskiChecks;
}

export type MagicReason = null | 'sector' | 'no_data';

export interface MagicPoint {
  date: string;
  rank: number;
  ranked: number;
  earnings_yield_pct: number;
  return_on_capital_pct: number;
}

export interface MagicFormulaSeries {
  reason: MagicReason;
  points: MagicPoint[];
}

export interface StockScoresResponse {
  symbol: string;
  source: string;
  piotroski: PiotroskiYear[];
  magic: MagicFormulaSeries;
}

export type SentimentDay = DayCounts & { avg: number | null };

export type StockForecastDirection = 'UP' | 'DOWN';

export type PredictionHorizonId = '1D' | '2D' | '1W' | '2W' | '1M' | '3M' | '6M' | '1Y';

export interface StockForecast {
  horizon: PredictionHorizonId;
  sessions: number;
  experimental: boolean;
  as_of_date: string;
  target_date: string;
  direction: StockForecastDirection;
  predicted_return_pct: number;
  implied_close: number;
}

export interface StockDetail extends Provenance {
  symbol: string;
  ticker: string;
  name: string;
  quote: StockQuote;
  technicals: StockTechnicals;
  model: StockModel | null;
  /** Eight horizon forecasts when available. Absent on older Data servers. */
  forecasts?: StockForecast[] | null;
  fundamentals: StockFundamentals | null;
  /** Last 7 dates with data, oldest first. */
  sentiment_daily: SentimentDay[];
}

// GET /api/stocks/{symbol}/history
export interface StockBar {
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
  delivery_pct: number | null;
  delivery_spike: boolean;
  avg_sentiment: number | null;
  news_count: number | null;
}

export interface StockHistory extends Provenance {
  symbol: string;
  /** Oldest first, one per session. */
  bars: StockBar[];
}

// GET /api/stocks/{symbol}/intraday?sessions=1|2|5
export type IntradaySessions = 1 | 2 | 5;
export type IntradayMarket = 'open' | 'closed';
export type IntradayStatus = 'live' | 'final' | 'delayed' | 'none';

export interface IntradayBar {
  /** Epoch seconds UTC. */
  t: number;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
}

export interface StockIntraday {
  symbol: string;
  source: string;
  interval_min: number;
  /** IST session dates (YYYY-MM-DD), oldest first. */
  sessions: string[];
  prev_close: number | null;
  bars: IntradayBar[];
  market: IntradayMarket;
  status: IntradayStatus;
  updated_at: string | null;
  next_refresh_at: string | null;
}

// GET /api/predictions/board, /latest, /stocks/{symbol}
export interface PredictionHorizon {
  id: PredictionHorizonId;
  sessions: number;
  experimental: boolean;
}

export interface PredictionScore {
  counted: number;
  right: number;
  right_pct: number | null;
  always_up_pct: number | null;
  up_said: number;
  up_right: number;
  down_said: number;
  down_right: number;
  mean_abs_error_pct: number | null;
  pending: number;
  days: number | null;
  stocks: number | null;
  periods: number | null;
  from: string | null;
  to: string | null;
}

export interface PredictionModelScore {
  horizon: PredictionHorizonId;
  live: PredictionScore;
  backtest: PredictionScore | null;
}

export interface PredictionBoardModel {
  id: string;
  label: string;
  version: string;
  description: string;
  active: boolean;
  scores: PredictionModelScore[];
}

export interface PredictionBoard extends Provenance {
  default_model: string;
  horizons: PredictionHorizon[];
  models: PredictionBoardModel[];
}

export interface PredictionPrevious {
  as_of_date: string;
  direction: StockForecastDirection;
  predicted_return_pct: number;
}

export interface PredictionLatestGuess {
  symbol: string;
  name: string;
  logo_url: string | null;
  as_of_date: string;
  target_date: string;
  direction: StockForecastDirection;
  predicted_return_pct: number;
  close: number;
  implied_close: number;
  previous: PredictionPrevious | null;
}

export interface PredictionLatest extends Provenance {
  model: string;
  horizon: PredictionHorizonId;
  run_at: string | null;
  guesses: PredictionLatestGuess[];
}

export type PredictionResult = 'pending' | 'right' | 'wrong' | 'not_counted';
export type PredictionReason = null | 'repeat' | 'late' | 'no_price' | 'price_break';

export interface PredictionStockGuess {
  as_of_date: string;
  issued_at: string;
  target_date: string;
  target_final: boolean;
  direction: StockForecastDirection;
  predicted_return_pct: number;
  close: number;
  implied_close: number;
  realized_return_pct: number | null;
  result: PredictionResult;
  reason: PredictionReason;
}

export interface PredictionStockHistory {
  symbol: string;
  name: string;
  model: string;
  horizon: PredictionHorizonId;
  source: string;
  score: PredictionScore;
  /** Newest first. */
  guesses: PredictionStockGuess[];
}

// GET /api/index/nifty50/history or /api/index/sp500/history
export interface IndexHistory extends Provenance {
  bars: IndexBar[];
}

// GET /api/funds
export interface FundsResponse extends Provenance {
  funds: FundRow[];
}

// GET /api/funds/{code}
export interface FundReturns {
  ret_1m_pct: number | null;
  ret_3m_pct: number | null;
  ret_6m_pct: number | null;
  ret_1y_pct: number | null;
  cagr_3y_pct: number | null;
  cagr_5y_pct: number | null;
  since_start_pct: number | null;
}

export interface FundDetail extends Provenance {
  fund: FundRow;
  returns: FundReturns;
  history_start: string | null;
  history_points: number;
}

// GET /api/funds/{code}/nav
export interface NavPoint {
  date: string;
  nav: number | null;
}

export interface FundNav extends Provenance {
  code: string;
  points: NavPoint[];
}

// GET /api/news
export interface NewsItem {
  /** sha1 of the article URL. */
  id: string;
  /** ISO 8601 with offset +05:30 for India or America/New_York offset for US. */
  published_at_ist: string;
  source: string;
  headline: string;
  url: string;
  /** At most 200 characters, ending on a word and an ellipsis. */
  snippet: string;
  /** Every tracked symbol linked to this URL. */
  symbols: string[];
  sentiment_label: SentimentLabel | null;
  sentiment_compound: number | null;
}

export interface NewsSummary {
  total: number;
  bullish: number;
  bearish: number;
  neutral: number;
  daily_14: DayCounts[];
  most_covered: MostCovered[];
  sources: string[];
}

export interface NewsResponse extends Provenance {
  items: NewsItem[];
  /** Opaque. Pass back as `cursor`. */
  next_cursor: string | null;
  summary: NewsSummary;
}

/** Query parameters of GET /api/news, in the contract's order. `cursor` is added by the source. */
export interface NewsQuery {
  symbols?: string[];
  sentiment?: SentimentLabel;
  source?: string;
  from?: string;
  to?: string;
  /** 1 to 100, default 30. */
  limit?: number;
}

/** Inclusive YYYY-MM-DD bounds. Omitted means all history. */
export type DateRange = { from?: string; to?: string };

// GET /api/search
export type SearchKind = 'stock' | 'fund' | 'index';

export interface SearchResult {
  kind: SearchKind;
  id: string;
  name: string;
  last: number | null;
  ret_1d_pct: number | null;
}

export interface SearchResponse {
  results: SearchResult[];
}

// GET /api/tracking/search?q=...
export interface TrackingCandidate {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
}

export type TrackingReviewStatus = 'rejected' | 'on_hold';

// GET /api/tracking/requests (array) and POST /api/tracking/requests (single object)
export interface TrackingRequest {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
  requested_at: string;
  configured: boolean;
  configured_at: string | null;
  review_status?: TrackingReviewStatus | null;
  reviewed_at?: string | null;
}

// GET /api/me/portfolios
export interface PortfolioItem {
  id: string;
  name: string;
  /** Goes up with every change. A write names the version it was based on. */
  version: number;
  holdings: number;
  updated_at: string;
}

export interface PortfoliosResponse {
  portfolios: PortfolioItem[];
  max_portfolios: number;
  max_holdings: number;
}

export type InstrumentType = 'EQUITY' | 'ETF' | 'MUTUALFUND';
/** `none`: never asked for. `configured`: tracked. The rest are the state of a request. */
export type TrackingState = 'configured' | 'pending' | 'on_hold' | 'rejected' | 'none' | 'unknown';

export interface PortfolioPoint {
  date: string;
  value: number | null;
  /** The index's own close, not rebased. */
  nifty: number | null;
}

export interface PortfolioHolding {
  /** `EQ:<ISIN>`, `ETF:<ISIN>` or `MF:<AMFI code>`. */
  key: string;
  type: InstrumentType;
  name: string;
  /** Null for a fund. */
  ticker: string | null;
  symbol: string | null;
  /** Null for a share or an ETF. */
  scheme_code: string | null;
  logo_url: string | null;
  quantity: number;
  /** Everything paid for it. Null when the file didn't say. */
  cost: number | null;
  average_cost: number | null;
  /** The latest close or NAV, and its own date. */
  price: number | null;
  price_date: string | null;
  value: number | null;
  weight_pct: number | null;
  day_change: number | null;
  day_pct: number | null;
  /** Absent on older Data servers. New servers send all 15 keys; null means history is too short. */
  returns_pct?: Partial<Record<MapRange, number | null>>;
  pnl: number | null;
  pnl_pct: number | null;
  spark_30: Spark;
  tracking: TrackingState;
  /** Why there is no price. */
  reason: 'not_tracked' | 'waiting' | 'old_price' | null;
}

// GET /api/me/portfolios/{id}, where the id `all` adds every portfolio up
export interface PortfolioOverview {
  /** Latest stock market session in the warehouse. */
  as_of: string | null;
  stock_date: string | null;
  fund_date: string | null;
  holdings_total: number;
  holdings_priced: number;
  value: number | null;
  /** Each holding's latest move. `counted` is how many had one. */
  day: { change: number | null; pct: number | null; counted: number };
  /** Only priced holdings with a known cost count, and `cost` is theirs alone. */
  pnl: { amount: number | null; pct: number | null; cost: number | null; counted: number };
  breadth: { up: number; down: number; unchanged: number; missing: number };
  /** Today's holdings at past prices. Not the account's history. */
  chart: { points: PortfolioPoint[]; counted: number; limited_by: string | null };
  sentiment: OverviewSentiment | null;
  /** Null when predictions are hidden for the signed-in user. */
  model: OverviewModel | null;
  /** Largest value first, unpriced ones last. */
  holdings: PortfolioHolding[];
}

// POST /api/me/holdings/match
export interface MatchQuery {
  row: number;
  isin?: string;
  symbol?: string;
  exchange?: string;
  scheme_code?: string;
  name?: string;
}

export interface MatchCandidate {
  key: string;
  type: InstrumentType;
  name: string;
  symbol: string | null;
  scheme_code: string | null;
  exchange: string;
  tracking: TrackingState;
}

export type MatchReason = 'bad_isin' | 'foreign' | 'partly_paid' | 'bond' | 'not_listed' | 'name_only';

export interface MatchedRow {
  row: number;
  /** `choose`: the person has to confirm which candidate it is. */
  status: 'matched' | 'choose' | 'unmatched';
  reason: MatchReason | null;
  /** The first candidate, and only it, has exactly the words of the name asked for. */
  exact: boolean;
  candidates: MatchCandidate[];
}

export interface MatchResponse {
  /** The day the instrument lists were loaded. */
  lists_date: string | null;
  rows: MatchedRow[];
}

// POST /api/me/holdings/track
export interface TrackResult {
  key: string;
  status: TrackingState;
  /** A new request was filed for it. */
  created: boolean;
}

export interface HoldingInput {
  key: string;
  quantity: number;
  cost: number | null;
}

// GET and PUT /api/me/state/{key}
export interface StateRecord {
  key: string;
  value: unknown;
  /** 0 and a null value when nothing has been saved. */
  version: number;
}

export interface StateWriteBody {
  value: unknown;
  /** The version the client last read. */
  version: number;
}

export interface StateWriteOk {
  key: string;
  version: number;
}

// Chat sessions and the streamed turn (/api/chat/...)
export type ChatContext = { kind: 'stock'; symbol: string } | { kind: 'watchlist' } | { kind: 'funds' };

export interface ChatSession {
  id: string;
  title: string;
  market?: 'in' | 'us';
  context: ChatContext | null;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface ChatStep {
  id: string;
  tool: string;
  label: string;
  state: 'running' | 'done' | 'failed';
  source: string | null;
  as_of: string | null;
}

export interface SourceRef {
  table: string;
  as_of: string | null;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  status: 'complete' | 'stopped' | 'failed';
  steps: ChatStep[];
  sources: SourceRef[];
  context: ChatContext | null;
  cross_country?: boolean;
  /** Optional next-question suggestions saved with a complete answer. Absent on older servers. */
  suggestions?: string[];
  created_at: string;
  elapsed_ms: number | null;
}

export interface ChatSessionsResponse {
  sessions: ChatSession[];
  next_cursor: string | null;
}

export interface ChatSessionDetail {
  session: ChatSession;
  messages: ChatMessage[];
}

export interface ChatStatus {
  provider: string;
  model: string;
  available: boolean;
  loaded: boolean;
}

export type ChatEvent =
  | { event: 'accepted'; data: { user_message: ChatMessage; assistant_message_id: string } }
  | { event: 'status'; data: { phase: 'queued'; ahead: number } | { phase: 'loading_model' | 'thinking' | 'writing' } }
  | { event: 'step'; data: ChatStep }
  | { event: 'reasoning'; data: { text: string } }
  | { event: 'token'; data: { text: string } }
  /** Replaces all text so far: the model's answer was refused and is written again. */
  | { event: 'rewrite'; data: { text: string } }
  | { event: 'title'; data: { title: string } }
  | { event: 'done'; data: { message: ChatMessage } }
  | { event: 'error'; data: { code: 'model_unavailable' | 'timeout' | 'internal'; message: string; partial: ChatMessage | null } };
