import type { IntradayBar, IntradaySessions, StockIntraday } from '../contract';
import { NotFoundError } from '../errors';
import { toMs } from '../../lib/isoDate';
import { SAMPLE_AS_OF } from './dates';
import { gaussian, r2, rngFor } from './rng';
import { SAMPLE_SOURCE, type World } from './types';

const BARS_PER_SESSION = 75; // 09:15 to 15:25 IST inclusive, 5-minute intervals
const MARKET_OPEN_UTC_OFFSET_SEC = 3 * 3600 + 45 * 60; // 09:15 IST = 03:45 UTC

/**
 * Deterministic 5-minute intraday bars anchored at the sample world's last sessions.
 * Market is closed (`status: 'final'`, `next_refresh_at: null`) so sample mode never polls in the background.
 */
export function buildSampleIntraday(seed: number, world: World, symbol: string, sessions: IntradaySessions): StockIntraday {
  const stock = world.stockBySymbol.get(symbol.toUpperCase());
  if (!stock) throw new NotFoundError(`FinAiMine doesn't track ${symbol}.`);

  const dailyBars = stock.history.bars.slice(-sessions);
  const prevBar = stock.history.bars[stock.history.bars.length - sessions - 1];
  const prevClose = prevBar?.close ?? stock.detail.quote.prev_close ?? null;
  const sessionDates = dailyBars.map((b) => b.date);

  if (stock.row.close === null) {
    return {
      symbol: stock.row.symbol,
      source: SAMPLE_SOURCE,
      interval_min: 5,
      sessions: sessionDates,
      prev_close: prevClose,
      bars: [],
      market: 'closed',
      status: 'none',
      updated_at: null,
      next_refresh_at: null,
    };
  }

  const rand = rngFor(seed, `intraday:${stock.row.symbol}`);
  const bars: IntradayBar[] = [];
  for (const day of dailyBars) {
    if (day.open === null || day.close === null) continue;
    const dayStartSec = Math.floor(toMs(day.date) / 1000) + MARKET_OPEN_UTC_OFFSET_SEC;
    let price = day.open;
    const totalVol = day.volume ?? 100_000;
    const drift = (day.close - day.open) / BARS_PER_SESSION;
    for (let i = 0; i < BARS_PER_SESSION; i += 1) {
      const open = r2(price);
      const step = drift + (day.open * 0.0018) * gaussian(rand);
      const close = i === BARS_PER_SESSION - 1 ? day.close : r2(Math.max(1, open + step));
      const spread = Math.max(0.05, Math.abs(close - open) * 0.6 + day.open * 0.0007 * rand());
      const high = r2(Math.max(open, close) + spread);
      const low = r2(Math.max(0.05, Math.min(open, close) - spread));
      const uShape = 1.4 - 0.8 * Math.sin((i / (BARS_PER_SESSION - 1)) * Math.PI);
      const volume = Math.max(1, Math.round((totalVol / BARS_PER_SESSION) * uShape * (0.7 + rand() * 0.6)));
      bars.push({ t: dayStartSec + i * 300, open, high, low, close, volume });
      price = close;
    }
  }

  return {
    symbol: stock.row.symbol,
    source: SAMPLE_SOURCE,
    interval_min: 5,
    sessions: sessionDates,
    prev_close: prevClose,
    bars,
    market: 'closed',
    status: 'final',
    updated_at: `${SAMPLE_AS_OF}T15:30:00+05:30`,
    next_refresh_at: null,
  };
}
