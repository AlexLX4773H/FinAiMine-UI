/** The series a formula can read. Order matters: it breaks ties in "Did you mean". */
export const SERIES_NAMES = [
  'open',
  'high',
  'low',
  'close',
  'volume',
  'delivery_pct',
  'nifty',
] as const;

export type SeriesName = (typeof SERIES_NAMES)[number];

/** Aliases accepted by formulas so shared formulas work across countries (`index` reads the active country's benchmark). */
export const SERIES_ALIASES: Readonly<Record<string, SeriesName>> = {
  index: 'nifty',
};

export type SeriesData = Record<SeriesName, (number | null)[]>;

export interface FunctionSpec {
  name: string;
  arity: number;
  /** Shown in the argument-count error and in the editor's hints. */
  signature: string;
  /** One line, from the spec's function table. */
  description: string;
  /** Index of the `n` argument, which must be a whole-number literal; null if none. */
  lengthArg: number | null;
}

/**
 * Every function a formula can call. The parser validates against this table,
 * and the editor reads it for hints and autocomplete. Its order is also the
 * order used to break ties between equally close suggestions.
 */
export const FUNCTIONS: readonly FunctionSpec[] = [
  { name: 'sma', arity: 2, signature: 'sma(series, length)', description: 'Simple moving average over the last n bars.', lengthArg: 1 },
  { name: 'ema', arity: 2, signature: 'ema(series, length)', description: 'Exponential moving average, seeded with the first n bars average.', lengthArg: 1 },
  { name: 'rsi', arity: 2, signature: 'rsi(series, length)', description: 'Relative strength index, 0 to 100, smoothed the way the Data pipeline does.', lengthArg: 1 },
  { name: 'stdev', arity: 2, signature: 'stdev(series, length)', description: 'Sample standard deviation over the last n bars.', lengthArg: 1 },
  { name: 'highest', arity: 2, signature: 'highest(series, length)', description: 'Highest value over the last n bars.', lengthArg: 1 },
  { name: 'lowest', arity: 2, signature: 'lowest(series, length)', description: 'Lowest value over the last n bars.', lengthArg: 1 },
  { name: 'sum', arity: 2, signature: 'sum(series, length)', description: 'Sum over the last n bars.', lengthArg: 1 },
  { name: 'change', arity: 2, signature: 'change(series, length)', description: 'Value now minus the value n bars ago.', lengthArg: 1 },
  { name: 'pct_change', arity: 2, signature: 'pct_change(series, length)', description: 'Percent change over n bars (5 is 5%).', lengthArg: 1 },
  { name: 'ref', arity: 2, signature: 'ref(series, length)', description: 'The value n bars ago.', lengthArg: 1 },
  { name: 'atr', arity: 1, signature: 'atr(length)', description: 'Average true range: the simple average of the true range over n bars.', lengthArg: 0 },
  { name: 'abs', arity: 1, signature: 'abs(x)', description: 'Absolute value.', lengthArg: null },
  { name: 'min', arity: 2, signature: 'min(a, b)', description: 'The smaller of two values.', lengthArg: null },
  { name: 'max', arity: 2, signature: 'max(a, b)', description: 'The larger of two values.', lengthArg: null },
  { name: 'log', arity: 1, signature: 'log(x)', description: 'Natural logarithm. Missing where x is zero or negative.', lengthArg: null },
  { name: 'sqrt', arity: 1, signature: 'sqrt(x)', description: 'Square root. Missing where x is negative.', lengthArg: null },
  { name: 'if', arity: 3, signature: 'if(cond, a, b)', description: 'a where cond is not 0, otherwise b. Missing where cond is missing.', lengthArg: null },
];

export function findFunction(name: string): FunctionSpec | undefined {
  return FUNCTIONS.find((f) => f.name === name);
}

export function isSeriesName(name: string): name is SeriesName {
  return (SERIES_NAMES as readonly string[]).includes(name);
}

export function resolveSeriesName(name: string): SeriesName | null {
  if (isSeriesName(name)) return name;
  return Object.prototype.hasOwnProperty.call(SERIES_ALIASES, name) ? SERIES_ALIASES[name] : null;
}
