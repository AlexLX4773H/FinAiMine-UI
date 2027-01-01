// Deterministic synthetic US market world for sample mode (20 S&P 500 stocks, USD, America/New_York).
// Kept separate from world.ts so India's sample output stays byte-for-byte identical for every seed.

import type {
  DateRange,
  FinancialPerformanceResponse,
  FinancialPeriod,
  IndexBar,
  IntradayBar,
  IntradaySessions,
  MarketOverview,
  NewsItem,
  NewsQuery,
  NewsResponse,
  PredictionBoard,
  PredictionBoardModel,
  PredictionHorizonId,
  PredictionLatest,
  PredictionLatestGuess,
  PredictionReason,
  PredictionResult,
  PredictionScore,
  PredictionStockGuess,
  PredictionStockHistory,
  SearchResponse,
  SearchResult,
  SentimentDay,
  SentimentLabel,
  StockBar,
  StockDetail,
  StockFundamentals,
  StockIntraday,
  StockModel,
  StockRow,
  StockScoresResponse,
  TopEstimate,
  UsShareholdingResponse,
} from '../contract';
import { NotFoundError } from '../errors';
import { addDays, addMonths, SAMPLE_AS_OF, sessionDates, toMs } from './dates';
import { addToDay, average, dailyCounts, mostCovered, NEWS_DAYS, type DayStat } from './news';
import { buildSampleForecasts, SAMPLE_HORIZONS } from './predictions';
import { diff, previousReturn, returnsMap, windowReturn } from './returns';
import { byText, clamp, gaussian, median, pick, r2, rngFor, round, sum, walk } from './rng';
import { buildSampleScoresMap, summariseSampleScores, usScoreTargets } from './scores';
import { sha1 } from './sha1';
import { atr14, ema, rsi14, sma, volatility20 } from './technicals';
import { SAMPLE_SOURCE, SPARK_LEN, type Rand, type Series } from './types';
import { SAMPLE_US_NEWS_SOURCES, usSampleUniverse, type UsUniverseStock } from './usUniverse';
import { inRange } from './world';

const SP500_SESSIONS = 1565;
const STOCK_SESSIONS = 780;
const US_BARS_PER_SESSION = 78; // 09:30 to 15:55 ET, 5-minute bars

const nyOffsetFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  timeZoneName: 'longOffset',
});

/** Returns New York's UTC offset (`-05:00` or `-04:00`) for a YYYY-MM-DD session date. */
export function newYorkOffset(dateIso: string): string {
  const probe = new Date(toMs(dateIso) + 17 * 3600_000); // 17:00 UTC is noon EST / 1pm EDT
  const part = nyOffsetFmt.formatToParts(probe).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT-05:00';
  const match = /GMT([+-]\d{2}:\d{2})/.exec(part);
  return match ? match[1] : '-05:00';
}

function nyOpenUtcOffsetSec(dateIso: string): number {
  const offset = newYorkOffset(dateIso);
  // EST (-05:00): 09:30 ET = 14:30 UTC; EDT (-04:00): 09:30 ET = 13:30 UTC
  const hoursBehindUtc = offset === '-04:00' ? 4 : 5;
  return (9 + hoursBehindUtc) * 3600 + 30 * 60;
}

const HEADLINES: Record<SentimentLabel, readonly string[]> = {
  bullish: [
    '{n} advances on steady Wall Street demand',
    '{n} rallies with the broader S&P 500',
    '{n} climbs as buyers step in',
    '{n} gains on firm session volume',
    '{n} finishes higher in upbeat US trading',
  ],
  bearish: [
    '{n} slips as sector peers retreat',
    '{n} eases amid broader market softness',
    '{n} pulls back on profit-taking',
    '{n} dips in a quiet US session',
    '{n} drifts lower on light volume',
  ],
  neutral: [
    '{n} holds steady in range-bound trading',
    '{n} finishes flat ahead of macro releases',
    '{n} moves in a narrow intraday band',
    '{n} sees mixed trading through the close',
    '{n} ends little changed',
  ],
};

const SNIPPET_OPENERS = [
  'This is a synthetic US sample article generated for demonstration only.',
  'Sample text standing in for a US market news story about this company.',
  'Placeholder copy written so lists, cards and truncation behave like real news.',
];
const SNIPPET_BODY =
  ' It says nothing about the real company or the real market, and every figure it implies is made up. ' +
  'It is long enough to be cut on a word boundary, the way a real article body would be shortened for a card.';

