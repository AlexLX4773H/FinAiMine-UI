/**
 * Every column the screener can show, in the order it shows them (design §8.2). The ids are also the sort ids in the
 * URL (`?s=ret_1m_pct:desc`) and the ids saved in `prefs.screenerColumns`. The watchlist star is not here: it is
 * always the first column and is not a choice.
 */
export const SCREENER_COLUMN_IDS = [
  'symbol',
  'name',
  'close',
  'ret_1d_pct',
  'ret_1w_pct',
  'ret_1m_pct',
  'ret_1y_pct',
  'excess_1m_pts',
  'rsi_14',
  'delivery_pct',
  'sentiment_7d',
  'model',
  'pe',
  'market_cap',
  'volatility_20d_pct',
  'pos_52w',
  'f_score',
  'magic_rank',
  'spark_30',
] as const;

export type ScreenerColumnId = (typeof SCREENER_COLUMN_IDS)[number];

export function isScreenerColumnId(id: string): id is ScreenerColumnId {
  return (SCREENER_COLUMN_IDS as readonly string[]).includes(id);
}
