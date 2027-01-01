// Every indicator the chart offers, in one table: what it is called in the menu, what the chart library calls it,
// its default parameters, which pane it draws in and how many sessions it needs before it has a value. The adapter,
// the menu, the legends and the settings all read this, so a kind never means two things.
import type { IndicatorConfig } from '../../../lib/prefs/schema';
import type { TermId } from '../../glossary/terms';
import { seriesPalette } from '../theme';

export type IndicatorGroup = 'Trend' | 'Momentum' | 'Volume' | 'Volatility' | 'Fundamentals' | 'FinAiMine' | 'More' | 'My formulas';

/** The menu's order. The user's own formulas come after these, from their saved list rather than from this table. */
export const GROUPS: readonly IndicatorGroup[] = ['Trend', 'Momentum', 'Volume', 'Volatility', 'Fundamentals', 'FinAiMine', 'More'];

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
  /** How many bars it needs before every line it draws has a value, for these parameters. */
  warmup: (params: readonly number[]) => number;
  /** Figures that need more bars than the rest: the legend shows the others and says what this one is waiting for. */
  figureWarmup: Record<string, (params: readonly number[]) => number>;
  /** What the legend calls a figure, where the chart library's own name (`UP`, `DN`) is not the one to show. */
  figureLabels: Record<string, string>;
  /** Pairs of parameters that must be in order: `[lower, upper]` are indexes, and the value at `lower` must be below the one at `upper`. */
  ordered: Array<[number, number]>;
  /** The glossary entry its legend name explains itself with, when the entry still describes these parameters. */
  term?: TermId;
  /** The labels of a scale that never changes. Its pane keeps room above the top one, so a flat line is not under the legend. */
  fixedTicks?: readonly number[];
  /** Other words someone might search for. */
  keywords: string[];
  /** Whether the user can choose its colour, and whether its line width means anything. */
  colorable: boolean;
  widthable: boolean;
  /** Whether a new one is given the next colour of the series palette. Without, it draws in its own default until the user picks one. */
  autoColor: boolean;
}

const PERIOD: ParamBound = { min: 1, max: 500, integer: true };

const longest = (params: readonly number[]) => Math.max(1, ...params);

