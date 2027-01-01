// Builds one stock's series, then its row, detail and history from that series.

import type { NewsItem, SentimentDay, StockBar, StockDetail, StockModel, StockRow, StockScoresResponse } from '../contract';
import { sampleFundamentals } from './companyFinancials';
import { shiftMonths } from '../../lib/isoDate';
import { addDays, SAMPLE_AS_OF } from './dates';
import { addToDay, average, NEWS_DAYS, type DayStat } from './news';
import { clamp, gaussian, mean, r2, rngFor, round, sum, walk } from './rng';
import { diff, previousReturn, windowReturn } from './returns';
import { summariseSampleScores } from './scores';
import { atr14, ema, rsi14, sma, volatility20 } from './technicals';
import { SAMPLE_SOURCE, SPARK_LEN, type Series, type StockData, type StockSeries } from './types';
import { SAMPLE_EDGE, type UniverseStock } from './universe';

const DELIVERY_SPIKE_RATIO = 1.5;

export function buildSeries(seed: number, info: UniverseStock, dates: string[], niftyLog: number[]): StockSeries {
  const rand = rngFor(seed, `stock:${info.symbol}`);
  const n = dates.length;
  const market = niftyLog.slice(-n);
  const beta = 0.6 + rand() * 0.9;
  const idio = 0.008 + rand() * 0.01;
  const drift = (rand() - 0.35) * 0.0006;
  const endPrice = Math.exp(Math.log(100) + rand() * Math.log(50));
  const close: Series = walk(
    market.map((m) => drift + beta * m + idio * gaussian(rand)),
    endPrice,
    2,
  );
  const prev = (i: number) => close[i - 1] as number;
  const open: Series = close.map((c, i) => (i === 0 ? c : r2(prev(i) * (1 + 0.003 * gaussian(rand)))));
  const high: Series = close.map((c, i) =>
    r2(Math.max(open[i] as number, c as number) * (1 + Math.abs(gaussian(rand)) * 0.006)),
  );
  const low: Series = close.map((c, i) =>
    r2(Math.min(open[i] as number, c as number) * (1 - Math.abs(gaussian(rand)) * 0.006)),
  );
  const baseVolume = Math.exp(Math.log(2e5) + rand() * Math.log(100));
  const volume: Series = close.map(() => Math.round(baseVolume * Math.exp(0.35 * gaussian(rand))));

  const hasDelivery = info.symbol !== SAMPLE_EDGE.noDelivery;
  const baseDelivery = 28 + rand() * 32;
  const forceSpike = rand() < 0.16;
  const delivery: Series = close.map((_, i) => {
    let pct = clamp(baseDelivery + 6 * gaussian(rand), 8, 92);
    if (rand() < 0.04) pct *= 1.6 + rand() * 0.6;
    if (i === n - 1 && forceSpike) pct = baseDelivery * 2;
    return hasDelivery ? r2(Math.min(pct, 95)) : null;
  });

  // The latest session of the null-close stock has no prices, volume or delivery at all.
  if (info.symbol === SAMPLE_EDGE.nullClose) {
    for (const s of [close, open, high, low, volume, delivery]) s[n - 1] = null;
  }

  const deliveryAvg20: Series = delivery.map((_, i) => {
    const window = delivery.slice(Math.max(0, i - 19), i + 1);
    return i < 19 || window.some((x) => x === null) ? null : mean(window as number[]);
  });
  const spike = delivery.map((d, i) => {
    const avg = deliveryAvg20[i];
    return d !== null && avg !== null && d / avg >= DELIVERY_SPIKE_RATIO;
  });

  const retByDate = new Map<string, number>();
  for (let i = 1; i < n; i++) {
    const [c, p] = [close[i], close[i - 1]];
    if (c !== null && p !== null) retByDate.set(dates[i], (c / p - 1) * 100);
  }
  return { info, dates, close, open, high, low, volume, delivery, deliveryAvg20, spike, retByDate };
}

