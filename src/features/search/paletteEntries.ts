import type { LucideIcon } from 'lucide-react';
import { COUNTRIES, pathFor, type Country } from '../../app/country/country';
import type { FundRow, SearchResult, StockRow } from '../../data/contract';
import { ASSISTANT, FUNDS, FUNDS_CALCULATOR, MARKETS, NEWS, PORTFOLIO, STOCKS, TRACKING, WATCHLIST } from '../../app/layout/navItems';
import { MAX_QUESTION_CHARS } from '../assistant/copy';
import type { WatchItem } from '../../lib/prefs/schema';

/** A thing with a price: the Nifty 50, a stock or a fund. Figures are null where the data has none. */
export interface Instrument {
  type: 'index' | 'stock' | 'fund';
  /** Unique within the list; also what cmdk highlights. */
  value: string;
  id: string;
  name: string;
  last: number | null;
  change: number | null;
  /** False for a recent item the data does not know (it shows by its id, with no figures). */
  known: boolean;
  to: string;
}

/** A stock or fund: what the watchlist can hold. */
export type Watchable = Instrument & { type: 'stock' | 'fund' };

export interface PageEntry {
  type: 'page';
  value: string;
  label: string;
  to: string;
  Icon: LucideIcon;
  disabled?: boolean;
  description?: string;
}

/** What was typed, as a question for the assistant: choosing it opens a new chat and sends the words. */
export interface AskEntry {
  type: 'ask';
  value: string;
  text: string;
  disabled?: boolean;
  description?: string;
}

export type Entry = Instrument | PageEntry | AskEntry;

/** Never more than one: the words are the question, so there is no list to rank. */
export const ASK_VALUE = 'ask:assistant';

/** The Nifty 50 has no page of its own: it lives on Markets. */
export const INDEX_ROUTE = MARKETS.to;

export const stockRoute = (symbol: string) => `/stocks/${encodeURIComponent(symbol)}`;
export const fundRoute = (code: string) => `/funds/${encodeURIComponent(code)}`;

export function instrumentFromResult(result: SearchResult, country: Country = COUNTRIES.in): Instrument {
  const base = { id: result.id, name: result.name, last: result.last, change: result.ret_1d_pct, known: true };
  switch (result.kind) {
    case 'index': {
      const route =
        result.id && result.id !== country.indexId
          ? `${INDEX_ROUTE}?index=${encodeURIComponent(result.id)}`
          : INDEX_ROUTE;
      return { ...base, type: 'index', value: `index:${result.id}`, to: pathFor(country.id, route) };
    }
    case 'stock':
      return { ...base, type: 'stock', value: `stock:${result.id}`, to: pathFor(country.id, stockRoute(result.id)) };
    case 'fund':
      return { ...base, type: 'fund', value: `fund:${result.id}`, to: pathFor(country.id, fundRoute(result.id)) };
    default: {
      const unreachable: never = result.kind;
      return unreachable;
    }
  }
}

/** A recent item, named from the data when the data has it, and by its id when it does not. */
export function instrumentFromRecent(
  item: WatchItem,
  stocks: ReadonlyMap<string, StockRow> | undefined,
  funds: ReadonlyMap<string, FundRow> | undefined,
  country: Country = COUNTRIES.in,
): Instrument {
  const value = `${item.kind}:${item.id}`;
  switch (item.kind) {
    case 'stock': {
      const row = stocks?.get(item.id);
      return {
        type: 'stock',
        value,
        id: item.id,
        name: row?.name ?? '',
        last: row?.close ?? null,
        change: row?.ret_1d_pct ?? null,
        known: row !== undefined,
        to: pathFor(country.id, stockRoute(item.id)),
      };
    }
    case 'fund': {
      const row = funds?.get(item.id);
      return {
        type: 'fund',
        value,
        id: item.id,
        name: row?.name ?? '',
        last: row?.nav ?? null,
        change: row?.ret_1d_pct ?? null,
        known: row !== undefined,
        to: pathFor(country.id, fundRoute(item.id)),
      };
    }
    default: {
      const unreachable: never = item.kind;
      return unreachable;
    }
  }
}

/** Watchlist is a page only where there is no dock (mobile). */
export function pageEntries(
  query: string,
  mobile: boolean,
  options: { assistantDisabled?: boolean; assistantDescription?: string; dataDisabled?: boolean; country?: Country } = {},
): PageEntry[] {
  const country = options.country ?? COUNTRIES.in;
  const q = query.trim().toLowerCase();
  const base = [
    MARKETS,
    ...(country.hasPortfolio ? [PORTFOLIO] : []),
    STOCKS,
    ...(country.hasFunds ? [FUNDS, FUNDS_CALCULATOR] : []),
    NEWS,
    TRACKING,
    ASSISTANT,
  ];
  const items = mobile ? [...base, WATCHLIST] : base;
  return items
    .filter((item) => q === '' || ` ${item.label.toLowerCase()}`.includes(` ${q}`))
    .map(({ to, label, Icon }) => {
      const isAssistant = to === ASSISTANT.to;
      const disabled = isAssistant
        ? Boolean(options.assistantDisabled || options.dataDisabled)
        : Boolean(options.dataDisabled);
      const description = isAssistant ? options.assistantDescription : undefined;
      return { type: 'page', value: `page:${to}`, label, to: pathFor(country.id, to), Icon, disabled, description };
    });
}

/** The typed words as a question, or none when there are none or they are longer than the assistant takes. */
export function askEntries(query: string, disabled = false, description?: string): AskEntry[] {
  const text = query.trim();
  if (text === '' || text.length > MAX_QUESTION_CHARS) return [];
  return [{ type: 'ask', value: ASK_VALUE, text, disabled, description }];
}

/** `Ask the assistant: "what does delivery mean"`. */
export const askLabel = (text: string) => `Ask the assistant: "${text}"`;
