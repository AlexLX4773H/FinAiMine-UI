// Assembles the whole sample world from one seed.

import type { DateRange } from '../contract';
import { sessionDates } from './dates';
import { buildFund } from './funds';
import { buildNews } from './news';
import { byText, gaussian, rngFor, walk } from './rng';
import { buildSampleScoresMap, indiaScoreTargets } from './scores';
import { buildSeries, buildStock } from './stocks';
import type { World } from './types';
import { SAMPLE_FUNDS, SAMPLE_STOCKS } from './universe';

const NIFTY_SESSIONS = 1565; // about 6 years
const STOCK_SESSIONS = 780; // about 3 years

export function buildWorld(seed: number): World {
  const allDates = sessionDates(NIFTY_SESSIONS);
  const nr = rngFor(seed, 'nifty');
  const niftyLog = allDates.map(() => 0.0003 + 0.0085 * (nr() < 0.03 ? 2.2 : 1) * gaussian(nr));
  const niftyClose = walk(niftyLog, 24000 + nr() * 3000, 2);

  const stockDates = allDates.slice(-STOCK_SESSIONS);
  const series = SAMPLE_STOCKS.map((info) => buildSeries(seed, info, stockDates, niftyLog));
  const scoresBySymbol = buildSampleScoresMap(
    seed,
    'in',
    indiaScoreTargets(SAMPLE_STOCKS.map((info) => info.symbol)),
  );
  const news = buildNews(seed, series);
  const stocks = series
    .map((s) => buildStock(seed, s, news, allDates, niftyClose, scoresBySymbol.get(s.info.symbol)!))
    .sort((a, b) => byText(a.row.symbol, b.row.symbol));
  const funds = SAMPLE_FUNDS.map((f) => buildFund(seed, f, allDates, niftyLog)).sort((a, b) =>
    byText(a.row.name, b.row.name),
  );
  return {
    niftyBars: allDates.map((date, i) => ({ date, close: niftyClose[i] })),
    stocks,
    stockBySymbol: new Map(stocks.map((s) => [s.row.symbol, s])),
    funds,
    fundByCode: new Map(funds.map((f) => [f.row.code, f])),
    news,
  };
}

export function inRange<T extends { date: string }>(items: T[], range?: DateRange): T[] {
  return items.filter((x) => (!range?.from || x.date >= range.from) && (!range?.to || x.date <= range.to));
}
