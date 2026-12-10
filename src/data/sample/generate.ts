// Deterministic sample world for sample mode and the Playwright tests. Every number is synthetic.
// Anchored to the latest session, Wed 2026-12-09. Never reads the clock. Sessions are Mon-Fri.
// Each series is generated once; every derived figure (returns, 52-week range, spark, CAGR, sentiment
// counts) is computed from that series with the contract's rules, so tables, cards and charts agree.

import type {
  DateRange,
  DayCounts,
  FundDetail,
  FundNav,
  FundRow,
  FundsResponse,
  IndexBar,
  IndexHistory,
  MarketOverview,
  NavPoint,
  NewsItem,
  NewsQuery,
  NewsResponse,
  SearchResponse,
  SearchResult,
  SentimentDay,
  SentimentLabel,
  StockBar,
  StockDetail,
  StockHistory,
  StockModel,
  StockRow,
  StocksResponse,
  TopEstimate,
} from '../contract';
import { NotFoundError } from '../errors';
import type { DataSource } from '../source';
import {
  SAMPLE_EDGE,
  SAMPLE_FUNDS,
  SAMPLE_NEWS_SOURCES,
  SAMPLE_STOCKS,
  SHARED_URL_SYMBOLS,
  type UniverseFund,
  type UniverseStock,
} from './universe';

export const SAMPLE_AS_OF = '2026-12-09';
const SOURCE = 'sample';
const NIFTY_SESSIONS = 1565; // about 6 years
const STOCK_SESSIONS = 780; // about 3 years
const SHORT_FUND_SESSIONS = 435; // about 20 months
const NEWS_DAYS = 45;
const SPARK_LEN = 30;
const DELIVERY_SPIKE_RATIO = 1.5;
const DAY_MS = 86_400_000;

type Series = (number | null)[];
type Rand = () => number;
type Window = { days: number } | { months: number };

// ---------- numbers and randomness ----------

/** Rounds to dp places and never returns -0. */
function round(x: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(x * f) / f + 0;
}
const r2 = (x: number) => round(x, 2);

function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One independent stream per label, so adding an entity never shifts another's numbers. */
function rngFor(seed: number, label: string): Rand {
  let h = 0x811c9dc5;
  for (let i = 0; i < label.length; i++) h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
  return mulberry32((seed ^ h) >>> 0);
}

function gaussian(rand: Rand): number {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const pick = <T>(rand: Rand, list: readonly T[]): T => list[Math.floor(rand() * list.length)];

function median(v: number[]): number | null {
  if (v.length === 0) return null;
  const s = [...v].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return r2(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}

/** SHA-1 as lowercase hex, so a news id is the sha1 of its URL exactly as the contract says. */
function sha1(text: string): string {
  const data = new TextEncoder().encode(text);
  const padded = new Uint8Array(((data.length + 9 + 63) >> 6) << 6);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 4, (data.length * 8) >>> 0);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const w = new Array<number>(80);
  const rotl = (x: number, n: number) => (x << n) | (x >>> (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i++) {
      const [f, k] =
        i < 20
          ? [(b & c) | (~b & d), 0x5a827999]
          : i < 40
            ? [b ^ c ^ d, 0x6ed9eba1]
            : i < 60
              ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc]
              : [b ^ c ^ d, 0xca62c1d6];
      const t = (rotl(a, 5) + f + e + k + w[i]) | 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = t;
    }
    h[0] = (h[0] + a) | 0;
    h[1] = (h[1] + b) | 0;
    h[2] = (h[2] + c) | 0;
    h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0;
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

// ---------- dates (UTC arithmetic on YYYY-MM-DD, no clock) ----------

const toMs = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => toIso(toMs(iso) + n * DAY_MS);

/** Calendar months, clamping the day to the target month's length (31 Mar minus 1 month is 28 Feb). */
function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return toIso(Date.UTC(year, month, Math.min(d, daysInMonth)));
}

/** The last `count` Mon-Fri sessions ending at the anchor, oldest first. */
function sessionDates(count: number): string[] {
  const out: string[] = [];
  for (let ms = toMs(SAMPLE_AS_OF); out.length < count; ms -= DAY_MS) {
    const dow = new Date(ms).getUTCDay();
    if (dow !== 0 && dow !== 6) out.push(toIso(ms));
  }
  return out.reverse();
}

// ---------- the contract's return rules ----------

/** Last non-null value on or before `target`, or null when the history doesn't reach back that far. */
function valueOnOrBefore(dates: string[], vals: Series, target: string): number | null {
  let lo = 0;
  let hi = dates.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] <= target) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  while (idx >= 0 && vals[idx] === null) idx--;
  return idx < 0 ? null : vals[idx];
}

