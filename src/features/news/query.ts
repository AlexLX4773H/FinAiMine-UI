import type { NewsItem, NewsQuery, SentimentLabel } from '../../data/contract';
import { istDay } from '../../lib/format';

/** What the news page's address says. Nothing about the view is held anywhere else. */
export interface NewsView {
  /** Stocks picked by hand. Always empty while `mine` is on: the two are alternative scopes. */
  symbols: string[];
  sentiment?: SentimentLabel;
  source?: string;
  days: 7 | 30;
  /** Only the stocks on the user's watchlist. */
  mine: boolean;
}

export const PAGE_SIZE = 30;
export const SENTIMENTS: readonly SentimentLabel[] = ['bullish', 'bearish', 'neutral'];

const MAX_SYMBOLS = 50;
const MAX_SOURCE_LENGTH = 80;
/** What the API accepts as a stock key (the saved-state key pattern, minus the prefix). */
const SYMBOL = /^[A-Z0-9&-]{1,20}$/;

export const isSentiment = (value: string | null | undefined): value is SentimentLabel =>
  SENTIMENTS.some((label) => label === value);

function safeParams(search: string): URLSearchParams {
  try {
    return new URLSearchParams(search);
  } catch {
    return new URLSearchParams();
  }
}

/** Upper-cases and keeps what could be a stock key, once each, in order. */
export function cleanSymbols(raw: readonly string[]): string[] {
  const out: string[] = [];
  for (const entry of raw) {
    const symbol = entry.trim().toUpperCase();
    if (SYMBOL.test(symbol) && !out.includes(symbol)) out.push(symbol);
    if (out.length === MAX_SYMBOLS) break;
  }
  return out;
}

/** Reads the address. Anything that does not make sense falls back to the default, and nothing here throws. */
export function parseNewsQuery(search: string): NewsView {
  const params = safeParams(search);
  const mine = params.get('mine') === '1';
  const sentiment = params.get('sentiment');
  const source = params.get('source')?.trim();
  const view: NewsView = {
    symbols: mine ? [] : cleanSymbols((params.get('symbols') ?? '').split(',')),
    days: params.get('days') === '30' ? 30 : 7,
    mine,
  };
  if (isSentiment(sentiment)) view.sentiment = sentiment;
  if (source && source.length <= MAX_SOURCE_LENGTH) view.source = source;
  return view;
}

/** The address for a view: `?…`, or an empty string when everything is at its default. The inverse of `parseNewsQuery`. */
export function toNewsSearch(view: NewsView): string {
  const parts: string[] = [];
  // A comma between symbols stays literal, as the API's own `symbols` parameter writes it.
  if (!view.mine && view.symbols.length > 0) parts.push(`symbols=${view.symbols.map(encodeURIComponent).join(',')}`);
  if (view.sentiment) parts.push(`sentiment=${view.sentiment}`);
  if (view.source) parts.push(`source=${encodeURIComponent(view.source)}`);
  if (view.days === 30) parts.push('days=30');
  if (view.mine) parts.push('mine=1');
  return parts.length === 0 ? '' : `?${parts.join('&')}`;
}

/** True when the view narrows the news beyond the date range. */
export const hasFilters = (view: NewsView): boolean =>
  view.symbols.length > 0 || view.mine || view.sentiment !== undefined || view.source !== undefined;

function minusDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10);
}

/**
 * What to ask the API for. `watchSymbols` is the stocks on the watchlist and is used only when `mine` is on.
 * An empty list is never sent as `symbols`: the API reads "no filter" as every stock. The caller does not ask at all
 * while the watchlist has none.
 */
export function toApiQuery(view: NewsView, today: string, watchSymbols: readonly string[]): NewsQuery {
  const symbols = view.mine ? [...watchSymbols].sort() : view.symbols;
  const query: NewsQuery = {};
  if (symbols.length > 0) query.symbols = symbols;
  if (view.sentiment) query.sentiment = view.sentiment;
  if (view.source) query.source = view.source;
  // Without `from` the API's window is the 7 days ending today (IST).
  if (view.days === 30) query.from = minusDays(today, 29);
  query.limit = PAGE_SIZE;
  return query;
}

export interface DayGroup {
  /** `YYYY-MM-DD` in IST, or null for articles whose time cannot be read. */
  day: string | null;
  items: NewsItem[];
}

/** Items in the order given, grouped by the calendar day they were published on in `timeZone` (defaults to IST). Unreadable times go last. */
export function groupByIstDay(items: readonly NewsItem[], timeZone = 'Asia/Kolkata'): DayGroup[] {
  const groups: DayGroup[] = [];
  const undated: NewsItem[] = [];
  for (const item of items) {
    const day = istDay(item.published_at_ist, timeZone);
    if (day === null) {
      undated.push(item);
      continue;
    }
    const same = groups.find((g) => g.day === day);
    if (same) same.items.push(item);
    else groups.push({ day, items: [item] });
  }
  if (undated.length > 0) groups.push({ day: null, items: undated });
  return groups;
}
