// The plain-data side of a drawing (design 9.2): what is saved, how saved data is checked, what a measure says. No
// library and no React here, so all of it is tested directly.
import { COUNTRIES, type Country } from '../../app/country/country';
import { moneyFor } from '../../lib/money';
import type { DrawingsKey } from '../../lib/prefs/schema';
import { MEASURE_OVERLAY, RECT_OVERLAY, TEXT_OVERLAY } from './overlays/names';

// ---- What is saved -------------------------------------------------------------------------------------------------

/** The most drawings kept for one stock, and the most characters in a note: a saved value must not grow without end. */
export const MAX_DRAWINGS = 200;
export const MAX_NOTE_LENGTH = 120;

/** A drawing as saved: where it is by time and price (never by data index), and how it looks. */
export interface SavedDrawing {
  name: string;
  points: { timestamp: number; value: number }[];
  styles?: Record<string, unknown>;
  /** A text note's words. Plain text: it is drawn on the canvas and never put in the page as HTML. */
  extendData?: string;
}

/** What the library keeps of a drawing (more than is saved). */
export interface OverlayLike {
  name: string;
  points: ReadonlyArray<{ timestamp?: number; value?: number; dataIndex?: number }>;
  styles?: unknown;
  extendData?: unknown;
}

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The keys of a style that are the drawing's own. The point style (the handles) is the selection's, so it is never saved. */
const SAVED_STYLE_KEYS = ['line', 'rect', 'polygon', 'text'] as const;

function keepStyles(styles: unknown): Record<string, unknown> | undefined {
  if (!isRecord(styles)) return undefined;
  const kept: Record<string, unknown> = {};
  for (const key of SAVED_STYLE_KEYS) {
    if (isRecord(styles[key])) kept[key] = { ...styles[key] };
  }
  return Object.keys(kept).length > 0 ? kept : undefined;
}

/** A library overlay as plain saved data. A point keeps its timestamp and price and nothing that depends on the bars on screen. */
export function serialiseOverlay(o: OverlayLike): SavedDrawing {
  const saved: SavedDrawing = {
    name: o.name,
    points: o.points.map((p) => ({ timestamp: p.timestamp as number, value: p.value as number })),
  };
  const styles = keepStyles(o.styles);
  if (styles) saved.styles = styles;
  if (typeof o.extendData === 'string') saved.extendData = o.extendData;
  return saved;
}

/** How many points a drawing of this name has: the one it cannot be made with fewer of. */
const POINTS: Readonly<Record<string, number>> = {
  segment: 2,
  rayLine: 2,
  straightLine: 2,
  horizontalStraightLine: 1,
  horizontalRayLine: 2,
  verticalStraightLine: 1,
  parallelStraightLine: 3,
  fibonacciLine: 2,
  [RECT_OVERLAY]: 2,
  [TEXT_OVERLAY]: 1,
  [MEASURE_OVERLAY]: 2,
};

/** True for the name of a drawing this app can make. */
export function isDrawingName(name: string): boolean {
  return POINTS[name] !== undefined;
}

/** Saved data that is a drawing this app can make: a known name, the right number of finite points, plain words. */
export function isSavedDrawing(value: unknown): value is SavedDrawing {
  if (!isRecord(value) || typeof value.name !== 'string') return false;
  const needed = POINTS[value.name];
  if (needed === undefined || !Array.isArray(value.points) || value.points.length !== needed) return false;
  if (!value.points.every((p) => isRecord(p) && isFiniteNumber(p.timestamp) && isFiniteNumber(p.value))) return false;
  if (value.styles !== undefined && !isRecord(value.styles)) return false;
  if (value.name === TEXT_OVERLAY) return typeof value.extendData === 'string' && value.extendData.trim() !== '';
  return value.extendData === undefined;
}

/** What may be drawn from saved data: anything that is not a drawing is left out, so old or damaged data never reaches the chart. */
export function sanitiseDrawings(list: unknown): SavedDrawing[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter(isSavedDrawing)
    .slice(0, MAX_DRAWINGS)
    .map((d) => {
      const clean: SavedDrawing = { name: d.name, points: d.points.map((p) => ({ timestamp: p.timestamp, value: p.value })) };
      const styles = keepStyles(d.styles);
      if (styles) clean.styles = styles;
      if (d.name === TEXT_OVERLAY && typeof d.extendData === 'string') clean.extendData = d.extendData.slice(0, MAX_NOTE_LENGTH);
      return clean;
    });
}

/** True when two lists of drawings are the same, so a step that changed nothing is not a step. */
export function sameDrawings(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** The saved key for a stock's drawings (contract: `drawings:<SYMBOL>`; a fund passes `fundDrawingsOwner(code)`). Drawings belong to the instrument, not to a layout. */
export function drawingsKey(symbol: string): DrawingsKey {
  return `drawings:${symbol.trim().toUpperCase()}`;
}

// ---- Measure ---------------------------------------------------------------------------------------------------------

export type BarUnit = 'session' | 'week' | 'month';

export interface MeasureReadout {
  change: string;
  percent: string;
  span: string;
}

/** The index of the bar nearest in time, by binary search over bars in order of time. `-1` for no bars. */
export function nearestIndex(bars: ReadonlyArray<{ timestamp: number }>, timestamp: number): number {
  if (bars.length === 0) return -1;
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].timestamp < timestamp) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(bars[lo - 1].timestamp - timestamp) <= Math.abs(bars[lo].timestamp - timestamp)) return lo - 1;
  return lo;
}

/**
 * What a price range measure says between two points: the move in the market's currency and in percent of the first price (both signed,
 * a minus is U+2212, a missing figure is a dash, the bar count too when the chart has no bars to count by) and how many bars on. A bar is a session in a daily view, a week in a weekly one.
 */
export function measureReadout(
  from: { value: number },
  to: { value: number },
  bars: number | null,
  unit: BarUnit = 'session',
  /** Decimals of the move: the chart's own price precision (2 for a price, 4 for a NAV). The percent is always 2. */
  precision = 2,
  country: Country = COUNTRIES.in,
): MeasureReadout {
  const money = moneyFor(country);
  const change = to.value - from.value;
  const percent = from.value === 0 ? null : (change / from.value) * 100;
  const n = bars === null ? null : Math.abs(bars);
  return {
    change: `\u0394${country.currencySymbol} ${money.signedNum(change, precision)}`,
    percent: `\u0394% ${money.pct(percent, 2)}`,
    span: n === null ? '\u2014' : `${n} ${unit}${n === 1 ? '' : 's'}`,
  };
}
