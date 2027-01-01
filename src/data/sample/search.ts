// GET /api/search.

import type { SearchResponse, SearchResult } from '../contract';
import { sampleIndexes } from './overview';
import type { World } from './types';

/** A word-prefix match: "ban" and "bank" match "HDFC Bank", "ank" does not. */
const wordPrefix = (name: string, q: string) => ` ${name.toLowerCase()}`.includes(` ${q}`);

const INDEX_SEARCH_ENTRIES: readonly { id: string; name: string; aliases: readonly string[] }[] = [
  { id: 'nifty50', name: 'NIFTY 50', aliases: ['nifty 50', 'nifty50'] },
  { id: 'niftybank', name: 'Bank Nifty', aliases: ['bank nifty', 'nifty bank', 'banknifty', 'niftybank'] },
  { id: 'sensex', name: 'SENSEX', aliases: ['sensex', 'bse sensex'] },
];

export function search(world: World, raw: string): SearchResponse {
  const q = raw.trim().toLowerCase();
  if (q === '') return { results: [] };
  const results: SearchResult[] = [];
  const byId = new Map(sampleIndexes(world).map((idx) => [idx.id, idx]));
  for (const entry of INDEX_SEARCH_ENTRIES) {
    if (!entry.aliases.some((alias) => alias.startsWith(q))) continue;
    const idx = byId.get(entry.id);
    if (!idx) continue;
    results.push({
      kind: 'index',
      id: entry.id,
      name: entry.name,
      last: idx.close,
      ret_1d_pct: idx.change_pct,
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