function snippetFrom(raw: string): string {
  if (raw.length <= 200) return raw;
  const cut = raw.slice(0, 199);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s.,;:]+$/, '')}…`;
}

function labelOf(compound: number | null): SentimentLabel | null {
  if (compound === null) return null;
  return compound >= 0.05 ? 'bullish' : compound <= -0.05 ? 'bearish' : 'neutral';
}

function makeUsArticle(
  rand: Rand,
  date: string,
  symbols: string[],
  headline: string,
  url: string,
  compound: number | null,
): NewsItem {
  const hh = String(8 + Math.floor(rand() * 11)).padStart(2, '0');
  const mm = String(Math.floor(rand() * 60)).padStart(2, '0');
  const ss = String(Math.floor(rand() * 60)).padStart(2, '0');
  return {
    id: sha1(url),
    published_at_ist: `${date}T${hh}:${mm}:${ss}${newYorkOffset(date)}`,
    source: pick(rand, SAMPLE_US_NEWS_SOURCES),
    headline,
    url,
    snippet: snippetFrom(pick(rand, SNIPPET_OPENERS) + SNIPPET_BODY),
    symbols,
    sentiment_label: labelOf(compound),
    sentiment_compound: compound,
  };
}

const newsOrder = (a: NewsItem, b: NewsItem) =>
  a.published_at_ist < b.published_at_ist ? 1 : a.published_at_ist > b.published_at_ist ? -1 : byText(a.id, b.id);

interface UsStockSeries {
  info: UsUniverseStock;
  dates: string[];
  close: Series;
  open: Series;
  high: Series;
  low: Series;
  volume: Series;
  retByDate: Map<string, number>;
}

export interface UsStockData {
  info: UsUniverseStock;
  row: StockRow;
  detail: StockDetail;
  history: { as_of: string; source: string; symbol: string; bars: StockBar[] };
  scores: StockScoresResponse;
  lastSessionNews: number;
}

export interface UsWorld {
  indexBars: IndexBar[];
  stocks: UsStockData[];
  stockBySymbol: Map<string, UsStockData>;
  news: NewsItem[];
}

function buildUsSeries(seed: number, info: UsUniverseStock, dates: string[], indexLog: number[]): UsStockSeries {
  const rand = rngFor(seed, `us:stock:${info.symbol}`);
  const n = dates.length;
  const market = indexLog.slice(-n);
  const beta = 0.65 + rand() * 0.9;
  const idio = 0.008 + rand() * 0.011;
  const drift = (rand() - 0.35) * 0.0005;
  const close: Series = walk(
    market.map((m) => drift + beta * m + idio * gaussian(rand)),
    info.basePrice,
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
  const baseVolume = Math.exp(Math.log(3e6) + rand() * Math.log(25));
  const volume: Series = close.map(() => Math.round(baseVolume * Math.exp(0.3 * gaussian(rand))));
  const retByDate = new Map<string, number>();
  for (let i = 1; i < n; i++) {
    const [c, p] = [close[i], close[i - 1]];
    if (c !== null && p !== null) retByDate.set(dates[i], (c / p - 1) * 100);
  }
  return { info, dates, close, open, high, low, volume, retByDate };
}

function buildUsModel(seed: number, symbol: string, close: number, lastDate: string, trainEnd: string): StockModel | null {
  const rand = rngFor(seed, `us:model:${symbol}`);
  if (rand() < 0.05) return null;
  const beats = rand() < 0.45;
  const predicted = r2((rand() * 2 - 1) * 2) || 0.01;
  const accuracy = beats ? 54 + rand() * 10 : 46 + rand() * 5;
  const baselineAccuracy = beats ? 47 + rand() * 5 : 50 + rand() * 5;
  const mae = beats ? 0.75 + rand() * 0.5 : 1.05 + rand() * 0.5;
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
    model_version: 'sample-us-v1',
    horizon: '1d',
    train_end_date: trainEnd,
  };
}

function buildUsNews(seed: number, stocks: UsStockSeries[]): NewsItem[] {
  const items: NewsItem[] = [];
  for (const s of stocks) {
    // Extra synthetic ZZ* stocks (503-stock sample switch) get sparse recent news so world build stays fast.
    if (s.info.synthetic) {
      if (Number(s.info.symbol.slice(2)) % 10 !== 0) continue;
      const rand = rngFor(seed, `us:news:${s.info.symbol}`);
      const slug = s.info.symbol.toLowerCase();
      for (let k = 0; k < 2; k++) {
        const date = addDays(SAMPLE_AS_OF, -k);
        const dayRet = s.retByDate.get(date) ?? 0;
        if (rand() < 0.5) continue;
        const compound = round(clamp(dayRet / 3 + 0.3 * gaussian(rand), -0.95, 0.95), 3);
        const headline = pick(rand, HEADLINES[labelOf(compound) ?? 'neutral']).replace('{n}', s.info.name);
        const url = `https://sample.finaimine.test/us/news/${slug}-${date}-1`;
        items.push(makeUsArticle(rand, date, [s.info.symbol], headline, url, compound));
      }
      continue;
    }
    const rand = rngFor(seed, `us:news:${s.info.symbol}`);
    const slug = s.info.symbol.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    for (let k = 0; k < NEWS_DAYS; k++) {
      const date = addDays(SAMPLE_AS_OF, -k);
      const dayRet = s.retByDate.get(date) ?? 0;
      const r = rand();
      const count = r < 0.35 ? 0 : r < 0.8 ? 1 : 2;
      for (let j = 0; j < count; j++) {
        const compound = rand() < 0.06 ? null : round(clamp(dayRet / 3 + 0.3 * gaussian(rand), -0.95, 0.95), 3);
        const headline = pick(rand, HEADLINES[labelOf(compound) ?? 'neutral']).replace('{n}', s.info.name);
        const url = `https://sample.finaimine.test/us/news/${slug}-${date}-${j + 1}`;
        items.push(makeUsArticle(rand, date, [s.info.symbol], headline, url, compound));
      }
    }
  }
  return items.sort(newsOrder);
}