function windowStart(date: string, w: Window): string {
  return 'days' in w ? addDays(date, -w.days) : addMonths(date, -w.months);
}

function windowReturn(dates: string[], vals: Series, w: Window): number | null {
  const end = vals[vals.length - 1];
  if (end === null || end === undefined) return null;
  const start = valueOnOrBefore(dates, vals, windowStart(dates[dates.length - 1], w));
  return start === null ? null : r2((end / start - 1) * 100);
}

function windowCagr(dates: string[], vals: Series, years: number): number | null {
  const end = vals[vals.length - 1];
  if (end === null || end === undefined) return null;
  const start = valueOnOrBefore(dates, vals, windowStart(dates[dates.length - 1], { months: years * 12 }));
  return start === null ? null : r2(((end / start) ** (1 / years) - 1) * 100);
}

/** Return against the previous session. */
function previousReturn(vals: Series): number | null {
  const end = vals[vals.length - 1];
  const prev = vals[vals.length - 2];
  if (end === null || end === undefined || prev === null || prev === undefined) return null;
  return r2((end / prev - 1) * 100);
}

const diff = (a: number | null, b: number | null) => (a === null || b === null ? null : r2(a - b));

// ---------- series generation ----------

/** A random walk of log returns, rescaled so the last value is `end`, rounded to dp. */
function walk(logReturns: number[], end: number, dp: number): number[] {
  const path: number[] = [];
  let level = 0;
  for (const r of logReturns) {
    level += r;
    path.push(Math.exp(level));
  }
  const scale = end / path[path.length - 1];
  return path.map((p) => round(p * scale, dp));
}

// ---------- technicals ----------

function ema(v: number[], n: number): number[] {
  const alpha = 2 / (n + 1);
  const out = [v[0]];
  for (let i = 1; i < v.length; i++) out.push(alpha * v[i] + (1 - alpha) * out[i - 1]);
  return out;
}

