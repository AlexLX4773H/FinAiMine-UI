// Sample news: article generation, the per-day sentiment stats and the /api/news endpoint logic.

import type { DayCounts, NewsItem, NewsQuery, NewsResponse, SentimentLabel } from '../contract';
import { istToday } from '../../lib/format';
import { DAY_MS, toMs } from '../../lib/isoDate';
import { addDays, SAMPLE_AS_OF } from './dates';
import { byText, clamp, gaussian, pick, rngFor, round } from './rng';
import { sha1 } from './sha1';
import { SAMPLE_SOURCE, type Rand, type StockSeries, type World } from './types';
import { SAMPLE_EDGE, SAMPLE_NEWS_SOURCES, SHARED_URL_SYMBOLS } from './universe';

export const NEWS_DAYS = 45;

const HEADLINES: Record<SentimentLabel, readonly string[]> = {
  bullish: [
    '{n} gains in a firm market',
    '{n} rallies with the broader market',
    '{n} advances as buyers return',
    '{n} climbs on strong volumes',
    '{n} ends higher in an upbeat session',
  ],
  bearish: [
    '{n} shares slip with the sector',
    '{n} trades lower as markets weaken',
    '{n} eases as investors book profits',
    '{n} dips in a broadly weak session',
    '{n} drifts lower on soft volumes',
  ],
  neutral: [
    '{n} holds steady in a quiet session',
    '{n} trades flat as markets await cues',
    '{n} moves in a narrow range',
    '{n} sees mixed trading through the day',
    '{n} ends little changed',
  ],
};

const SNIPPET_OPENERS = [
  'This is a synthetic sample article generated for demonstration only.',
  'Sample text standing in for a real news story about this company.',
  'Placeholder copy written so lists, cards and truncation behave like real news.',
];
export const SNIPPET_BODY =
  ' It says nothing about the real company or the real market, and every figure it implies is made up. ' +
  'It is long enough to be cut on a word boundary, the way a real article body would be shortened for a card.';

/** At most 200 characters, ending on a word followed by an ellipsis. */
export function snippetFrom(raw: string): string {
  if (raw.length <= 200) return raw;
  const cut = raw.slice(0, 199);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s.,;:]+$/, '')}…`;
}

export function labelOf(compound: number | null): SentimentLabel | null {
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

export function buildNews(seed: number, stocks: StockSeries[]): NewsItem[] {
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

export interface DayStat {
  count: number;
  bullish: number;
  bearish: number;
  neutral: number;
  sum: number;
  scored: number;
}

export function addToDay(map: Map<string, DayStat>, date: string, item: NewsItem): void {
  const day = map.get(date) ?? { count: 0, bullish: 0, bearish: 0, neutral: 0, sum: 0, scored: 0 };
  day.count++;
  if (item.sentiment_label) day[item.sentiment_label]++;
  if (item.sentiment_compound !== null) {
    day.sum += item.sentiment_compound;
    day.scored++;
  }
  map.set(date, day);
}

export const average = (d: { sum: number; scored: number }) => (d.scored === 0 ? null : round(d.sum / d.scored, 3));

export function dailyCounts(items: NewsItem[], endDate: string, days: number): DayCounts[] {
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

export function mostCovered(items: NewsItem[], top: number): { symbol: string; count: number }[] {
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

/**
 * A page asks for "the last N days" as a `from` counted from today and no `to`, which the API ends today. The sample
 * world ends on its own date, so the same number of days is counted back from there instead: the window keeps its
 * length and still holds the sample's news, whatever day the clock says. (The one place the sample source reads the clock.)
 */
function sampleFrom(from: string): string {
  const days = Math.max(0, Math.round((toMs(istToday()) - toMs(from)) / DAY_MS));
  return addDays(SAMPLE_AS_OF, -days);
}

export function newsResponse(world: World, q: NewsQuery & { cursor?: string }): NewsResponse {
  const to = q.to ?? SAMPLE_AS_OF;
  const from = q.from === undefined ? addDays(to, -6) : q.to === undefined ? sampleFrom(q.from) : q.from;
  const symbols = (q.symbols ?? []).map((s) => s.toUpperCase()).filter(Boolean);
  const inWindow = (a: NewsItem) => {
    const date = a.published_at_ist.slice(0, 10);
    return date >= from && date <= to;
  };
  const matchesTopic = (a: NewsItem) =>
    (symbols.length === 0 || a.symbols.some((s) => symbols.includes(s))) &&
    (!q.sentiment || a.sentiment_label === q.sentiment);
  const matchesSource = (a: NewsItem) => !q.source || a.source === q.source;
  const filtered = world.news.filter((a) => inWindow(a) && matchesTopic(a) && matchesSource(a));
  const limit = clamp(Math.floor(q.limit ?? 30), 1, 100);
  const start = cursorStart(filtered, q.cursor);
  const items = filtered.slice(start, start + limit);
  const more = start + limit < filtered.length;
  return {
    as_of: world.news.length === 0 ? null : world.news[0].published_at_ist.slice(0, 10),
    source: SAMPLE_SOURCE,
    items,
    next_cursor: more ? encodeCursor(items[items.length - 1]) : null,
    summary: {
      total: filtered.length,
      bullish: filtered.filter((a) => a.sentiment_label === 'bullish').length,
      bearish: filtered.filter((a) => a.sentiment_label === 'bearish').length,
      neutral: filtered.filter((a) => a.sentiment_label === 'neutral').length,
      // The contract's two exceptions: the 14-day chart ignores the from/to window, and the source menu
      // ignores the source filter, so neither shows a misleading gap.
      daily_14: dailyCounts(world.news.filter((a) => matchesTopic(a) && matchesSource(a)), to, 14),
      most_covered: mostCovered(filtered, 5),
      sources: [...new Set(world.news.filter((a) => inWindow(a) && matchesTopic(a)).map((a) => a.source))].sort(byText),
    },
  };
}
