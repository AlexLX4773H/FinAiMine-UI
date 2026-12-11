// Every indicator the chart offers, in one table: what it is called in the menu, what the chart library calls it,
// its default parameters, which pane it draws in and how many sessions it needs before it has a value. The adapter,
// the menu, the legends and the settings all read this, so a kind never means two things.
import type { IndicatorConfig } from '../../../lib/prefs/schema';
import type { TermId } from '../../glossary/terms';
import { seriesPalette } from '../theme';

export type IndicatorGroup = 'Trend' | 'Momentum' | 'Volume' | 'Volatility' | 'FinAiMine' | 'More';

/** The menu's order. */
export const GROUPS: readonly IndicatorGroup[] = ['Trend', 'Momentum', 'Volume', 'Volatility', 'FinAiMine', 'More'];

export interface ParamBound {
  min: number;
  max: number;
  /** A whole number only, e.g. a count of sessions. */
  integer: boolean;
}

export interface CatalogEntry {
  /** What the saved layout stores. */
  kind: string;
  label: string;
  group: IndicatorGroup;
  defaults: number[];
  paramLabels: string[];
  pane: 'price' | 'own';
  /** `builtin` is the library's own calculation; `custom` is registered by FinAiMine (see `finaimine.ts`). */
  source: 'builtin' | 'custom';
  /** The name the chart library knows it by. */
  engineName: string;
  /** One per parameter. */
  bounds: ParamBound[];
  /** How many bars it needs before its first value, for these parameters. */
  warmup: (params: readonly number[]) => number;
  /** The glossary entry its legend name explains itself with, when the entry still describes these parameters. */
  term?: TermId;
  /** Other words someone might search for. */
  keywords: string[];
  /** Whether the user can choose its colour, and whether its line width means anything. */
  colorable: boolean;
  widthable: boolean;
}

const PERIOD: ParamBound = { min: 1, max: 500, integer: true };

const longest = (params: readonly number[]) => Math.max(1, ...params);

interface Spec extends Partial<Pick<CatalogEntry, 'bounds' | 'warmup' | 'term' | 'source' | 'keywords' | 'colorable' | 'widthable'>> {
  kind: string;
  label: string;
  group: IndicatorGroup;
  defaults: number[];
  paramLabels: string[];
  pane: 'price' | 'own';
  engineName: string;
}

function entry(spec: Spec): CatalogEntry {
  return {
    source: 'builtin',
    keywords: [],
    colorable: true,
    widthable: true,
    bounds: spec.defaults.map(() => PERIOD),
    warmup: longest,
    ...spec,
  };
}

/** The sessions the 20-day delivery average looks back over. */
export const DELIVERY_WINDOW = 20;

