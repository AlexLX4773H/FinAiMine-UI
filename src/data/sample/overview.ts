// GET /api/market/overview.

import type { IndexBar, MarketIndexOverview, MarketOverview, StockModel, StockRow, TopEstimate } from '../contract';
import { shiftMonths } from '../../lib/isoDate';
import { SAMPLE_AS_OF } from './dates';
import { byText, median, r2 } from './rng';
import { dailyCounts, mostCovered } from './news';
import { diff, previousReturn, returnsMap } from './returns';
import { SAMPLE_SOURCE, type World } from './types';

const SAMPLE_NIFTYBANK_SYMBOLS = new Set([
  'AXISBANK',
  'HDFCBANK',
  'ICICIBANK',
  'INDUSINDBK',
  'KOTAKBANK',
  'SBIN',
]);

const SAMPLE_SENSEX_SYMBOLS = new Set([
  'ADANIPORTS',
  'ASIANPAINT',
  'AXISBANK',
  'BAJAJ-AUTO',
  'BAJAJFINSV',
  'BAJFINANCE',
  'BEL',
  'BHARTIARTL',
  'ETERNAL',
  'HCLTECH',
  'HDFCBANK',
  'HINDUNILVR',
  'ICICIBANK',
  'INFY',
  'ITC',
  'KOTAKBANK',
  'LT',
  'M&M',
  'MARUTI',
  'NTPC',
  'POWERGRID',
  'RELIANCE',
  'SBIN',
  'SUNPHARMA',
  'TATASTEEL',
  'TCS',
  'TECHM',
  'TITAN',
  'TRENT',
  'ULTRACEMCO',
]);

function indexOverviewFromBars(id: string, name: string, bars: readonly IndexBar[]): MarketIndexOverview {
  const closes = bars.map((b) => b.close);
  const last = bars[bars.length - 1];
  const prev = bars.length > 1 ? bars[bars.length - 2] : undefined;
  return {
    id,
    name,
    close: last?.close ?? null,
    change: last && prev ? diff(last.close, prev.close) : null,
    change_pct: previousReturn(closes),
    date: last?.date ?? null,
    bars_1y: last ? bars.filter((b) => b.date >= shiftMonths(last.date, -12)) : [],
  };
}

function derivedIndexBars(base: readonly IndexBar[], scale: number, waveAmp: number, wavePeriod: number): IndexBar[] {
  return base.map((b, i) => ({
    date: b.date,
    close: b.close === null ? null : r2(b.close * (scale + waveAmp * Math.sin(i / wavePeriod))),
  }));
}

/** Deterministic India registry indexes in display order, built without touching the base Nifty series. */
export function sampleIndexes(world: World): MarketIndexOverview[] {
  const nifty = world.niftyBars;
  return [
    indexOverviewFromBars('nifty50', 'Nifty 50', nifty),
    indexOverviewFromBars('niftybank', 'Bank Nifty', derivedIndexBars(nifty, 2.12, 0.04, 45)),
    indexOverviewFromBars('sensex', 'SENSEX', derivedIndexBars(nifty, 3.28, 0.02, 60)),
  ];
}

function sampleMapsFor(symbol: string): string[] {
  const maps = ['nifty50'];
  if (SAMPLE_NIFTYBANK_SYMBOLS.has(symbol)) maps.push('niftybank');
  if (SAMPLE_SENSEX_SYMBOLS.has(symbol)) maps.push('sensex');
  return maps;
}

interface Estimate {
  row: StockRow;
  model: StockModel;
}