function buildModel(seed: number, symbol: string, close: number, lastDate: string, trainEnd: string): StockModel | null {
  const rand = rngFor(seed, `model:${symbol}`);
  if (rand() < 0.06) return null;
  const beats = rand() < 0.42;
  const predicted = r2((rand() * 2 - 1) * 2) || 0.01;
  const accuracy = beats ? 54 + rand() * 10 : 46 + rand() * 5;
  const baselineAccuracy = beats ? 47 + rand() * 5 : 50 + rand() * 5;
  const mae = beats ? 0.8 + rand() * 0.6 : 1.1 + rand() * 0.6;
  const baselineMae = beats ? mae + 0.08 + rand() * 0.2 : mae - (0.04 + rand() * 0.15);
  return {
    as_of_date: lastDate,
    predicted_return_pct: predicted,
    implied_close: r2(close * (1 + predicted / 100)),
    baseline_return_pct: 0,
    beats_baseline: beats,
    test_direction_accuracy_pct: r2(accuracy),
    baseline_direction_accuracy_pct: r2(baselineAccuracy),
    test_mae_return_pct: r2(mae),
    baseline_mae_return_pct: r2(baselineMae),
    model_version: 'sample-v1',
    horizon: '1d',
    train_end_date: rand() < 0.17 ? null : trainEnd,
  };
}