function rsi14(v: number[]): number | null {
  if (v.length < 15) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= 14; i++) {
    const d = v[i] - v[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  gain /= 14;
  loss /= 14;
  for (let i = 15; i < v.length; i++) {
    const d = v[i] - v[i - 1];
    gain = (gain * 13 + Math.max(d, 0)) / 14;
    loss = (loss * 13 + Math.max(-d, 0)) / 14;
  }
  return r2(loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
}

function atr14(high: number[], low: number[], close: number[]): number | null {
  if (close.length < 15) return null;
  const tr = (i: number) =>
    Math.max(high[i] - low[i], Math.abs(high[i] - close[i - 1]), Math.abs(low[i] - close[i - 1]));
  let atr = 0;
  for (let i = 1; i <= 14; i++) atr += tr(i) / 14;
  for (let i = 15; i < close.length; i++) atr = (atr * 13 + tr(i)) / 14;
  return r2(atr);
}

/** Annualised standard deviation of the last 20 daily returns, in percent. */
function volatility20(close: number[]): number | null {
  if (close.length < 21) return null;
  const rets: number[] = [];
  for (let i = close.length - 20; i < close.length; i++) rets.push(close[i] / close[i - 1] - 1);
  const m = mean(rets);
  const variance = sum(rets.map((x) => (x - m) ** 2)) / 19;
  return r2(Math.sqrt(variance) * Math.sqrt(252) * 100);
}

const sma = (v: number[], n: number) => (v.length >= n ? r2(mean(v.slice(-n))) : null);

// ---------- news ----------

const HEADLINES: Record<SentimentLabel, readonly string[]> = {
  bullish: [
    '{n} gains as brokerages raise targets',
    '{n} rallies on upbeat quarterly outlook',
    '{n} wins a large order, shares move higher',
    '{n} sees strong demand in its latest business update',
    '{n} climbs after margins beat estimates',
  ],
  bearish: [
    '{n} slips as analysts cut earnings estimates',
    '{n} falls on weaker demand commentary',
    '{n} faces pressure after a regulatory notice',
    '{n} dips as input costs weigh on margins',
    '{n} declines after management flags a slow quarter',
  ],
  neutral: [
    '{n} holds steady ahead of its board meeting',
    '{n} announces a schedule for its investor call',
    '{n} reiterates guidance in a routine filing',
    '{n} trades flat as markets await cues',
    '{n} appoints a new head for a business unit',
  ],
};

const SNIPPET_OPENERS = [
  'This is a synthetic sample article generated for demonstration only.',
  'Sample text standing in for a real news story about this company.',
  'Placeholder copy written so lists, cards and truncation behave like real news.',
];
const SNIPPET_BODY =
  ' It says nothing about the real company or the real market, and every figure it implies is made up. ' +
  'It is long enough to be cut on a word boundary, the way a real article body would be shortened for a card.';

/** At most 200 characters, ending on a word followed by an ellipsis. */
function snippetFrom(raw: string): string {
  if (raw.length <= 200) return raw;
  const cut = raw.slice(0, 199);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s.,;:]+$/, '')}…`;
}

function labelOf(compound: number | null): SentimentLabel | null {
  if (compound === null) return null;
  return compound >= 0.05 ? 'bullish' : compound <= -0.05 ? 'bearish' : 'neutral';
}

function makeArticle(
  rand: Rand,
  date: string,
  symbols: string[],
  headline: string,
  url: string,
  compound: number | null,
): NewsItem {
  const hh = String(6 + Math.floor(rand() * 16)).padStart(2, '0');
  const mm = String(Math.floor(rand() * 60)).padStart(2, '0');
  const ss = String(Math.floor(rand() * 60)).padStart(2, '0');
  return {
    id: sha1(url),
    published_at_ist: `${date}T${hh}:${mm}:${ss}+05:30`,
    source: pick(rand, SAMPLE_NEWS_SOURCES),
    headline,
    url,
    snippet: snippetFrom(pick(rand, SNIPPET_OPENERS) + SNIPPET_BODY),
    symbols,
    sentiment_label: labelOf(compound),
    sentiment_compound: compound,
  };
}

/** Newest first by published_at_ist, then by id. */
const newsOrder = (a: NewsItem, b: NewsItem) =>
  a.published_at_ist < b.published_at_ist ? 1 : a.published_at_ist > b.published_at_ist ? -1 : byText(a.id, b.id);

function buildNews(seed: number, stocks: StockSeries[]): NewsItem[] {
  const items: NewsItem[] = [];
  for (const s of stocks) {
    const rand = rngFor(seed, `news:${s.info.symbol}`);
    const slug = s.info.symbol.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    for (let k = 0; k < NEWS_DAYS; k++) {
      const date = addDays(SAMPLE_AS_OF, -k);
      const dayRet = s.retByDate.get(date) ?? 0;
      const r = rand();
      const count = r < 0.3 ? 0 : r < 0.75 ? 1 : 2;
      for (let j = 0; j < count; j++) {
        const compound = rand() < 0.07 ? null : round(clamp(dayRet / 3 + 0.3 * gaussian(rand), -0.95, 0.95), 3);
        const headline = pick(rand, HEADLINES[labelOf(compound) ?? 'neutral']).replace('{n}', s.info.name);
        const url = `https://sample.finaimine.test/news/${slug}-${date}-${j + 1}`;
        items.push(makeArticle(rand, date, [s.info.symbol], headline, url, compound));
      }
    }
  }
  items.push(
    makeArticle(
      rngFor(seed, 'news:shared'),
      SAMPLE_AS_OF,
      [...SHARED_URL_SYMBOLS],
      'Private lenders report steady credit growth in a sector note',
      SAMPLE_EDGE.sharedUrl,
      0.02,
    ),
  );
  return items.sort(newsOrder);
}

interface DayStat {
  count: number;
  bullish: number;
  bearish: number;
  neutral: number;
  sum: number;
  scored: number;
}

function addToDay(map: Map<string, DayStat>, date: string, item: NewsItem): void {
  const day = map.get(date) ?? { count: 0, bullish: 0, bearish: 0, neutral: 0, sum: 0, scored: 0 };
  day.count++;
  if (item.sentiment_label) day[item.sentiment_label]++;
  if (item.sentiment_compound !== null) {
    day.sum += item.sentiment_compound;
    day.scored++;
  }
  map.set(date, day);
}

const average = (d: { sum: number; scored: number }) => (d.scored === 0 ? null : round(d.sum / d.scored, 3));

// ---------- stocks ----------

interface StockSeries {
  info: UniverseStock;
  dates: string[];
  close: Series;
  open: Series;
  high: Series;
  low: Series;
  volume: Series;
  delivery: Series;
  deliveryAvg20: Series;
  spike: boolean[];
  /** Daily return in percent by date, used to tilt news sentiment towards the price move. */
  retByDate: Map<string, number>;
}

