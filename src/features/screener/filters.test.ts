import { describe, expect, it } from 'vitest';
import type { StockRow } from '../../data/contract';
import { DEFAULTS } from '../../lib/prefs/schema';
import { SCREENER_COLUMN_IDS } from './columnIds';
import {
  DEFAULT_SORT,
  FILTER_IDS,
  FILTERS,
  matches,
  parseScreenerQuery,
  toScreenerQuery,
  type FilterContext,
} from './filters';

const ROW: StockRow = {
  symbol: 'ADANIENT',
  ticker: 'ADANIENT.NS',
  name: 'Adani Enterprises',
  date: '2026-12-09',
  close: 2314.05,
  change: 23.3,
  ret_1d_pct: 1.02,
  ret_1w_pct: -2.4,
  ret_1m_pct: 5.1,
  ret_1y_pct: 12,
  excess_1d_pts: 0.4,
  excess_1m_pts: 3.81,
  rsi_14: 72,
  delivery_pct: 44,
  delivery_avg_20_pct: 30,
  delivery_spike: true,
  sentiment_7d: { bullish: 5, bearish: 1, neutral: 2, avg: 0.3 },
  model: null,
  pe: 20,
  market_cap: 1e12,
  volatility_20d_pct: 22,
  pos_52w: 0.8,
  above_sma_200: true,
  spark_30: [],
};

const row = (patch: Partial<StockRow>): StockRow => ({ ...ROW, ...patch });
const ctx = (held: string[] = []): FilterContext => ({ inWatchlist: (symbol) => held.includes(symbol) });

describe('filters', () => {
  it('filters combine with AND', () => {
    const rows = [
      row({ symbol: 'A', delivery_spike: true, rsi_14: 75 }),
      row({ symbol: 'B', delivery_spike: true, rsi_14: 60 }),
      row({ symbol: 'C', delivery_spike: false, rsi_14: 75 }),
    ];
    const both = rows.filter((r) => matches(r, { q: '', f: ['spike', 'rsi70'] }, ctx()));
    expect(both.map((r) => r.symbol)).toEqual(['A']);
    const spikeOnly = rows.filter((r) => matches(r, { q: '', f: ['spike'] }, ctx()));
    expect(spikeOnly.map((r) => r.symbol)).toEqual(['A', 'B']);
    expect(rows.filter((r) => matches(r, { q: '', f: [] }, ctx()))).toHaveLength(3);
  });

  it('rsi70 excludes null rsi', () => {
    expect(FILTERS.rsi70(row({ rsi_14: null }), ctx())).toBe(false);
    expect(FILTERS.rsi30(row({ rsi_14: null }), ctx())).toBe(false);
    expect(FILTERS.rsi70(row({ rsi_14: 70.01 }), ctx())).toBe(true);
    expect(FILTERS.rsi70(row({ rsi_14: 70 }), ctx())).toBe(false);
    expect(FILTERS.rsi30(row({ rsi_14: 29.9 }), ctx())).toBe(true);
    expect(FILTERS.rsi30(row({ rsi_14: 30 }), ctx())).toBe(false);
  });

  it('a filter on a null value excludes the row', () => {
    expect(FILTERS.above200(row({ above_sma_200: null }), ctx())).toBe(false);
    expect(FILTERS.above200(row({ above_sma_200: false }), ctx())).toBe(false);
    expect(FILTERS.above200(row({ above_sma_200: true }), ctx())).toBe(true);
    expect(FILTERS.beatnifty1m(row({ excess_1m_pts: null }), ctx())).toBe(false);
    expect(FILTERS.beatnifty1m(row({ excess_1m_pts: 0 }), ctx())).toBe(false);
    expect(FILTERS.beatnifty1m(row({ excess_1m_pts: -0.1 }), ctx())).toBe(false);
    expect(FILTERS.beatnifty1m(row({ excess_1m_pts: 0.1 }), ctx())).toBe(true);
  });

  it('spike and watchlist read the row and the context', () => {
    expect(FILTERS.spike(row({ delivery_spike: false }), ctx())).toBe(false);
    expect(FILTERS.spike(row({ delivery_spike: true }), ctx())).toBe(true);
    expect(FILTERS.watchlist(row({ symbol: 'TCS' }), ctx(['TCS']))).toBe(true);
    expect(FILTERS.watchlist(row({ symbol: 'TCS' }), ctx(['INFY']))).toBe(false);
  });

  it('search matches symbol or name, ignoring case and surrounding space', () => {
    const adani = row({ symbol: 'ADANIENT', name: 'Adani Enterprises' });
    const tcs = row({ symbol: 'TCS', name: 'Tata Consultancy Services' });
    const find = (q: string) => [adani, tcs].filter((r) => matches(r, { q, f: [] }, ctx())).map((r) => r.symbol);
    expect(find('ad')).toEqual(['ADANIENT']);
    expect(find('  TATA ')).toEqual(['TCS']);
    expect(find('tcs')).toEqual(['TCS']);
    expect(find('')).toEqual(['ADANIENT', 'TCS']);
    expect(find('zzz')).toEqual([]);
  });
});