export function buildUsWorld(seed: number, targetCount?: number): UsWorld {
  const allDates = sessionDates(SP500_SESSIONS);
  const ir = rngFor(seed, 'us:sp500');
  const indexLog = allDates.map(() => 0.0003 + 0.0085 * (ir() < 0.03 ? 2.2 : 1) * gaussian(ir));
  const indexClose = walk(indexLog, 5850 + ir() * 350, 2);

  const stockDates = allDates.slice(-STOCK_SESSIONS);
  const universe = usSampleUniverse(targetCount);
  const series = universe.map((info) => buildUsSeries(seed, info, stockDates, indexLog));
  const scoresBySymbol = buildSampleScoresMap(seed, 'us', usScoreTargets(universe));
  const news = buildUsNews(seed, series);

  const stocks: UsStockData[] = series
    .map((s) => {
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
          delivery_pct: null,
          delivery_spike: false,
          avg_sentiment: day ? average(day) : null,
          news_count: date >= newsStart ? (day?.count ?? 0) : null,
        };
      });

      const close = s.close[last] as number;
      const prevClose = s.close[last - 1] as number;
      const ret1d = previousReturn(s.close);
      const ret1m = windowReturn(dates, s.close, { months: 1 });
      const excess1d = diff(ret1d, previousReturn(indexClose));
      const excess1m = diff(ret1m, windowReturn(allDates, indexClose, { months: 1 }));

      const yearStart = addMonths(lastDate, -12);
      let week52High: number | null = null;
      let week52Low: number | null = null;
      for (let i = 0; i <= last; i++) {
        const [h, l] = [s.high[i], s.low[i]];
        if (dates[i] < yearStart || h === null || l === null) continue;
        week52High = Math.max(week52High ?? h, h);
        week52Low = Math.min(week52Low ?? l, l);
      }
      const pos52w =
        week52High !== null && week52Low !== null && week52High > week52Low
          ? round((close - week52Low) / (week52High - week52Low), 3)
          : null;

      const closes = s.close as number[];
      const slow = ema(closes, 26);
      const macdLine = ema(closes, 12).map((x, i) => x - slow[i]);
      const signalLine = ema(macdLine, 9);
      const sma200 = sma(closes, 200);
      const technicals = {
        rsi_14: rsi14(closes),
        macd: r2(macdLine[last]),
        macd_signal: r2(signalLine[last]),
        macd_hist: r2(macdLine[last] - signalLine[last]),
        sma_20: sma(closes, 20),
        sma_50: sma(closes, 50),
        sma_200: sma200,
        atr_14: atr14(s.high as number[], s.low as number[], closes),
        volatility_20d_pct: volatility20(closes),
      };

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

      const model = buildUsModel(seed, info.symbol, close, lastDate, dates[last - 60]);
      const fr = rngFor(seed, `us:fund:${info.symbol}`);
      const rawPe = r2(12 + fr() * 34);
      const pb = r2(1.5 + fr() * 14);
      const rawMarketCap = Math.round(close * info.sharesOutstanding);
      const pe = info.missingPe ? null : rawPe;
      const marketCap = info.missingMarketCap ? null : rawMarketCap;
      const margin = r2(6 + fr() * 30);
      const revenue = Math.round(rawMarketCap / (1.5 + fr() * 7));
      const eps = r2(close / rawPe);
      const bookValue = r2(close / pb);
      const fundamentals: StockFundamentals = {
        period: '2026-09-30',
        pe,
        pb,
        eps,
        market_cap: marketCap,
        dividend_yield_pct: r2(fr() * 3.2),
        profit_margin_pct: margin,
        debt_to_equity: info.sector === 'Financials' ? null : r2(0.1 + fr() * 1.8),
        revenue,
        net_income: Math.round((revenue * margin) / 100),
        scope: 'consolidated',
        price_as_of: SAMPLE_AS_OF,
        ttm_end: '2026-09-30',
        balance_as_of: '2026-09-30',
        profile_as_of: SAMPLE_AS_OF,
        sector: info.sector,
        industry: info.industry,
        sector_pe: info.sectorPe,
        roe_pct: r2((eps / bookValue) * 100),
        book_value: bookValue,
        face_value: null,
        issued_shares: Math.round(info.sharesOutstanding),
        metric_sources: { revenue: 'SEC', net_income: 'SEC', eps: 'SEC', market_cap: 'yahoo' },
      };

      const row: StockRow = {
        symbol: info.symbol,
        ticker: info.symbol,
        name: info.name,
        date: lastDate,
        close,
        change: r2(close - prevClose),
        ret_1d_pct: ret1d,
        ret_1w_pct: windowReturn(dates, s.close, { days: 7 }),
        ret_1m_pct: ret1m,
        ret_1y_pct: info.missingTech ? null : windowReturn(dates, s.close, { months: 12 }),
        excess_1d_pts: excess1d,
        excess_1m_pts: excess1m,
        rsi_14: info.missingTech ? null : technicals.rsi_14,
        delivery_pct: null,
        delivery_avg_20_pct: null,
        delivery_spike: false,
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
        volatility_20d_pct: info.missingTech ? null : technicals.volatility_20d_pct,
        pos_52w: info.missingTech ? null : pos52w,
        above_sma_200: sma200 !== null ? close > sma200 : null,
        ...summariseSampleScores(scoresBySymbol.get(info.symbol)),
        spark_30: s.close.slice(-SPARK_LEN),
      };

      const detail: StockDetail = {
        as_of: SAMPLE_AS_OF,
        source: SAMPLE_SOURCE,
        symbol: info.symbol,
        ticker: info.symbol,
        name: info.name,
        quote: {
          date: lastDate,
          close,
          change: row.change,
          change_pct: ret1d,
          excess_1d_pts: excess1d,
          prev_close: prevClose,
          open: s.open[last],
          high: s.high[last],
          low: s.low[last],
          volume: s.volume[last],
          delivery_qty: null,
          delivery_pct: null,
          delivery_avg_20_pct: null,
          delivery_spike: false,
          week_52_high: week52High,
          week_52_low: week52Low,
          pos_52w: pos52w,
        },
        technicals,
        model,
        forecasts: buildSampleForecasts(seed, `us:${info.symbol}`, close),
        fundamentals,
        sentiment_daily: sentimentDaily,
      };

      return {
        info,
        row,
        detail,
        history: { as_of: SAMPLE_AS_OF, source: SAMPLE_SOURCE, symbol: info.symbol, bars },
        scores: scoresBySymbol.get(info.symbol)!,
        lastSessionNews: byDay.get(SAMPLE_AS_OF)?.count ?? 0,
      };
    })
    .sort((a, b) => byText(a.row.symbol, b.row.symbol));

  return {
    indexBars: allDates.map((date, i) => ({ date, close: indexClose[i] })),
    stocks,
    stockBySymbol: new Map(stocks.map((s) => [s.row.symbol, s])),
    news,
  };
}

