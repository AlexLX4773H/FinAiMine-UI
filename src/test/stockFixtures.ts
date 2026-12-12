// A stock detail with every figure present, for the tests of the stock page. Tests override what they care about.
import type { StockDetail, StockModel, StockQuote } from '../data/contract';

export const QUOTE: StockQuote = {
  date: '2026-12-09',
  close: 2941.1,
  change: 36.05,
  change_pct: 1.24,
  excess_1d_pts: 0.82,
  prev_close: 2905.05,
  open: 2910,
  high: 2948.5,
  low: 2902.1,
  volume: 12_400_000,
  delivery_qty: 7_588_800,
  delivery_pct: 61.2,
  delivery_avg_20_pct: 41,
  delivery_spike: true,
  week_52_high: 3217.6,
  week_52_low: 2220.3,
  pos_52w: 0.72,
};

export const MODEL: StockModel = {
  as_of_date: '2026-12-09',
  predicted_return_pct: 0.64,
  implied_close: 2959.93,
  baseline_return_pct: 0,
  beats_baseline: true,
  test_direction_accuracy_pct: 57.4,
  baseline_direction_accuracy_pct: 50.1,
  test_mae_return_pct: 1.1,
  baseline_mae_return_pct: 1.3,
  model_version: 'v14',
  horizon: '1d',
  train_end_date: '2026-11-30',
};

export function detail(over: Partial<StockDetail> = {}): StockDetail {
  return {
    as_of: '2026-12-09',
    source: 'test',
    symbol: 'RELIANCE',
    ticker: 'RELIANCE.NS',
    name: 'Reliance Industries',
    quote: QUOTE,
    technicals: {
      rsi_14: 64.8,
      macd: 12.4,
      macd_signal: 10.1,
      macd_hist: 2.3,
      sma_20: 2890,
      sma_50: 2861.4,
      sma_200: 3000,
      atr_14: 41.2,
      volatility_20d_pct: 22.4,
    },
    model: MODEL,
    fundamentals: {
      period: 'FY2026',
      pe: 24.1,
      pb: 2.3,
      eps: 122,
      market_cap: 1_990_000_000_000,
      dividend_yield_pct: 0.4,
      profit_margin_pct: 8.1,
      debt_to_equity: 0.4,
      revenue: 9_000_000_000_000,
      net_income: 700_000_000_000,
    },
    sentiment_daily: [
      { date: '2026-12-07', bullish: 3, bearish: 1, neutral: 2, avg: 0.21 },
      { date: '2026-12-08', bullish: 1, bearish: 2, neutral: 2, avg: -0.1 },
      { date: '2026-12-09', bullish: 4, bearish: 0, neutral: 1, avg: 0.34 },
    ],
    ...over,
  };
}