export function overview(world: World): MarketOverview {
  const rows = world.stocks.map((s) => s.row);
  const bars = world.niftyBars;
  const closes = bars.map((b) => b.close);
  const last = bars[bars.length - 1];
  const sessionNews = world.news.filter((a) => a.published_at_ist.startsWith(SAMPLE_AS_OF));
  const ret = (r: StockRow) => r.ret_1d_pct as number;
  const spikeRatio = (r: StockRow) => (r.delivery_pct as number) / (r.delivery_avg_20_pct as number);
  const estimates: Estimate[] = world.stocks.flatMap((s) =>
    s.detail.model ? [{ row: s.row, model: s.detail.model }] : [],
  );
  const beating = estimates.filter((x) => x.model.beats_baseline);
  const toTop = (x: Estimate): TopEstimate => ({
    symbol: x.row.symbol,
    name: x.row.name,
    predicted_return_pct: x.model.predicted_return_pct,
    implied_close: x.model.implied_close,
  });
  const predicted = (x: Estimate) => x.model.predicted_return_pct;

  const indexes = sampleIndexes(world);
  const nifty = {
    close: last.close,
    change: diff(last.close, bars[bars.length - 2].close),
    change_pct: previousReturn(closes),
    date: last.date,
    bars_1y: bars.filter((b) => b.date >= shiftMonths(last.date, -12)),
  };

  return {
    as_of: SAMPLE_AS_OF,
    source: SAMPLE_SOURCE,
    nifty,
    indexes,
    breadth: {
      up: rows.filter((r) => (r.ret_1d_pct ?? 0) > 0).length,
      down: rows.filter((r) => (r.ret_1d_pct ?? 0) < 0).length,
      unchanged: rows.filter((r) => r.ret_1d_pct === 0).length,
      missing: rows.filter((r) => r.ret_1d_pct === null).length,
      delivery_spikes: rows.filter((r) => r.delivery_spike).length,
    },
    movers: {
      gainers: rows
        .filter((r) => r.ret_1d_pct !== null && ret(r) > 0)
        .sort((a, b) => ret(b) - ret(a))
        .slice(0, 10),
      losers: rows
        .filter((r) => r.ret_1d_pct !== null && ret(r) < 0)
        .sort((a, b) => ret(a) - ret(b))
        .slice(0, 10),
      delivery_spikes: rows
        .filter((r) => r.delivery_spike)
        .sort((a, b) => spikeRatio(b) - spikeRatio(a))
        .slice(0, 10),
      most_news: world.stocks
        .filter((s) => s.lastSessionNews > 0)
        .sort((a, b) => b.lastSessionNews - a.lastSessionNews || byText(a.row.symbol, b.row.symbol))
        .slice(0, 10)
        .map((s) => s.row),
    },
    map: world.stocks.map((s) => {
      const stockBars = s.history.bars;
      return {
        symbol: s.row.symbol,
        name: s.row.name,
        market_cap: s.row.market_cap,
        ret_1d_pct: s.row.ret_1d_pct,
        returns_pct: returnsMap(
          stockBars.map((b) => b.date),
          stockBars.map((b) => b.close),
        ),
        maps: sampleMapsFor(s.row.symbol),
      };
    }),
    sentiment: {
      last_session: {
        bullish: sessionNews.filter((a) => a.sentiment_label === 'bullish').length,
        bearish: sessionNews.filter((a) => a.sentiment_label === 'bearish').length,
        neutral: sessionNews.filter((a) => a.sentiment_label === 'neutral').length,
      },
      daily_14: dailyCounts(world.news, SAMPLE_AS_OF, 14),
      most_covered: mostCovered(sessionNews, 5),
    },
    model: {
      as_of_date: SAMPLE_AS_OF,
      rows_total: estimates.length,
      rows_beating: beating.length,
      test_direction_accuracy_pct: median(estimates.map((x) => x.model.test_direction_accuracy_pct as number)),
      baseline_direction_accuracy_pct: median(estimates.map((x) => x.model.baseline_direction_accuracy_pct as number)),
      top_up: estimates
        .filter((x) => predicted(x) > 0)
        .sort((a, b) => predicted(b) - predicted(a))
        .slice(0, 5)
        .map(toTop),
      top_down: estimates
        .filter((x) => predicted(x) < 0)
        .sort((a, b) => predicted(a) - predicted(b))
        .slice(0, 5)
        .map(toTop),
    },
  };
}