export function usOverview(world: UsWorld): MarketOverview {
  const rows = world.stocks.map((s) => s.row);
  const bars = world.indexBars;
  const closes = bars.map((b) => b.close);
  const last = bars[bars.length - 1];
  const sessionNews = world.news.filter((a) => a.published_at_ist.startsWith(SAMPLE_AS_OF));
  const ret = (r: StockRow) => r.ret_1d_pct as number;
  const estimates = world.stocks.flatMap((s) => (s.detail.model ? [{ row: s.row, model: s.detail.model }] : []));
  const beating = estimates.filter((x) => x.model.beats_baseline);
  const toTop = (x: { row: StockRow; model: StockModel }): TopEstimate => ({
    symbol: x.row.symbol,
    name: x.row.name,
    predicted_return_pct: x.model.predicted_return_pct,
    implied_close: x.model.implied_close,
  });

  const nifty = {
    close: last.close,
    change: diff(last.close, bars[bars.length - 2].close),
    change_pct: previousReturn(closes),
    date: last.date,
    bars_1y: bars.filter((b) => b.date >= addMonths(last.date, -12)),
  };

  return {
    as_of: SAMPLE_AS_OF,
    source: SAMPLE_SOURCE,
    nifty,
    indexes: [{ id: 'sp500', name: 'S&P 500', ...nifty }],
    breadth: {
      up: rows.filter((r) => (r.ret_1d_pct ?? 0) > 0).length,
      down: rows.filter((r) => (r.ret_1d_pct ?? 0) < 0).length,
      unchanged: rows.filter((r) => r.ret_1d_pct === 0).length,
      missing: rows.filter((r) => r.ret_1d_pct === null).length,
      delivery_spikes: 0,
    },
    movers: {
      gainers: rows.filter((r) => r.ret_1d_pct !== null && ret(r) > 0).sort((a, b) => ret(b) - ret(a)).slice(0, 10),
      losers: rows.filter((r) => r.ret_1d_pct !== null && ret(r) < 0).sort((a, b) => ret(a) - ret(b)).slice(0, 10),
      delivery_spikes: [],
      most_news: world.stocks
        .filter((s) => s.lastSessionNews > 0)
        .sort((a, b) => b.lastSessionNews - a.lastSessionNews || byText(a.row.symbol, b.row.symbol))
        .slice(0, 10)
        .map((s) => s.row),
    },
    map: world.stocks.map((s) => ({
      symbol: s.row.symbol,
      name: s.row.name,
      market_cap: s.row.market_cap,
      ret_1d_pct: s.row.ret_1d_pct,
      returns_pct: returnsMap(
        s.history.bars.map((b) => b.date),
        s.history.bars.map((b) => b.close),
      ),
      maps: ['sp500'],
    })),
    sentiment: {
      last_session: {
        bullish: sessionNews.filter((a) => a.sentiment_label === 'bullish').length,
        bearish: sessionNews.filter((a) => a.sentiment_label === 'bearish').length,
        neutral: sessionNews.filter((a) => a.sentiment_label === 'neutral').length,
      },
      daily_14: dailyCounts(world.news, SAMPLE_AS_OF, 14),
      most_covered: mostCovered(sessionNews, 5),
    },
    model: {
      as_of_date: SAMPLE_AS_OF,
      rows_total: estimates.length,
      rows_beating: beating.length,
      test_direction_accuracy_pct: median(estimates.map((x) => x.model.test_direction_accuracy_pct as number)),
      baseline_direction_accuracy_pct: median(estimates.map((x) => x.model.baseline_direction_accuracy_pct as number)),
      top_up: estimates.filter((x) => x.model.predicted_return_pct > 0).sort((a, b) => b.model.predicted_return_pct - a.model.predicted_return_pct).slice(0, 5).map(toTop),
      top_down: estimates.filter((x) => x.model.predicted_return_pct < 0).sort((a, b) => a.model.predicted_return_pct - b.model.predicted_return_pct).slice(0, 5).map(toTop),
    },
  };
}