interface Spec
  extends Partial<
    Pick<
      CatalogEntry,
      | 'bounds'
      | 'fixedTicks'
      | 'warmup'
      | 'figureWarmup'
      | 'figureLabels'
      | 'ordered'
      | 'term'
      | 'source'
      | 'keywords'
      | 'colorable'
      | 'widthable'
      | 'autoColor'
    >
  > {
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
    autoColor: true,
    figureWarmup: {},
    figureLabels: {},
    ordered: [],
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
    kind: 'golden_cross',
    keywords: ['crossover', 'death cross', '50 200', 'moving average'],
    label: 'Golden Cross',
    group: 'Trend',
    defaults: [50, 200],
    paramLabels: ['Fast', 'Slow'],
    pane: 'price',
    source: 'custom',
    engineName: 'FINAI_GOLDEN_CROSS',
    ordered: [[0, 1]],
    figureLabels: { fast: 'Fast', slow: 'Slow' },
    term: 'golden_cross',
  }),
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
    figureLabels: { up: 'Upper', mid: 'Middle', dn: 'Lower' },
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
    // The signal line is the last to start: it is an average of the difference, which starts with the longer of the two.
    warmup: ([fast = 1, slow = 1, signal = 1]) => Math.max(fast, slow) + signal - 1,
    ordered: [[0, 1]],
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
    figureWarmup: { average: ([period = 1]) => period },
    figureLabels: { average: 'avg' },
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
    figureWarmup: { average: ([period = 1]) => period + 1 },
    figureLabels: { average: 'avg' },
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
    // The first true range needs no earlier close, so the average of `period` of them is the `period`th bar's.
    warmup: ([period = 1]) => period,
    term: 'atr_14',
  }),
  // Fundamentals
  entry({
    kind: 'piotroski',
    keywords: ['f-score', 'f score', 'fundamental', 'quality', 'annual'],
    label: 'Piotroski F-score',
    group: 'Fundamentals',
    defaults: [],
    paramLabels: [],
    pane: 'own',
    source: 'custom',
    engineName: 'FINAI_PIOTROSKI',
    fixedTicks: [1, 5, 9],
    warmup: () => 1,
    term: 'piotroski',
  }),
  entry({
    kind: 'magic_formula',
    keywords: ['greenblatt', 'rank', 'earnings yield', 'return on capital', 'fundamental'],
    label: 'Magic Formula',
    group: 'Fundamentals',
    defaults: [],
    paramLabels: [],
    pane: 'own',
    source: 'custom',
    engineName: 'FINAI_MAGIC_FORMULA',
    fixedTicks: [0, 50, 100],
    warmup: () => 1,
    term: 'magic_formula',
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
    // The day's figure is always there; only its 20-day average has to wait.
    warmup: () => 1,
    figureWarmup: { average: () => DELIVERY_WINDOW },
    figureLabels: { average: '20-day avg' },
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
    // Green above zero, red below: the sign is the colouring.
    colorable: false,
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
    // Silver until the user picks a colour (design 6.1): it is a comparison line, not one of their series.
    autoColor: false,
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
  entry({
    kind: 'ao',
    label: 'Awesome Oscillator',
    group: 'More',
    defaults: [5, 34],
    paramLabels: ['Short', 'Long'],
    pane: 'own',
    engineName: 'AO',
    ordered: [[0, 1]],
  }),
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
    warmup: ([period = 1, ...averages]) => period + Math.max(1, ...averages) - 1,
  }),
  entry({
    kind: 'dma',
    label: 'DMA',
    group: 'More',
    defaults: [10, 50, 10],
    paramLabels: ['Short', 'Long', 'Average'],
    pane: 'own',
    engineName: 'DMA',
    warmup: ([short = 1, long = 1, average = 1]) => Math.max(short, long) + average - 1,
    ordered: [[0, 1]],
  }),
  entry({
    kind: 'dmi',
    label: 'DMI',
    group: 'More',
    defaults: [14, 6],
    paramLabels: ['Period', 'Smoothing'],
    pane: 'own',
    engineName: 'DMI',
    // ADX smooths the directional index over `period`, itself built over `period`; ADXR averages ADX over `smoothing`.
    warmup: ([period = 1, smoothing = 1]) => 2 * period + smoothing - 2,
  }),
  entry({
    kind: 'emv',
    label: 'EMV',
    group: 'More',
    defaults: [14, 9],
    paramLabels: ['Period', 'Average'],
    pane: 'own',
    engineName: 'EMV',
    warmup: ([period = 1]) => period + 1,
  }),
  entry({
    kind: 'mtm',
    label: 'Momentum (MTM)',
    group: 'More',
    defaults: [12, 6],
    paramLabels: ['Period', 'Average'],
    pane: 'own',
    engineName: 'MTM',
    warmup: ([period = 1, average = 1]) => period + average,
  }),
  entry({ kind: 'pvt', label: 'PVT', group: 'More', defaults: [], paramLabels: [], pane: 'own', engineName: 'PVT', warmup: () => 2 }),
  entry({
    kind: 'psy',
    label: 'PSY',
    group: 'More',
    defaults: [12, 6],
    paramLabels: ['Period', 'Average'],
    pane: 'own',
    engineName: 'PSY',
    warmup: ([period = 1, average = 1]) => period + average - 1,
  }),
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
  entry({
    kind: 'trix',
    label: 'TRIX',
    group: 'More',
    defaults: [12, 9],
    paramLabels: ['Period', 'Average'],
    pane: 'own',
    engineName: 'TRIX',
    // Three smoothings of `period` each, then the average of the result.
    warmup: ([period = 1, average = 1]) => 3 * period + average - 3,
  }),
  entry({
    kind: 'vr',
    label: 'VR',
    group: 'More',
    defaults: [26, 6],
    paramLabels: ['Period', 'Average'],
    pane: 'own',
    engineName: 'VR',
    warmup: ([period = 1, average = 1]) => period + average - 1,
  }),
  entry({ kind: 'wr', label: 'Williams %R', group: 'More', defaults: [6, 10, 14], paramLabels: ['Period 1', 'Period 2', 'Period 3'], pane: 'own', engineName: 'WR' }),
];

const BY_KIND: ReadonlyMap<string, CatalogEntry> = new Map(CATALOG.map((e) => [e.kind, e]));

/** `undefined` for a kind this build does not know (a layout saved by a later version). */
export function catalogEntry(kind: string): CatalogEntry | undefined {
  return BY_KIND.get(kind);
}

/** A formula's kind is `formula:` and its name; it is not in the table, because the user makes these. */
export const FORMULA_PREFIX = 'formula:';
/** The id of the formula being written. It is never in the layout, so only the chart and the legend that labels it know it. */
export const FORMULA_PREVIEW_ID = 'finai_formula_preview';
/** The two indicators every formula is drawn by (`registerFormula.ts`): a line, or a histogram. The expression is in `extendData`. */
export const FORMULA_LINE_ENGINE = 'FINAI_FORMULA';
export const FORMULA_HISTOGRAM_ENGINE = 'FINAI_FORMULA_HIST';