function buildSeries(seed: number, info: UniverseStock, dates: string[], niftyLog: number[]): StockSeries {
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

interface StockData {
  row: StockRow;
  detail: StockDetail;
  history: StockHistory;
  lastSessionNews: number;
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

function buildStock(
  seed: number,
  s: StockSeries,
  news: NewsItem[],
  niftyDates: string[],
  niftyClose: Series,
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
  const fundamentals = {
    period: '2026-09-30',
    pe,
    pb: r2(0.8 + fr() * 9),
    eps: r2(refClose / pe),
    market_cap: marketCap,
    dividend_yield_pct: r2(0.1 + fr() * 3.4),
    profit_margin_pct: margin,
    debt_to_equity: r2(0.05 + fr() * 2),
    revenue,
    net_income: Math.round((revenue * margin) / 100),
  };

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
    spark_30: s.close.slice(-SPARK_LEN),
  };

  const volume = s.volume[last];
  const detail: StockDetail = {
    as_of: SAMPLE_AS_OF,
    source: SOURCE,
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
    history: { as_of: SAMPLE_AS_OF, source: SOURCE, symbol: info.symbol, bars },
    lastSessionNews: byDay.get(SAMPLE_AS_OF)?.count ?? 0,
  };
}

// ---------- funds ----------

interface FundData {
  row: FundRow;
  detail: FundDetail;
  nav: FundNav;
}

function buildFund(seed: number, info: UniverseFund, allDates: string[], niftyLog: number[]): FundData {
  const rand = rngFor(seed, `fund:${info.code}`);
  const n = info.code === SAMPLE_EDGE.shortFund ? SHORT_FUND_SESSIONS : allDates.length;
  const dates = allDates.slice(-n);
  const market = niftyLog.slice(-n);
  const tracker = info.name.includes('Nifty 50 Index');
  const beta = tracker ? 0.99 : 0.7 + rand() * 0.45;
  const idio = tracker ? 0.0003 : 0.003 + rand() * 0.005;
  const drift = tracker ? 0.00025 : 0.0002 + rand() * 0.0004;
  const endNav = Math.exp(Math.log(15) + rand() * Math.log(60));
  const nav: Series = walk(
    market.map((m) => drift + beta * m + idio * gaussian(rand)),
    endNav,
    4,
  );

  const last = n - 1;
  const row: FundRow = {
    code: info.code,
    name: info.name,
    nav: nav[last],
    nav_date: dates[last],
    ret_1d_pct: previousReturn(nav),
    ret_1m_pct: windowReturn(dates, nav, { months: 1 }),
    ret_6m_pct: windowReturn(dates, nav, { months: 6 }),
    ret_1y_pct: windowReturn(dates, nav, { months: 12 }),
    cagr_3y_pct: windowCagr(dates, nav, 3),
    spark_30: nav.slice(-SPARK_LEN),
  };
  return {
    row,
    detail: {
      as_of: SAMPLE_AS_OF,
      source: SOURCE,
      fund: row,
      returns: {
        ret_1m_pct: row.ret_1m_pct,
        ret_3m_pct: windowReturn(dates, nav, { months: 3 }),
        ret_6m_pct: row.ret_6m_pct,
        ret_1y_pct: row.ret_1y_pct,
        cagr_3y_pct: row.cagr_3y_pct,
        cagr_5y_pct: windowCagr(dates, nav, 5),
        since_start_pct: r2(((nav[last] as number) / (nav[0] as number) - 1) * 100),
      },
      history_start: dates[0],
      history_points: n,
    },
    nav: {
      as_of: SAMPLE_AS_OF,
      source: SOURCE,
      code: info.code,
      points: dates.map((date, i): NavPoint => ({ date, nav: nav[i] })),
    },
  };
}

// ---------- the world ----------

interface World {
  niftyBars: IndexBar[];
  stocks: StockData[];
  stockBySymbol: Map<string, StockData>;
  funds: FundData[];
  fundByCode: Map<string, FundData>;
  news: NewsItem[];
}

function buildWorld(seed: number): World {
  const allDates = sessionDates(NIFTY_SESSIONS);
  const nr = rngFor(seed, 'nifty');
  const niftyLog = allDates.map(() => 0.0003 + 0.0085 * (nr() < 0.03 ? 2.2 : 1) * gaussian(nr));
  const niftyClose = walk(niftyLog, 24000 + nr() * 3000, 2);

  const stockDates = allDates.slice(-STOCK_SESSIONS);
  const series = SAMPLE_STOCKS.map((info) => buildSeries(seed, info, stockDates, niftyLog));
  const news = buildNews(seed, series);
  const stocks = series
    .map((s) => buildStock(seed, s, news, allDates, niftyClose))
    .sort((a, b) => byText(a.row.symbol, b.row.symbol));
  const funds = SAMPLE_FUNDS.map((f) => buildFund(seed, f, allDates, niftyLog)).sort((a, b) =>
    byText(a.row.name, b.row.name),
  );
  return {
    niftyBars: allDates.map((date, i) => ({ date, close: niftyClose[i] })),
    stocks,
    stockBySymbol: new Map(stocks.map((s) => [s.row.symbol, s])),
    funds,
    fundByCode: new Map(funds.map((f) => [f.row.code, f])),
    news,
  };
}

// ---------- endpoint logic ----------

function inRange<T extends { date: string }>(items: T[], range?: DateRange): T[] {
  return items.filter((x) => (!range?.from || x.date >= range.from) && (!range?.to || x.date <= range.to));
}

function dailyCounts(items: NewsItem[], endDate: string, days: number): DayCounts[] {
  const out: DayCounts[] = [];
  for (let k = days - 1; k >= 0; k--) {
    const date = addDays(endDate, -k);
    const day = { date, bullish: 0, bearish: 0, neutral: 0 };
    for (const a of items) {
      if (a.sentiment_label && a.published_at_ist.startsWith(date)) day[a.sentiment_label]++;
    }
    out.push(day);
  }
  return out;
}

function mostCovered(items: NewsItem[], top: number): { symbol: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const a of items) for (const s of a.symbols) counts.set(s, (counts.get(s) ?? 0) + 1);
  return [...counts]
    .map(([symbol, count]) => ({ symbol, count }))
    .sort((a, b) => b.count - a.count || byText(a.symbol, b.symbol))
    .slice(0, top);
}

