import { COUNTRIES, type Country } from '../../app/country/country';
import type { FundRow, Spark, StockRow } from '../../data/contract';
import { navFmt } from '../../lib/format';
import { moneyFor } from '../../lib/money';
import type { WatchItem } from '../../lib/prefs/schema';

export const keyOf = (item: WatchItem) => `${item.kind}:${item.id}`;

/** What one row displays, as plain data. A null figure is drawn as a dash with its reason. */
export interface Shown {
  state: 'loading' | 'ready' | 'gone';
  label: string;
  sub: string;
  /** Null for a row that is not a page: the Nifty 50, or an item the data no longer has. */
  to: string | null;
  last: string | null;
  lastReason: string;
  change: number | null;
  changeReason: string;
  spark: Spark | null;
  niftySpark: Spark | undefined;
}

export interface Lookups {
  stocks: ReadonlyMap<string, StockRow> | undefined;
  funds: ReadonlyMap<string, FundRow> | undefined;
  niftySpark: Spark | undefined;
}

const NO_CHANGE = 'No change for the day';

/** How a saved item reads against the data. An item the data no longer has still shows, by its id. */
export function show(item: WatchItem, data: Lookups, country: Country = COUNTRIES.in): Shown {
  const money = moneyFor(country);
  const base: Shown = {
    state: 'loading',
    label: item.id,
    sub: '',
    to: null,
    last: null,
    lastReason: '',
    change: null,
    changeReason: NO_CHANGE,
    spark: null,
    niftySpark: undefined,
  };
  const source = item.kind === 'stock' ? data.stocks : data.funds;
  if (!source) return base;
  const row = source.get(item.id);
  if (!row) {
    const reason = `FinAiMine no longer returns this ${item.kind}`;
    return { ...base, state: 'gone', sub: 'No longer available', lastReason: reason, changeReason: reason };
  }
  if ('symbol' in row) {
    return {
      ...base,
      state: 'ready',
      label: row.symbol,
      sub: row.name,
      to: `/stocks/${encodeURIComponent(row.symbol)}`,
      last: row.close == null ? null : money.price(row.close),
      lastReason: 'No close for this session',
      change: row.ret_1d_pct,
      spark: row.spark_30,
      niftySpark: data.niftySpark,
    };
  }
  return {
    ...base,
    state: 'ready',
    label: row.name,
    sub: 'Fund',
    to: `/funds/${encodeURIComponent(row.code)}`,
    last: row.nav == null ? null : navFmt(row.nav),
    lastReason: 'No NAV for this date',
    change: row.ret_1d_pct,
    spark: row.spark_30,
  };
}

/** The largest by market cap; a stock with none is left out rather than counted as zero. */
export function largest(rows: ReadonlyArray<StockRow>, count: number): StockRow[] {
  return rows
    .flatMap((row) => (row.market_cap != null && Number.isFinite(row.market_cap) ? [{ row, cap: row.market_cap }] : []))
    .sort((a, b) => b.cap - a.cap || a.row.symbol.localeCompare(b.row.symbol))
    .slice(0, count)
    .map((entry) => entry.row);
}