/** Section 9.1's table, with the library's own names (`KLINE_NOTES.md`): the spec's "SMA" is the library's `MA`. */
export const CATALOG: readonly CatalogEntry[] = [
  // Trend
  entry({ kind: 'sma',
    keywords: ['moving average', 'simple'], label: 'SMA', group: 'Trend', defaults: [20], paramLabels: ['Period'], pane: 'price', engineName: 'MA', term: 'sma' }),
  entry({ kind: 'ema',
    keywords: ['moving average', 'exponential'], label: 'EMA', group: 'Trend', defaults: [20], paramLabels: ['Period'], pane: 'price', engineName: 'EMA', term: 'ema' }),
  entry({
    kind: 'bollinger',
    keywords: ['bands', 'volatility'],
    label: 'Bollinger Bands',
    group: 'Trend',
    defaults: [20, 2],
    paramLabels: ['Period', 'Multiplier'],
    pane: 'price',
    engineName: 'BOLL',
    bounds: [PERIOD, { min: 0.1, max: 10, integer: false }],
    warmup: ([period = 1]) => period,
    term: 'bollinger_bands',
  }),
  entry({
    kind: 'sar',
    keywords: ['stop and reverse'],
    label: 'Parabolic SAR',
    group: 'Trend',
    defaults: [2, 2, 20],
    paramLabels: ['Start', 'Step', 'Maximum'],
    pane: 'price',
    engineName: 'SAR',
    bounds: [
      { min: 1, max: 100, integer: true },
      { min: 1, max: 100, integer: true },
      { min: 1, max: 100, integer: true },
    ],
    warmup: () => 2,
  }),
  // Momentum
  entry({
    kind: 'rsi',
    keywords: ['relative strength'],
    label: 'RSI',
    group: 'Momentum',
    defaults: [14],
    paramLabels: ['Period'],
    pane: 'own',
    engineName: 'RSI',
    warmup: ([period = 1]) => period + 1,
    term: 'rsi_14',
  }),
  entry({
    kind: 'macd',
    keywords: ['moving average convergence divergence'],
    label: 'MACD',
    group: 'Momentum',
    defaults: [12, 26, 9],
    paramLabels: ['Fast', 'Slow', 'Signal'],
    pane: 'own',
    engineName: 'MACD',
    warmup: ([, slow = 1, signal = 1]) => slow + signal - 1,
    term: 'macd',
  }),
  entry({
    kind: 'kdj',
    keywords: ['stochastic', 'kd'],
    label: 'Stochastic (KDJ)',
    group: 'Momentum',
    defaults: [9, 3, 3],
    paramLabels: ['Period', 'K smoothing', 'D smoothing'],
    pane: 'own',
    engineName: 'KDJ',
    warmup: ([period = 1]) => period,
  }),
  entry({ kind: 'cci', label: 'CCI', group: 'Momentum', defaults: [20], paramLabels: ['Period'], pane: 'own', engineName: 'CCI' }),
  entry({
    kind: 'roc',
    keywords: ['rate of change'],
    label: 'ROC',
    group: 'Momentum',
    // The library's own ROC has a second line, an average of the first; with one parameter that line has no value.
    defaults: [12, 6],
    paramLabels: ['Period', 'Average'],
    pane: 'own',
    engineName: 'ROC',
    warmup: ([period = 1, average = 1]) => period + average,
  }),
  // Volume: both are FinAiMine's own so that a session with no volume is a break, never a zero (KLINE_NOTES.md).
  entry({
    kind: 'volume',
    keywords: ['turnover'],
    label: 'Volume',
    group: 'Volume',
    defaults: [20],
    paramLabels: ['Average period'],
    pane: 'own',
    engineName: 'FINAI_VOL',
    source: 'custom',
    warmup: () => 1,
    term: 'volume',
  }),
  entry({
    kind: 'obv',
    keywords: ['on balance volume'],
    label: 'OBV',
    group: 'Volume',
    defaults: [30],
    paramLabels: ['Average period'],
    pane: 'own',
    engineName: 'FINAI_OBV',
    source: 'custom',
    warmup: () => 2,
  }),
  // Volatility
  entry({
    kind: 'atr',
    keywords: ['average true range'],
    label: 'ATR',
    group: 'Volatility',
    defaults: [14],
    paramLabels: ['Period'],
    pane: 'own',
    engineName: 'FINAI_ATR',
    source: 'custom',
    warmup: ([period = 1]) => period + 1,
    term: 'atr_14',
  }),
  // FinAiMine
  entry({
    kind: 'delivery_pct',
    widthable: false,
    keywords: ['delivered', 'deliverable'],
    label: 'Delivery %',
    group: 'FinAiMine',
    defaults: [],
    paramLabels: [],
    pane: 'own',
    engineName: 'FINAI_DELIVERY',
    source: 'custom',
    warmup: () => DELIVERY_WINDOW,
    term: 'delivery_pct',
  }),
  entry({
    kind: 'delivery_spikes',
    colorable: false,
    widthable: false,
    keywords: ['delivery spike', 'marker'],
    label: 'Delivery spikes',
    group: 'FinAiMine',
    defaults: [],
    paramLabels: [],
    pane: 'price',
    engineName: 'FINAI_SPIKES',
    source: 'custom',
    warmup: () => 1,
    term: 'delivery_spike',
  }),
  entry({
    kind: 'news_sentiment',
    widthable: false,
    keywords: ['news', 'score'],
    label: 'News sentiment',
    group: 'FinAiMine',
    defaults: [],
    paramLabels: [],
    pane: 'own',
    engineName: 'FINAI_SENTIMENT',
    source: 'custom',
    warmup: () => 1,
  }),
  entry({
    kind: 'vs_nifty',
    keywords: ['relative strength', 'index', 'nifty 50'],
    label: 'vs Nifty',
    group: 'FinAiMine',
    defaults: [],
    paramLabels: [],
    pane: 'own',
    engineName: 'FINAI_VS_NIFTY',
    source: 'custom',
    warmup: () => 1,
    term: 'vs_nifty',
  }),
  // More: the rest of the library's built-ins, with its own defaults. Not AVP (average price): it divides turnover by
// volume, and the warehouse has no turnover, so the library would draw it at 0.
  entry({ kind: 'ao', label: 'Awesome Oscillator', group: 'More', defaults: [5, 34], paramLabels: ['Short', 'Long'], pane: 'own', engineName: 'AO' }),
  entry({
    kind: 'bias',
    label: 'BIAS',
    group: 'More',
    defaults: [6, 12, 24],
    paramLabels: ['Period 1', 'Period 2', 'Period 3'],
    pane: 'own',
    engineName: 'BIAS',
  }),
  entry({ kind: 'bbi', label: 'BBI', group: 'More', defaults: [3, 6, 12, 24], paramLabels: ['Period 1', 'Period 2', 'Period 3', 'Period 4'], pane: 'price', engineName: 'BBI' }),
  entry({ kind: 'brar', label: 'BRAR', group: 'More', defaults: [26], paramLabels: ['Period'], pane: 'own', engineName: 'BRAR' }),
  entry({
    kind: 'cr',
    label: 'CR',
    group: 'More',
    defaults: [26, 10, 20, 40, 60],
    paramLabels: ['Period', 'Average 1', 'Average 2', 'Average 3', 'Average 4'],
    pane: 'own',
    engineName: 'CR',
  }),
  entry({ kind: 'dma', label: 'DMA', group: 'More', defaults: [10, 50, 10], paramLabels: ['Short', 'Long', 'Average'], pane: 'own', engineName: 'DMA' }),
  entry({ kind: 'dmi', label: 'DMI', group: 'More', defaults: [14, 6], paramLabels: ['Period', 'Smoothing'], pane: 'own', engineName: 'DMI' }),
  entry({ kind: 'emv', label: 'EMV', group: 'More', defaults: [14, 9], paramLabels: ['Period', 'Average'], pane: 'own', engineName: 'EMV' }),
  entry({ kind: 'mtm', label: 'Momentum (MTM)', group: 'More', defaults: [12, 6], paramLabels: ['Period', 'Average'], pane: 'own', engineName: 'MTM' }),
  entry({ kind: 'pvt', label: 'PVT', group: 'More', defaults: [], paramLabels: [], pane: 'own', engineName: 'PVT', warmup: () => 2 }),
  entry({ kind: 'psy', label: 'PSY', group: 'More', defaults: [12, 6], paramLabels: ['Period', 'Average'], pane: 'own', engineName: 'PSY' }),
  entry({
    kind: 'smoothed_ma',
    label: 'Smoothed average',
    group: 'More',
    defaults: [12, 2],
    paramLabels: ['Period', 'Weight'],
    pane: 'price',
    engineName: 'SMA',
    bounds: [PERIOD, { min: 1, max: 100, integer: true }],
    warmup: ([period = 1]) => period,
  }),
  entry({ kind: 'trix', label: 'TRIX', group: 'More', defaults: [12, 9], paramLabels: ['Period', 'Average'], pane: 'own', engineName: 'TRIX' }),
  entry({ kind: 'vr', label: 'VR', group: 'More', defaults: [26, 6], paramLabels: ['Period', 'Average'], pane: 'own', engineName: 'VR' }),
  entry({ kind: 'wr', label: 'Williams %R', group: 'More', defaults: [6, 10, 14], paramLabels: ['Period 1', 'Period 2', 'Period 3'], pane: 'own', engineName: 'WR' }),
];