export const formulaKind = (name: string): string => `${FORMULA_PREFIX}${name}`;
export const isFormulaKind = (kind: string): boolean => kind.startsWith(FORMULA_PREFIX);
export const formulaName = (kind: string): string => kind.slice(FORMULA_PREFIX.length);

/** What the menu, the legend and the settings know of an indicator on the chart: a table entry, or the formula it is. */
export function specFor(config: IndicatorConfig): CatalogEntry | undefined {
  if (!isFormulaKind(config.kind)) return catalogEntry(config.kind);
  const histogram = config.formula?.style === 'histogram';
  return entry({
    kind: config.kind,
    label: formulaName(config.kind),
    group: 'My formulas',
    defaults: [],
    paramLabels: [],
    pane: config.pane,
    engineName: histogram ? FORMULA_HISTOGRAM_ENGINE : FORMULA_LINE_ENGINE,
    source: 'custom',
    // How many bars it needs depends on what was typed; where it has too few it has gaps, which the legend shows as a dash.
    warmup: () => 1,
    widthable: !histogram,
  });
}

/** The name of an indicator for a legend or a menu: `SMA 50`, `MACD 12, 26, 9`, `Delivery %`. */
export function indicatorTitle(label: string, params: readonly number[]): string {
  return params.length === 0 ? label : `${label} ${params.join(', ')}`;
}

/** The palette's colours by name, in the order they are handed out (design 6.1). */
export const SERIES_NAMES: readonly string[] = ['Steel', 'Bronze', 'Orchid', 'Teal'];

/**
 * The next free colour in the series palette. Colours are handed out in order; once every one is in use the palette
 * starts again at the least-used. Gold, silver, up and down are never in it.
 */
export function nextSeriesColor(used: readonly string[], palette: readonly string[] = seriesPalette()): string {
  const counts = palette.map((colour) => used.filter((u) => u.toLowerCase() === colour.toLowerCase()).length);
  const least = Math.min(...counts);
  return palette[counts.indexOf(least)];
}

/** The colour a new indicator is given, or `null` when it has none of its own to give. The caller reads the palette from the tokens. */
export function colorForNew(spec: CatalogEntry, used: readonly string[], palette: readonly string[] = seriesPalette()): string | null {
  return spec.colorable && spec.autoColor ? nextSeriesColor(used, palette) : null;
}

/**
 * The colours of an indicator's lines, in order: the chosen one first, then the rest of the palette. The chosen colour is
 * left out of the rest, so two lines of one indicator never share it until there are more lines than colours. The chart
 * and the legend agree on these.
 */
export function lineColors(color: string | null, count: number, palette: readonly string[] = seriesPalette()): string[] {
  const first = color ?? palette[0];
  const others = palette.filter((p) => p.toLowerCase() !== first.toLowerCase());
  const rest = others.length > 0 ? others : [first];
  return Array.from({ length: count }, (_, i) => (i === 0 ? first : rest[(i - 1) % rest.length]));
}

/** The first problem with a parameter, in words that name the limit, or `null` when it is fine. */
export function paramError(bound: ParamBound, value: number): string | null {
  const range = `${bound.min} to ${bound.max}`;
  if (!Number.isFinite(value)) return `Enter a ${bound.integer ? 'whole ' : ''}number from ${range}`;
  if (bound.integer && !Number.isInteger(value)) return `Enter a whole number from ${range}`;
  if (value < bound.min || value > bound.max) return `Enter a ${bound.integer ? 'whole ' : ''}number from ${range}`;
  return null;
}

/**
 * The problem with each parameter, in words that name the limit or the rule, or `null` for one that is fine. A rule
 * between two parameters (a fast average shorter than the slow one) is shown on the first of the two.
 */
export function paramErrors(spec: CatalogEntry, values: readonly number[]): Array<string | null> {
  const errors = values.map((value, i) => paramError(spec.bounds[i], value));
  spec.ordered.forEach(([lower, upper]) => {
    if (errors[lower] !== null || errors[upper] !== null) return;
    if (values[lower] >= values[upper]) {
      errors[lower] = `${spec.paramLabels[lower]} must be less than ${spec.paramLabels[upper]} (${values[upper]})`;
    }
  });
  return errors;
}

/** A new indicator's saved settings: the defaults for its kind, in the given colour. */
export function newConfig(spec: CatalogEntry, id: string, color: string | null): IndicatorConfig {
  return { id, kind: spec.kind, params: spec.defaults.slice(), color, width: 1, visible: true, pane: spec.pane };
}