export function usIntraday(seed: number, world: UsWorld, symbol: string, sessions: IntradaySessions): StockIntraday {
  const stock = world.stockBySymbol.get(symbol.toUpperCase());
  if (!stock) throw new NotFoundError(`FinAiMine doesn't track ${symbol}.`);

  const dailyBars = stock.history.bars.slice(-sessions);
  const prevBar = stock.history.bars[stock.history.bars.length - sessions - 1];
  const prevClose = prevBar?.close ?? stock.detail.quote.prev_close ?? null;
  const rand = rngFor(seed, `us:intraday:${stock.row.symbol}`);
  const bars: IntradayBar[] = [];

  for (const day of dailyBars) {
    if (day.open === null || day.close === null) continue;
    const dayStartSec = Math.floor(toMs(day.date) / 1000) + nyOpenUtcOffsetSec(day.date);
    let price = day.open;
    const totalVol = day.volume ?? 1_000_000;
    const drift = (day.close - day.open) / US_BARS_PER_SESSION;
    for (let i = 0; i < US_BARS_PER_SESSION; i += 1) {
      const open = r2(price);
      const step = drift + day.open * 0.0018 * gaussian(rand);
      const close = i === US_BARS_PER_SESSION - 1 ? day.close : r2(Math.max(1, open + step));
      const spread = Math.max(0.02, Math.abs(close - open) * 0.6 + day.open * 0.0007 * rand());
      const high = r2(Math.max(open, close) + spread);
      const low = r2(Math.max(0.05, Math.min(open, close) - spread));
      const uShape = 1.4 - 0.8 * Math.sin((i / (US_BARS_PER_SESSION - 1)) * Math.PI);
      const volume = Math.max(1, Math.round((totalVol / US_BARS_PER_SESSION) * uShape * (0.7 + rand() * 0.6)));
      bars.push({ t: dayStartSec + i * 300, open, high, low, close, volume });
      price = close;
    }
  }

  return {
    symbol: stock.row.symbol,
    source: SAMPLE_SOURCE,
    interval_min: 5,
    sessions: dailyBars.map((b) => b.date),
    prev_close: prevClose,
    bars,
    market: 'closed',
    status: 'final',
    updated_at: `${SAMPLE_AS_OF}T16:00:00${newYorkOffset(SAMPLE_AS_OF)}`,
    next_refresh_at: null,
  };
}

export function usShareholding(seed: number, world: UsWorld, symbol: string): UsShareholdingResponse {
  const upper = symbol.toUpperCase();
  const stock = world.stockBySymbol.get(upper);
  if (!stock) throw new NotFoundError(`FinAiMine doesn't track ${symbol}.`);
  const rand = rngFor(seed, `us:own:${upper}`);
  return {
    symbol: upper,
    source: SAMPLE_SOURCE,
    snapshots: [
      {
        as_of: SAMPLE_AS_OF,
        insiders_pct: upper === 'BRK-B' ? null : r2(0.1 + rand() * 14),
        institutions_pct: r2(48 + rand() * 42),
      },
    ],
  };
}

