// GET /api/search.

import type { SearchResponse, SearchResult } from '../contract';
import { previousReturn } from './returns';
import type { World } from './types';

/** A word-prefix match: "ban" and "bank" match "HDFC Bank", "ank" does not. */
const wordPrefix = (name: string, q: string) => ` ${name.toLowerCase()}`.includes(` ${q}`);

export function search(world: World, raw: string): SearchResponse {
  const q = raw.trim().toLowerCase();
  if (q === '') return { results: [] };
  const results: SearchResult[] = [];
  // The index matches on "nifty" only: "nif" and "nifty 50" find it, "50" and "5" do not.
  if ('nifty'.startsWith(q) || q.startsWith('nifty')) {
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