export function buildStock(
  seed: number,
  s: StockSeries,
  news: NewsItem[],
  niftyDates: string[],
  niftyClose: Series,
  scores: StockScoresResponse,
): StockData {
  const { info, dates } = s;
  const last = dates.length - 1;
  const lastDate = dates[last];

  const byDay = new Map<string, DayStat>();
  for (const a of news) {
    if (a.symbols.includes(info.symbol)) addToDay(byDay, a.published_at_ist.slice(0, 10), a);
  }
  const newsStart = addDays(SAMPLE_AS_OF, -(NEWS_DAYS - 1));

  const bars: StockBar[] = dates.map((date, i) => {
    const day = byDay.get(date);
    return {
      date,
      open: s.open[i],
      high: s.high[i],
      low: s.low[i],
      close: s.close[i],
      volume: s.volume[i],
      delivery_pct: s.delivery[i],
      delivery_spike: s.spike[i],
      avg_sentiment: day ? average(day) : null,
      // Before the news window there is no data (null); inside it, a quiet day is a real zero.
      news_count: date >= newsStart ? (day?.count ?? 0) : null,
    };
  });

  const close = s.close[last];
  const prevClose = s.close[last - 1];
  const ret1d = previousReturn(s.close);
  const ret1m = windowReturn(dates, s.close, { months: 1 });
  const excess1d = diff(ret1d, previousReturn(niftyClose));
  const excess1m = diff(ret1m, windowReturn(niftyDates, niftyClose, { months: 1 }));

  // 52-week range over the calendar year ending at the latest session.
  const yearStart = shiftMonths(lastDate, -12);
  let week52High: number | null = null;
  let week52Low: number | null = null;
  for (let i = 0; i <= last; i++) {
    const [h, l] = [s.high[i], s.low[i]];
    if (dates[i] < yearStart || h === null || l === null) continue;
    week52High = Math.max(week52High ?? h, h);
    week52Low = Math.min(week52Low ?? l, l);
  }
  const pos52w =
    close !== null && week52High !== null && week52Low !== null && week52High > week52Low
      ? round((close - week52Low) / (week52High - week52Low), 3)
      : null;

  // Technicals run over the full close series, so they are all null when the latest close is missing.
  const closes = close === null ? null : (s.close as number[]);
  const slow = closes ? ema(closes, 26) : null;
  const macdLine = closes && slow ? ema(closes, 12).map((x, i) => x - slow[i]) : null;
  const signalLine = macdLine ? ema(macdLine, 9) : null;
  const sma200 = closes ? sma(closes, 200) : null;
  const technicals = {
    rsi_14: closes ? rsi14(closes) : null,
    macd: macdLine ? r2(macdLine[last]) : null,
    macd_signal: signalLine ? r2(signalLine[last]) : null,
    macd_hist: macdLine && signalLine ? r2(macdLine[last] - signalLine[last]) : null,
    sma_20: closes ? sma(closes, 20) : null,
    sma_50: closes ? sma(closes, 50) : null,
    sma_200: sma200,
    atr_14: closes ? atr14(s.high as number[], s.low as number[], closes) : null,
    volatility_20d_pct: closes ? volatility20(closes) : null,
  };

  // Sentiment: the last 7 dates that have articles, oldest first. sentiment_7d sums exactly those days,
  // so the row and the detail chart never disagree.
  const days = [...byDay.keys()].sort().slice(-7);
  const sentimentDaily: SentimentDay[] = days.map((date) => {
    const d = byDay.get(date) as DayStat;
    return { date, bullish: d.bullish, bearish: d.bearish, neutral: d.neutral, avg: average(d) };
  });
  const stats = days.map((date) => byDay.get(date) as DayStat);
  const sentiment7d = {
    bullish: sum(stats.map((d) => d.bullish)),
    bearish: sum(stats.map((d) => d.bearish)),
    neutral: sum(stats.map((d) => d.neutral)),
    avg: average({ sum: sum(stats.map((d) => d.sum)), scored: sum(stats.map((d) => d.scored)) }),
  };

  const model = close === null ? null : buildModel(seed, info.symbol, close, lastDate, dates[last - 60]);

  // Fundamentals are anchored to the last known close, so P/E and market cap agree with the price.
  const fr = rngFor(seed, `fundamentals:${info.symbol}`);
  const refClose = [...s.close].reverse().find((x) => x !== null) as number;
  const pe = r2(8 + fr() * 40);
  const marketCap = Math.round(refClose * (2e8 + fr() * 9.8e9));
  const margin = r2(3 + fr() * 32);
  const revenue = Math.round(marketCap / (0.8 + fr() * 7));
  const fundamentals = sampleFundamentals(seed, info.symbol, refClose, {
    pe,
    pb: r2(0.8 + fr() * 9),
    marketCap,
    margin,
    revenue,
    debtToEquity: r2(0.05 + fr() * 2),
    dividendYield: r2(0.1 + fr() * 3.4),
  });

  const avg20 = s.deliveryAvg20[last];
  const deliveryPct = s.delivery[last];
  const row: StockRow = {
    symbol: info.symbol,
    ticker: `${info.symbol}.NS`,
    name: info.name,
    date: close === null ? null : lastDate,
    close,
    change: close !== null && prevClose !== null ? r2(close - prevClose) : null,
    ret_1d_pct: ret1d,
    ret_1w_pct: windowReturn(dates, s.close, { days: 7 }),
    ret_1m_pct: ret1m,
    ret_1y_pct: windowReturn(dates, s.close, { months: 12 }),
    excess_1d_pts: excess1d,
    excess_1m_pts: excess1m,
    rsi_14: technicals.rsi_14,
    delivery_pct: deliveryPct,
    delivery_avg_20_pct: avg20 === null ? null : r2(avg20),
    delivery_spike: s.spike[last],
    sentiment_7d: sentiment7d,
    model: model
      ? {
          predicted_return_pct: model.predicted_return_pct,
          implied_close: model.implied_close,
          beats_baseline: model.beats_baseline,
        }
      : null,
    pe,
    market_cap: marketCap,
    volatility_20d_pct: technicals.volatility_20d_pct,
    pos_52w: pos52w,
    above_sma_200: close !== null && sma200 !== null ? close > sma200 : null,
    ...summariseSampleScores(scores),
    spark_30: s.close.slice(-SPARK_LEN),
  };

  const volume = s.volume[last];
  const detail: StockDetail = {
    as_of: SAMPLE_AS_OF,
    source: SAMPLE_SOURCE,
    symbol: info.symbol,
    ticker: row.ticker,
    name: info.name,
    quote: {
      date: row.date,
      close,
      change: row.change,
      change_pct: ret1d,
      excess_1d_pts: excess1d,
      prev_close: close === null ? null : prevClose,
      open: s.open[last],
      high: s.high[last],
      low: s.low[last],
      volume,
      delivery_qty: volume !== null && deliveryPct !== null ? Math.round((volume * deliveryPct) / 100) : null,
      delivery_pct: deliveryPct,
      delivery_avg_20_pct: row.delivery_avg_20_pct,
      delivery_spike: row.delivery_spike,
      week_52_high: week52High,
      week_52_low: week52Low,
      pos_52w: pos52w,
    },
    technicals,
    model,
    fundamentals,
    sentiment_daily: sentimentDaily,
  };

  return {
    row,
    detail,
    history: { as_of: SAMPLE_AS_OF, source: SAMPLE_SOURCE, symbol: info.symbol, bars },
    scores,
    lastSessionNews: byDay.get(SAMPLE_AS_OF)?.count ?? 0,
  };
}