const US_FIN_QUARTERS: readonly { start: string; end: string; published: string; derived?: boolean }[] = [
  { start: '2024-10-01', end: '2024-12-31', published: '2025-01-30T16:30:00-05:00', derived: true },
  { start: '2025-01-01', end: '2025-03-31', published: '2025-04-29T16:30:00-04:00' },
  { start: '2025-04-01', end: '2025-06-30', published: '2025-07-30T16:30:00-04:00' },
  { start: '2025-07-01', end: '2025-09-30', published: '2025-10-29T16:30:00-04:00' },
  { start: '2025-10-01', end: '2025-12-31', published: '2026-01-29T16:30:00-05:00', derived: true },
  { start: '2026-01-01', end: '2026-03-31', published: '2026-04-28T16:30:00-04:00' },
  { start: '2026-04-01', end: '2026-06-30', published: '2026-07-29T16:30:00-04:00' },
  { start: '2026-07-01', end: '2026-09-30', published: '2026-10-28T16:30:00-04:00' },
];

const US_FIN_YEARS: readonly { start: string; end: string; published: string }[] = [
  { start: '2022-01-01', end: '2022-12-31', published: '2023-02-02T16:30:00-05:00' },
  { start: '2023-01-01', end: '2023-12-31', published: '2024-02-01T16:30:00-05:00' },
  { start: '2024-01-01', end: '2024-12-31', published: '2025-01-30T16:30:00-05:00' },
  { start: '2025-01-01', end: '2025-12-31', published: '2026-01-29T16:30:00-05:00' },
];

function withSecChanges(
  raw: ReadonlyArray<{ start: string; end: string; published: string; revenue: number; profit: number; derived?: boolean }>,
): FinancialPeriod[] {
  return raw.map((item, idx) => {
    const prev = idx > 0 ? raw[idx - 1] : null;
    const revChange = prev ? item.revenue - prev.revenue : null;
    const profChange = prev ? item.profit - prev.profit : null;
    return {
      period_start: item.start,
      period_end: item.end,
      published_at: item.published,
      revenue: item.revenue,
      profit: item.profit,
      revenue_change: revChange,
      revenue_change_pct: revChange !== null && prev && prev.revenue !== 0 ? r2((revChange / Math.abs(prev.revenue)) * 100) : null,
      profit_change: profChange,
      profit_change_pct: profChange !== null && prev && prev.profit !== 0 ? r2((profChange / Math.abs(prev.profit)) * 100) : null,
      comparison_end: prev ? prev.end : null,
      source: 'SEC',
      ...(item.derived ? { derived: true } : {}),
    };
  });
}

export function usFinancialPerformance(seed: number, world: UsWorld, symbol: string): FinancialPerformanceResponse {
  const upper = symbol.toUpperCase();
  const stock = world.stockBySymbol.get(upper);
  if (!stock) throw new NotFoundError(`FinAiMine doesn't track ${symbol}.`);
  const rand = rngFor(seed, `us:finperf:${upper}`);
  const annualRev = stock.detail.fundamentals?.revenue ?? 50e9;
  const marginPct = stock.detail.fundamentals?.profit_margin_pct ?? 18;
  const qBaseRev = annualRev / 4;

  const qRaw = US_FIN_QUARTERS.map((q, i) => {
    const growth = 1 + (i - US_FIN_QUARTERS.length + 1) * 0.025;
    const revenue = Math.round(qBaseRev * growth * (0.94 + rand() * 0.12));
    const profit = Math.round((revenue * (marginPct + (rand() - 0.5) * 4)) / 100);
    return { ...q, revenue, profit };
  });
  const yRaw = US_FIN_YEARS.map((y, i) => {
    const growth = Math.pow(1.08, i - US_FIN_YEARS.length + 1);
    const revenue = Math.round(annualRev * growth * (0.96 + rand() * 0.08));
    const profit = Math.round((revenue * (marginPct + (rand() - 0.5) * 3)) / 100);
    return { ...y, revenue, profit };
  });

  return {
    symbol: upper,
    source: 'SEC',
    scope: 'consolidated',
    quarters: withSecChanges(qRaw),
    years: withSecChanges(yRaw),
  };
}