const BY_KIND: ReadonlyMap<string, CatalogEntry> = new Map(CATALOG.map((e) => [e.kind, e]));

/** `undefined` for a kind this build does not know (a layout saved by a later version). */
export function catalogEntry(kind: string): CatalogEntry | undefined {
  return BY_KIND.get(kind);
}

/** The name of an indicator for a legend or a menu: `SMA 50`, `MACD 12, 26, 9`, `Delivery %`. */
export function indicatorTitle(label: string, params: readonly number[]): string {
  return params.length === 0 ? label : `${label} ${params.join(', ')}`;
}

/** The palette's colours by name, in the order they are handed out (design 6.1). */
export const SERIES_NAMES: readonly string[] = ['Steel', 'Copper', 'Orchid', 'Ice'];

/**
 * The next free colour in the series palette. Colours are handed out in order; once every one is in use the palette
 * starts again at the least-used. Gold, silver, up and down are never in it.
 */
export function nextSeriesColor(used: readonly string[]): string {
  const palette = seriesPalette();
  const counts = palette.map((colour) => used.filter((u) => u.toLowerCase() === colour.toLowerCase()).length);
  const least = Math.min(...counts);
  return palette[counts.indexOf(least)];
}

/** The colours of an indicator's lines, in order: the chosen one first, then the palette. The chart and the legend agree on these. */
export function lineColors(color: string | null, count: number, palette: readonly string[] = seriesPalette()): string[] {
  return Array.from({ length: count }, (_, i) => (i === 0 && color ? color : palette[i % palette.length]));
}

/** The first problem with a parameter, in words that name the limit, or `null` when it is fine. */
export function paramError(bound: ParamBound, value: number): string | null {
  const range = `${bound.min} to ${bound.max}`;
  if (!Number.isFinite(value)) return `Enter a ${bound.integer ? 'whole ' : ''}number from ${range}`;
  if (bound.integer && !Number.isInteger(value)) return `Enter a whole number from ${range}`;
  if (value < bound.min || value > bound.max) return `Enter a ${bound.integer ? 'whole ' : ''}number from ${range}`;
  return null;
}

/** A new indicator's saved settings: the defaults for its kind, in the given colour. */
export function newConfig(spec: CatalogEntry, id: string, color: string | null): IndicatorConfig {
  return { id, kind: spec.kind, params: spec.defaults.slice(), color, width: 1, visible: true, pane: spec.pane };
}
