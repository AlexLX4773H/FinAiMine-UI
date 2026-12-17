// A formula as a chart indicator. Two indicators are registered once (a line and a histogram) and every formula is one
// instance of them: the expression travels in `extendData`, so changing it, or previewing the next one, never needs a new
// registration. The calculation is a plain function of the rows the adapter builds, like the other FinAiMine indicators.
import { registerIndicator, type KLineData } from 'klinecharts';
import type { SavedFormula } from '../../lib/prefs/schema';
import { FORMULA_HISTOGRAM_ENGINE, FORMULA_LINE_ENGINE, formulaKind } from '../chart/indicators/catalog';
import type { FinaiFields } from '../chart/indicators/finaimine';
import { compile } from './compile';
import type { SeriesData } from './functions';

type Num = number | null;
type FormulaRow = KLineData & FinaiFields;

/** How a formula is painted and what it is calculated from. It reaches the library as the indicator's `extendData`. */
export interface FormulaStyle {
  expr: string;
  color: string;
  width: number;
  /**
   * The Nifty 50's closes by session timestamp, as for `vs Nifty` (a plain object, with `null` for a session that has
   * gone: the library merges `extendData` key by key).
   */
  nifty: Readonly<Record<number, Num>>;
  /** Counts the times the Nifty's closes were replaced: the library does not look at `extendData` by itself. */
  niftyVersion: number;
}

export interface FormulaResult {
  v: Num;
}

/**
 * The formula's value at every row. All of the history goes in, so a window's first bars are not warming up, and a
 * session with no prices is missing in every price series (the open, high and low a gap row holds are not figures).
 * What does not compile, or cannot be worked out, is a gap: never a zero.
 */
export function formulaCalc(rows: readonly FormulaRow[], expr: string, nifty: Readonly<Record<number, Num>>): FormulaResult[] {
  const none = () => rows.map((): FormulaResult => ({ v: null }));
  const compiled = compile(expr);
  if (!compiled.ok) return none();
  const price = (pick: (r: FormulaRow) => Num): Num[] => rows.map((r) => (r.gap ? null : pick(r)));
  // A fund's NAV is a close alone: its open, high and low are the close held for the chart, so a formula sees them as missing.
  const ohl = (pick: (r: FormulaRow) => Num): Num[] => rows.map((r) => (r.gap || r.closeOnly ? null : pick(r)));
  const data: SeriesData = {
    open: ohl((r) => r.open),
    high: ohl((r) => r.high),
    low: ohl((r) => r.low),
    close: price((r) => r.closeValue),
    volume: price((r) => r.volumeValue),
    delivery_pct: price((r) => r.delivery_pct),
    nifty: rows.map((r) => nifty[r.timestamp] ?? null),
  };
  try {
    return compiled.run(data).map((v): FormulaResult => ({ v: v !== null && Number.isFinite(v) ? v : null }));
  } catch {
    // The engine reports a bad formula as an error value, so anything thrown here is a fault of ours: the chart must go on.
    return none();
  }
}

interface UpdateCheck {
  calcParams: unknown;
  figures: unknown;
  calc: unknown;
  extendData?: unknown;
}

/**
 * When the library should calculate the formula again: its default never looks at `extendData`, where the expression and
 * the index are. A new colour or width only redraws.
 */
export function formulaShouldUpdate(prev: UpdateCheck, current: UpdateCheck): { calc: boolean; draw: boolean } {
  const was = (prev.extendData ?? {}) as Partial<FormulaStyle>;
  const now = (current.extendData ?? {}) as Partial<FormulaStyle>;
  const calc =
    JSON.stringify(prev.calcParams) !== JSON.stringify(current.calcParams) ||
    JSON.stringify(prev.figures) !== JSON.stringify(current.figures) ||
    prev.calc !== current.calc ||
    was.expr !== now.expr ||
    was.niftyVersion !== now.niftyVersion;
  return { calc, draw: true };
}

const paint = ({ indicator }: { indicator: { extendData: unknown } }) => indicator.extendData as FormulaStyle;

const done = { value: false };

/** Registers the line and the histogram with the library. Safe to call again: it registers once. */
export function registerFormulaIndicators(): void {
  if (done.value) return;
  done.value = true;
  const calc = (list: KLineData[], indicator: { extendData: unknown }): FormulaResult[] => {
    const { expr = '', nifty = {} } = (indicator.extendData ?? {}) as Partial<FormulaStyle>;
    return formulaCalc(list as FormulaRow[], expr, nifty);
  };
  registerIndicator<FormulaResult, number, FormulaStyle>({
    name: FORMULA_LINE_ENGINE,
    shortName: 'Formula',
    series: 'normal',
    precision: 2,
    figures: [{ key: 'v', title: 'Formula: ', type: 'line', styles: (params) => ({ color: paint(params).color, size: paint(params).width }) }],
    shouldUpdate: formulaShouldUpdate,
    calc,
  });
  registerIndicator<FormulaResult, number, FormulaStyle>({
    name: FORMULA_HISTOGRAM_ENGINE,
    shortName: 'Formula',
    series: 'normal',
    precision: 2,
    figures: [{ key: 'v', title: 'Formula: ', type: 'bar', baseValue: 0, styles: (params) => ({ color: paint(params).color }) }],
    shouldUpdate: formulaShouldUpdate,
    calc,
  });
}

/**
 * Makes the chart able to draw this formula, and answers with the kind a layout keeps it under (`formula:<name>`). The
 * drawing itself is shared by every formula, so this registers once and a second formula costs nothing.
 */
export function registerFormulaIndicator(formula: SavedFormula): string {
  registerFormulaIndicators();
  return formulaKind(formula.name);
}
