import { COUNTRIES, type Country } from '../../app/country/country';
import type { StockRow } from '../../data/contract';
import { isScreenerColumnId, type ScreenerColumnId } from './columnIds';

/** What a filter may need besides the row itself. */
export interface FilterContext {
  inWatchlist: (symbol: string) => boolean;
}

export const FILTER_IDS = ['spike', 'rsi70', 'rsi30', 'above200', 'beatnifty1m', 'watchlist'] as const;
export type FilterId = (typeof FILTER_IDS)[number];

const RSI_STRETCHED = 70;
const RSI_WEAK = 30;

/** Each filter says whether a row stays. A figure that is not there never passes: the row is left out, not guessed at. */
export const FILTERS: Record<FilterId, (row: StockRow, ctx: FilterContext) => boolean> = {
  spike: (row) => row.delivery_spike === true,
  rsi70: (row) => row.rsi_14 != null && row.rsi_14 > RSI_STRETCHED,
  rsi30: (row) => row.rsi_14 != null && row.rsi_14 < RSI_WEAK,
  above200: (row) => row.above_sma_200 === true,
  beatnifty1m: (row) => row.excess_1m_pts != null && row.excess_1m_pts > 0,
  watchlist: (row, ctx) => ctx.inWatchlist(row.symbol),
};

/** How a filter reads on its chip and in the empty-result sentence. */
export const FILTER_LABELS: Record<FilterId, string> = {
  spike: 'Delivery spike',
  rsi70: 'RSI > 70',
  rsi30: 'RSI < 30',
  above200: 'Above 200-day avg',
  beatnifty1m: 'Beat Nifty this month',
  watchlist: 'In my watchlist',
};

export function filterIdsFor(country: Country = COUNTRIES.in): readonly FilterId[] {
  return country.hasDelivery ? FILTER_IDS : FILTER_IDS.filter((id) => id !== 'spike');
}

export function filterLabel(id: FilterId, country: Country = COUNTRIES.in): string {
  if (id === 'beatnifty1m') return `Beat ${country.indexShort} this month`;
  return FILTER_LABELS[id];
}

export function isFilterId(id: string): id is FilterId {
  return (FILTER_IDS as readonly string[]).includes(id);
}

export type SortDir = 'asc' | 'desc';

export interface ScreenerSort {
  col: ScreenerColumnId;
  dir: SortDir;
}

export interface ScreenerState {
  q: string;
  f: FilterId[];
  sort: ScreenerSort;
}

/** The page's order when the URL says nothing (design §8.2: Symbol, ascending). */
export const DEFAULT_SORT: ScreenerSort = { col: 'symbol', dir: 'asc' };

/** Filters and search, as the URL holds them. The sort is left out of what a row is judged by. */
export type ScreenerFilterState = Pick<ScreenerState, 'q' | 'f'>;

/** Whether the row passes the search and every chosen filter. */
export function matches(row: StockRow, state: ScreenerFilterState, ctx: FilterContext): boolean {
  const needle = state.q.trim().toLowerCase();
  if (needle && !row.symbol.toLowerCase().includes(needle) && !row.name.toLowerCase().includes(needle)) return false;
  return state.f.every((id) => FILTERS[id](row, ctx));
}

function parseSort(value: string | null, country: Country = COUNTRIES.in): ScreenerSort {
  const parts = (value ?? '').split(':');
  if (parts.length !== 2) return DEFAULT_SORT;
  const [col, dir] = parts;
  if (!isScreenerColumnId(col) || (dir !== 'asc' && dir !== 'desc')) return DEFAULT_SORT;
  if (!country.hasDelivery && col === 'delivery_pct') return DEFAULT_SORT;
  return { col, dir };
}

/** The screener's state from a URL search string (with or without its `?`). Anything it does not recognise is ignored. */
export function parseScreenerQuery(search: string, country: Country = COUNTRIES.in): ScreenerState {
  const params = new URLSearchParams(search);
  const named = new Set((params.get('f') ?? '').split(','));
  // In the fixed order, so one view is one URL however its chips were pressed.
  const f = filterIdsFor(country).filter((id) => named.has(id));
  return { q: params.get('q') ?? '', f, sort: parseSort(params.get('s'), country) };
}

/** The search string for a state, or '' when the state is the page's default. Commas and colons stay readable. */
export function toScreenerQuery(state: ScreenerState): string {
  const parts: string[] = [];
  if (state.q.trim() !== '') parts.push(`q=${encodeURIComponent(state.q)}`);
  if (state.f.length > 0) parts.push(`f=${FILTER_IDS.filter((id) => state.f.includes(id)).join(',')}`);
  if (state.sort.col !== DEFAULT_SORT.col || state.sort.dir !== DEFAULT_SORT.dir) {
    parts.push(`s=${state.sort.col}:${state.sort.dir}`);
  }
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}