describe('screener query', () => {
  it('query roundtrip', () => {
    const search = '?q=ad&f=spike,rsi70&s=ret_1m_pct:desc';
    const state = parseScreenerQuery(search);
    expect(state).toEqual({ q: 'ad', f: ['spike', 'rsi70'], sort: { col: 'ret_1m_pct', dir: 'desc' } });
    expect(toScreenerQuery(state)).toBe(search);
  });

  it('reads a search string with or without its question mark', () => {
    expect(parseScreenerQuery('f=rsi30')).toEqual(parseScreenerQuery('?f=rsi30'));
  });

  it('unknown filter ids are dropped', () => {
    const state = parseScreenerQuery('?f=spike,nope,rsi70,spike,__proto__,');
    expect(state.f).toEqual(['spike', 'rsi70']);
  });

  it('keeps filters in their fixed order whatever order the URL gives', () => {
    expect(toScreenerQuery(parseScreenerQuery('?f=watchlist,spike'))).toBe('?f=spike,watchlist');
    expect(FILTER_IDS).toEqual(['spike', 'rsi70', 'rsi30', 'above200', 'beatnifty1m', 'watchlist']);
  });

  it('falls back to the default sort for an unknown column or direction', () => {
    expect(parseScreenerQuery('?s=bogus:desc').sort).toEqual(DEFAULT_SORT);
    expect(parseScreenerQuery('?s=close:sideways').sort).toEqual(DEFAULT_SORT);
    expect(parseScreenerQuery('?s=close').sort).toEqual(DEFAULT_SORT);
    expect(parseScreenerQuery('?s=:desc').sort).toEqual(DEFAULT_SORT);
    expect(parseScreenerQuery('?s=close:asc:x').sort).toEqual(DEFAULT_SORT);
    expect(DEFAULT_SORT).toEqual({ col: 'symbol', dir: 'asc' });
  });

  it('a clean page has a clean URL', () => {
    expect(toScreenerQuery(parseScreenerQuery(''))).toBe('');
    expect(toScreenerQuery({ q: '', f: [], sort: DEFAULT_SORT })).toBe('');
    expect(toScreenerQuery({ q: '   ', f: [], sort: DEFAULT_SORT })).toBe('');
    expect(toScreenerQuery({ q: '', f: [], sort: { col: 'symbol', dir: 'desc' } })).toBe('?s=symbol:desc');
    expect(toScreenerQuery({ q: '', f: ['rsi30'], sort: DEFAULT_SORT })).toBe('?f=rsi30');
  });

  it('encodes a search that holds URL characters, and reads it back', () => {
    const state = { q: 'm&m = 50%', f: [], sort: DEFAULT_SORT };
    const search = toScreenerQuery(state);
    expect(search).toBe('?q=m%26m%20%3D%2050%25');
    expect(parseScreenerQuery(search)).toEqual(state);
  });
});

describe('screener columns in the saved prefs', () => {
  it('the defaults are the design default set, all real columns', () => {
    expect(DEFAULTS.prefs.screenerColumns).toEqual([
      'symbol',
      'name',
      'close',
      'ret_1d_pct',
      'ret_1m_pct',
      'ret_1y_pct',
      'excess_1m_pts',
      'rsi_14',
      'delivery_pct',
      'spark_30',
    ]);
    for (const id of DEFAULTS.prefs.screenerColumns) expect(SCREENER_COLUMN_IDS).toContain(id);
  });

  it('the optional columns are the seven the design names and the two scores, off by default', () => {
    const optional = SCREENER_COLUMN_IDS.filter((id) => !DEFAULTS.prefs.screenerColumns.includes(id));
    expect(optional).toEqual(['ret_1w_pct', 'sentiment_7d', 'model', 'pe', 'market_cap', 'volatility_20d_pct', 'pos_52w', 'f_score', 'magic_rank']);
  });
});
