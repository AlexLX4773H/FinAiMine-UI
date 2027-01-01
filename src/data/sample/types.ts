// Shared shapes of the sample world, so the modules that build it don't import each other.

import type { FundDetail, FundNav, FundRow, IndexBar, NewsItem, StockDetail, StockHistory, StockRow, StockScoresResponse } from '../contract';
import type { UniverseStock } from './universe';

export const SAMPLE_SOURCE = 'sample';
export const SPARK_LEN = 30;

export type Series = (number | null)[];
export type Rand = () => number;

export interface StockSeries {
  info: UniverseStock;
  dates: string[];
  close: Series;
  open: Series;
  high: Series;
  low: Series;
  volume: Series;
  delivery: Series;
  deliveryAvg20: Series;
  spike: boolean[];
  /** Daily return in percent by date, used to tilt news sentiment towards the price move. */
  retByDate: Map<string, number>;
}

export interface StockData {
  row: StockRow;
  detail: StockDetail;
  history: StockHistory;
  scores: StockScoresResponse;
  lastSessionNews: number;
}

export interface FundData {
  row: FundRow;
  detail: FundDetail;
  nav: FundNav;
}

export interface World {
  niftyBars: IndexBar[];
  stocks: StockData[];
  stockBySymbol: Map<string, StockData>;
  funds: FundData[];
  fundByCode: Map<string, FundData>;
  news: NewsItem[];
}