const encodeCursor = (item: NewsItem) => btoa(`${item.published_at_ist}|${item.id}`);

/** Index of the first item after the cursor in newest-first order. An unreadable cursor starts from the top. */
function cursorStart(items: NewsItem[], cursor: string | undefined): number {
  if (!cursor) return 0;
  let decoded: string;
  try {
    decoded = atob(cursor);
  } catch {
    return 0;
  }
  const [published = '', id = ''] = decoded.split('|');
  const at = items.findIndex((a) => a.published_at_ist < published || (a.published_at_ist === published && a.id > id));
  return at < 0 ? items.length : at;
}

function newsResponse(world: World, q: NewsQuery & { cursor?: string }): NewsResponse {
  const to = q.to ?? SAMPLE_AS_OF;
  const from = q.from ?? addDays(to, -6);
  const symbols = (q.symbols ?? []).map((s) => s.toUpperCase()).filter(Boolean);
  const filtered = world.news.filter((a) => {
    const date = a.published_at_ist.slice(0, 10);
    return (
      date >= from &&
      date <= to &&
      (symbols.length === 0 || a.symbols.some((s) => symbols.includes(s))) &&
      (!q.sentiment || a.sentiment_label === q.sentiment) &&
      (!q.source || a.source === q.source)
    );
  });
  const limit = clamp(Math.floor(q.limit ?? 30), 1, 100);
  const start = cursorStart(filtered, q.cursor);
  const items = filtered.slice(start, start + limit);
  const more = start + limit < filtered.length;
  return {
    as_of: world.news.length === 0 ? null : world.news[0].published_at_ist.slice(0, 10),
    source: SOURCE,
    items,
    next_cursor: more ? encodeCursor(items[items.length - 1]) : null,
    summary: {
      total: filtered.length,
      bullish: filtered.filter((a) => a.sentiment_label === 'bullish').length,
      bearish: filtered.filter((a) => a.sentiment_label === 'bearish').length,
      neutral: filtered.filter((a) => a.sentiment_label === 'neutral').length,
      daily_14: dailyCounts(filtered, to, 14),
      most_covered: mostCovered(filtered, 5),
      sources: [...new Set(filtered.map((a) => a.source))].sort(byText),
    },
  };
}

interface Estimate {
  row: StockRow;
  model: StockModel;
}