export function usNewsResponse(world: UsWorld, q: NewsQuery & { cursor?: string }): NewsResponse {
  const to = q.to ?? SAMPLE_AS_OF;
  const from = q.from === undefined ? addDays(to, -6) : q.from;
  const symbols = (q.symbols ?? []).map((s) => s.toUpperCase()).filter(Boolean);
  const filtered = world.news.filter((a) => {
    const date = a.published_at_ist.slice(0, 10);
    if (date < from || date > to) return false;
    if (symbols.length > 0 && !a.symbols.some((s) => symbols.includes(s))) return false;
    if (q.sentiment && a.sentiment_label !== q.sentiment) return false;
    if (q.source && a.source !== q.source) return false;
    return true;
  });
  const limit = clamp(Math.floor(q.limit ?? 30), 1, 100);
  let start = 0;
  if (q.cursor) {
    try {
      const [published = '', id = ''] = atob(q.cursor).split('|');
      const at = filtered.findIndex((a) => a.published_at_ist < published || (a.published_at_ist === published && a.id > id));
      start = at < 0 ? filtered.length : at;
    } catch {
      start = 0;
    }
  }
  const items = filtered.slice(start, start + limit);
  const more = start + limit < filtered.length;
  return {
    as_of: world.news.length === 0 ? null : world.news[0].published_at_ist.slice(0, 10),
    source: SAMPLE_SOURCE,
    items,
    next_cursor: more ? btoa(`${items[items.length - 1].published_at_ist}|${items[items.length - 1].id}`) : null,
    summary: {
      total: filtered.length,
      bullish: filtered.filter((a) => a.sentiment_label === 'bullish').length,
      bearish: filtered.filter((a) => a.sentiment_label === 'bearish').length,
      neutral: filtered.filter((a) => a.sentiment_label === 'neutral').length,
      daily_14: dailyCounts(
        world.news.filter(
          (a) =>
            (symbols.length === 0 || a.symbols.some((s) => symbols.includes(s))) &&
            (!q.sentiment || a.sentiment_label === q.sentiment) &&
            (!q.source || a.source === q.source),
        ),
        to,
        14,
      ),
      most_covered: mostCovered(filtered, 5),
      sources: [...new Set(world.news.map((a) => a.source))].sort(byText),
    },
  };
}

const wordPrefix = (name: string, q: string) => ` ${name.toLowerCase()}`.includes(` ${q}`);

export function usSearch(world: UsWorld, raw: string): SearchResponse {
  const q = raw.trim().toLowerCase();
  if (q === '') return { results: [] };
  const results: SearchResult[] = [];
  if ('s&p 500'.startsWith(q) || q.startsWith('s&p') || q.startsWith('sp500') || q === 'sp') {
    const closes = world.indexBars.map((b) => b.close);
    results.push({
      kind: 'index',
      id: 'sp500',
      name: 'S&P 500',
      last: closes[closes.length - 1],
      ret_1d_pct: previousReturn(closes),
    });
  }
  const stocks = world.stocks.filter(({ row }) => row.symbol.toLowerCase().startsWith(q) || wordPrefix(row.name, q));
  for (const { row } of stocks.slice(0, 8)) {
    results.push({ kind: 'stock', id: row.symbol, name: row.name, last: row.close, ret_1d_pct: row.ret_1d_pct });
  }
  // No funds in US search.
  return { results };
}

const US_MODELS = [
  { id: 'pooled-gb', label: 'Market-wide', version: 'v1.0', description: 'One model across all tracked US stocks and S&P 500 moves', active: true },
  { id: 'stock-gb', label: 'Stock-specific', version: 'v1.0', description: 'One model per stock', active: true },
  { id: 'sector-gb', label: 'Sector peers', version: 'v1.0', description: 'One model per sector group using peer moves', active: true },
] as const;

const HORIZON_DAYS: Record<PredictionHorizonId, number> = {
  '1D': 1,
  '2D': 3,
  '1W': 7,
  '2W': 14,
  '1M': 30,
  '3M': 91,
  '6M': 182,
  '1Y': 365,
};

function makeUsScore(counted: number, right: number, alwaysUp: number | null, pending: number, stocks: number | null, mae: number | null, from: string | null, to: string | null): PredictionScore {
  const upSaid = Math.round(counted * 0.6);
  const downSaid = Math.max(0, counted - upSaid);
  const upRight = Math.min(upSaid, Math.round(right * 0.66));
  const downRight = Math.min(downSaid, Math.max(0, right - upRight));
  return {
    counted,
    right,
    right_pct: counted > 0 ? r2((right / counted) * 100) : null,
    always_up_pct: alwaysUp,
    up_said: upSaid,
    up_right: upRight,
    down_said: downSaid,
    down_right: downRight,
    mean_abs_error_pct: mae,
    pending,
    days: counted > 0 ? 5 : 0,
    stocks,
    periods: counted > 0 ? 5 : null,
    from,
    to,
  };
}