function overview(world: World): MarketOverview {
  const rows = world.stocks.map((s) => s.row);
  const bars = world.niftyBars;
  const closes = bars.map((b) => b.close);
  const last = bars[bars.length - 1];
  const sessionNews = world.news.filter((a) => a.published_at_ist.startsWith(SAMPLE_AS_OF));
  const ret = (r: StockRow) => r.ret_1d_pct as number;
  const spikeRatio = (r: StockRow) => (r.delivery_pct as number) / (r.delivery_avg_20_pct as number);
  const estimates: Estimate[] = world.stocks.flatMap((s) =>
    s.detail.model ? [{ row: s.row, model: s.detail.model }] : [],
  );
  const beating = estimates.filter((x) => x.model.beats_baseline);
  const toTop = (x: Estimate): TopEstimate => ({
    symbol: x.row.symbol,
    name: x.row.name,
    predicted_return_pct: x.model.predicted_return_pct,
    implied_close: x.model.implied_close,
  });
  const predicted = (x: Estimate) => x.model.predicted_return_pct;

  return {
    as_of: SAMPLE_AS_OF,
    source: SOURCE,
    nifty: {
      close: last.close,
      change: diff(last.close, bars[bars.length - 2].close),
      change_pct: previousReturn(closes),
      date: last.date,
      bars_1y: bars.filter((b) => b.date >= addMonths(last.date, -12)),
    },
    breadth: {
      up: rows.filter((r) => (r.ret_1d_pct ?? 0) > 0).length,
      down: rows.filter((r) => (r.ret_1d_pct ?? 0) < 0).length,
      unchanged: rows.filter((r) => (r.ret_1d_pct ?? 0) === 0).length,
      delivery_spikes: rows.filter((r) => r.delivery_spike).length,
    },
    movers: {
      gainers: rows
        .filter((r) => r.ret_1d_pct !== null && ret(r) > 0)
        .sort((a, b) => ret(b) - ret(a))
        .slice(0, 10),
      losers: rows
        .filter((r) => r.ret_1d_pct !== null && ret(r) < 0)
        .sort((a, b) => ret(a) - ret(b))
        .slice(0, 10),
      delivery_spikes: rows
        .filter((r) => r.delivery_spike)
        .sort((a, b) => spikeRatio(b) - spikeRatio(a))
        .slice(0, 10),
      most_news: world.stocks
        .filter((s) => s.lastSessionNews > 0)
        .sort((a, b) => b.lastSessionNews - a.lastSessionNews || byText(a.row.symbol, b.row.symbol))
        .slice(0, 10)
        .map((s) => s.row),
    },
    map: rows.map((r) => ({ symbol: r.symbol, name: r.name, market_cap: r.market_cap, ret_1d_pct: r.ret_1d_pct })),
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
      top_up: beating
        .filter((x) => predicted(x) > 0)
        .sort((a, b) => predicted(b) - predicted(a))
        .slice(0, 5)
        .map(toTop),
      top_down: beating
        .filter((x) => predicted(x) < 0)
        .sort((a, b) => predicted(a) - predicted(b))
        .slice(0, 5)
        .map(toTop),
    },
  };
}

/** A word-prefix match: "ban" and "bank" match "HDFC Bank", "ank" does not. */
const wordPrefix = (name: string, q: string) => ` ${name.toLowerCase()}`.includes(` ${q}`);

function search(world: World, raw: string): SearchResponse {
  const q = raw.trim().toLowerCase();
  if (q === '') return { results: [] };
  const results: SearchResult[] = [];
  if (wordPrefix('NIFTY 50', q) || 'nifty50'.startsWith(q)) {
    const closes = world.niftyBars.map((b) => b.close);
    results.push({
      kind: 'index',
      id: 'nifty50',
      name: 'NIFTY 50',
      last: closes[closes.length - 1],
      ret_1d_pct: previousReturn(closes),
    });
  }
  const stocks = world.stocks.filter(({ row }) => row.symbol.toLowerCase().startsWith(q) || wordPrefix(row.name, q));
  for (const { row } of stocks.slice(0, 8)) {
    results.push({ kind: 'stock', id: row.symbol, name: row.name, last: row.close, ret_1d_pct: row.ret_1d_pct });
  }
  const funds = world.funds.filter(({ row }) => row.code.startsWith(q) || wordPrefix(row.name, q));
  for (const { row } of funds.slice(0, 8)) {
    results.push({ kind: 'fund', id: row.code, name: row.name, last: row.nav, ret_1d_pct: row.ret_1d_pct });
  }
  return { results };
}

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
      source: SOURCE,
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
      source: SOURCE,
      bars: inRange(get().niftyBars, range),
    }),
    funds: async (): Promise<FundsResponse> => ({
      as_of: SAMPLE_AS_OF,
      source: SOURCE,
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