export function usPredictionsBoard(seed: number, world: UsWorld): PredictionBoard {
  const models: PredictionBoardModel[] = US_MODELS.map((m, mi) => ({
    ...m,
    scores: SAMPLE_HORIZONS.map((h) => {
      const rand = rngFor(seed, `us:board:${m.id}:${h.id}`);
      const isLong = h.id === '6M' || h.id === '1Y';
      const counted = isLong ? 0 : 60 - mi * 10;
      const right = Math.round(counted * (0.55 - mi * 0.03 + (rand() - 0.5) * 0.04));
      return {
        horizon: h.id,
        live: makeUsScore(counted, right, counted > 0 ? 51.5 : null, world.stocks.length, world.stocks.length, counted > 0 ? r2(1.1 + Math.sqrt(h.sessions) * 0.4) : null, isLong ? null : addDays(SAMPLE_AS_OF, -HORIZON_DAYS[h.id] - 10), addDays(SAMPLE_AS_OF, HORIZON_DAYS[h.id])),
        backtest: makeUsScore(400, Math.round(400 * (0.54 - mi * 0.02)), 52.0, 0, null, r2(1.2 + Math.sqrt(h.sessions) * 0.42), '2025-12-01', '2026-11-30'),
      };
    }),
  }));
  return {
    as_of: SAMPLE_AS_OF,
    source: SAMPLE_SOURCE,
    default_model: US_MODELS[0].id,
    horizons: [...SAMPLE_HORIZONS],
    models,
  };
}

export function usPredictionsLatest(seed: number, world: UsWorld, model?: string, horizon: PredictionHorizonId = '1D'): PredictionLatest {
  const chosenModel = US_MODELS.find((m) => m.id === model)?.id ?? US_MODELS[0].id;
  const h = SAMPLE_HORIZONS.find((x) => x.id === horizon) ?? SAMPLE_HORIZONS[0];
  const guesses: PredictionLatestGuess[] = world.stocks.map((s) => {
    const rand = rngFor(seed, `us:latest:${chosenModel}:${h.id}:${s.row.symbol}`);
    const scale = Math.sqrt(h.sessions);
    const predicted = r2((rand() - 0.47) * 2.2 * scale);
    const close = s.row.close as number;
    return {
      symbol: s.row.symbol,
      name: s.row.name,
      logo_url: null,
      as_of_date: SAMPLE_AS_OF,
      target_date: addDays(SAMPLE_AS_OF, HORIZON_DAYS[h.id]),
      direction: predicted >= 0 ? 'UP' : 'DOWN',
      predicted_return_pct: predicted,
      close,
      implied_close: r2(close * (1 + predicted / 100)),
      previous: null,
    };
  });
  return {
    as_of: SAMPLE_AS_OF,
    source: SAMPLE_SOURCE,
    model: chosenModel,
    horizon: h.id,
    run_at: `${SAMPLE_AS_OF}T16:30:00${newYorkOffset(SAMPLE_AS_OF)}`,
    guesses,
  };
}

export function usPredictionsStock(seed: number, world: UsWorld, symbol: string, model?: string, horizon: PredictionHorizonId = '1D'): PredictionStockHistory {
  const stock = world.stockBySymbol.get(symbol.toUpperCase());
  if (!stock) throw new NotFoundError(`FinAiMine doesn't track ${symbol}.`);
  const chosenModel = US_MODELS.find((m) => m.id === model)?.id ?? US_MODELS[0].id;
  const h = SAMPLE_HORIZONS.find((x) => x.id === horizon) ?? SAMPLE_HORIZONS[0];
  const rand = rngFor(seed, `us:stock-pred:${chosenModel}:${h.id}:${stock.row.symbol}`);
  const baseClose = stock.row.close as number;
  const guesses: PredictionStockGuess[] = [];
  let counted = 0;
  let right = 0;
  for (let i = 0; i < 6; i += 1) {
    const date = addDays(SAMPLE_AS_OF, -i);
    const predicted = r2((rand() - 0.46) * 2 * Math.sqrt(h.sessions));
    const direction = predicted >= 0 ? 'UP' : 'DOWN';
    const result: PredictionResult = i === 0 ? 'pending' : (rand() > 0.45 ? 'right' : 'wrong');
    const reason: PredictionReason = null;
    if (result === 'right') { counted += 1; right += 1; }
    else if (result === 'wrong') { counted += 1; }
    guesses.push({
      as_of_date: date,
      issued_at: `${date}T16:30:00${newYorkOffset(date)}`,
      target_date: addDays(date, HORIZON_DAYS[h.id]),
      target_final: i !== 0,
      direction,
      predicted_return_pct: predicted,
      close: baseClose,
      implied_close: r2(baseClose * (1 + predicted / 100)),
      realized_return_pct: result === 'pending' ? null : r2((rand() - 0.48) * 2.5),
      result,
      reason,
    });
  }
  return {
    symbol: stock.row.symbol,
    name: stock.row.name,
    model: chosenModel,
    horizon: h.id,
    source: SAMPLE_SOURCE,
    score: makeUsScore(counted, right, counted > 0 ? 50.0 : null, 1, 1, counted > 0 ? 1.2 : null, guesses[guesses.length - 1].as_of_date, guesses[0].target_date),
    guesses,
  };
}

export function usIndexHistory(world: UsWorld, range?: DateRange) {
  return {
    as_of: SAMPLE_AS_OF,
    source: SAMPLE_SOURCE,
    bars: inRange(world.indexBars, range),
  };
}
