// Compare overlays on the KLineChart adapter (design 9.4). See KLINE_NOTES.md, "Compare (Task 17)".
//
// The percent axis and the compare lines share one base so they can never disagree. The library's own `percentage` axis
// bases on the close of `getVisibleRange().from`, which runs a bar or more off the left edge, and its lines cannot follow
// the view (an indicator's results are calculated a turn after the view moves). So the adapter takes the axis over:
//
//  - `compareFrame` is the one place that says where the view starts and what the base close is;
//  - the axis (`createRange`) and the lines (`draw`) both read it, in the same frame, from the same chart state;
//  - the lines are drawn from the raw closes at draw time, rebased to the bar at the left edge, so a pan or a zoom moves
//    them with the axis and nothing is ever calculated late.
import {
  registerIndicator,
  registerYAxis,
  type AxisCreateRangeParams,
  type AxisRange,
  type Chart,
  type IndicatorDrawParams,
} from 'klinecharts';
import { pct } from '../../lib/format';
import type { CompareReadout, CompareSeries } from './engine';
import { alignToBars, firstVisibleIndex, pctChange, referenceIndex } from './compare';
import { ticksClearOfLastPrice } from './kline.axisTicks';
import { toIso } from './kline.dates';

export const COMPARE_INDICATOR = 'FINAI_COMPARE';
export const COMPARE_ID = 'finai_compare';
export const COMPARE_AXIS = 'finai_percentage';
const PRICE_PANE = 'candle_pane';
const LINE_WIDTH = 2;
const DASH: readonly number[] = [6, 4];

/** What the adapter needs of a bar: `Row` in `kline.ts` is one. */
export interface CompareRow {
  timestamp: number;
  /** Held at the last real close for a bar with none. This is what the library bases its percent axis on. */
  close: number;
  closeValue: number | null;
  gap: boolean;
}

/** One compared line as the library keeps it. Closes are by bar timestamp: a plain object, since the library clones a `Map` empty. */
export interface CompareLine {
  color: string;
  dashed: boolean;
  closes: Record<number, number | null>;
}

/** The indicator's `extendData`. The library merges a new one into the old key by key, so what is gone is sent as `null`. */
export interface CompareExtend {
  version: number;
  lines: Record<string, CompareLine | null>;
}

/** Where the view is, as the axis and the lines both need it. */
export interface CompareFrame {
  /** The first bar on screen: the 0% of the axis. */
  first: number;
  /** The library's range, which includes a bar or two off either edge. */
  from: number;
  to: number;
  /** The close at `first`. */
  base: number;
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The one definition of the base. Both the axis and the lines call it, so they cannot read different bars. */
export function compareFrame(chart: Chart): CompareFrame | null {
  const { from, to } = chart.getVisibleRange();
  const list = chart.getDataList() ?? [];
  if (list.length === 0 || to <= from) return null;
  const first = firstVisibleIndex(from, to, (index) => {
    const at = chart.convertToPixel({ dataIndex: index }, { paneId: PRICE_PANE }) as { x?: number } | undefined;
    return isNumber(at?.x) ? at.x : null;
  });
  const base = list[first]?.close;
  return isNumber(base) && base !== 0 ? { first, from, to, base } : null;
}

function linesOf(chart: Chart): Record<string, CompareLine | null> {
  const indicator = chart.getIndicators({ id: COMPARE_ID })[0];
  return ((indicator?.extendData ?? {}) as Partial<CompareExtend>).lines ?? {};
}

/** A compare line's % at each bar from `frame.from`: the reference is its first close from the bar at the left edge on. */
function percentages(
  line: CompareLine,
  timestamps: (index: number) => number | undefined,
  frame: CompareFrame,
): { at: (index: number) => number | null; hasData: boolean } {
  const closeAt = (index: number): number | null => {
    const ts = timestamps(index);
    return ts === undefined ? null : (line.closes[ts] ?? null);
  };
  const ref = referenceIndex(closeAt, frame.first, frame.to - 1);
  const reference = ref < 0 ? null : closeAt(ref);
  return { at: (index) => pctChange(closeAt(index), reference), hasData: ref >= 0 };
}

/** The price at which a % of the base sits: the axis is linear in price, so this is where the axis reads that %. */
const priceAt = (base: number, percent: number): number => base * (1 + percent / 100);

/** The library's percentage axis, with the one change that the compare lines are in its range and the figures are signed. */
function createRange({ chart, defaultRange }: AxisCreateRangeParams): AxisRange {
  const frame = compareFrame(chart);
  if (!frame) return defaultRange;
  const list = chart.getDataList();
  let { from, to } = defaultRange;
  Object.values(linesOf(chart)).forEach((line) => {
    if (!line) return;
    const { at, hasData } = percentages(line, (i) => list[i]?.timestamp, frame);
    if (!hasData) return;
    for (let i = frame.from; i < frame.to; i += 1) {
      const p = at(i);
      if (p === null) continue;
      const price = priceAt(frame.base, p);
      from = Math.min(from, price);
      to = Math.max(to, price);
    }
  });
  const realFrom = ((from - frame.base) / frame.base) * 100;
  const realTo = ((to - frame.base) / frame.base) * 100;
  const realRange = realTo - realFrom;
  return { from, to, range: to - from, realFrom, realTo, realRange, displayFrom: realFrom, displayTo: realTo, displayRange: realRange };
}

function drawLines({ ctx, chart, indicator, xAxis, yAxis }: IndicatorDrawParams<Record<string, never>, number, CompareExtend>): boolean {
  const frame = compareFrame(chart);
  if (!frame) return false;
  const list = chart.getDataList();
  ctx.save();
  ctx.lineWidth = LINE_WIDTH;
  ctx.lineJoin = 'round';
  Object.values(indicator.extendData?.lines ?? {}).forEach((line) => {
    if (!line) return;
    const { at, hasData } = percentages(line, (i) => list[i]?.timestamp, frame);
    if (!hasData) return;
    ctx.strokeStyle = line.color;
    ctx.setLineDash(line.dashed ? [...DASH] : []);
    ctx.beginPath();
    // A bar with no close lifts the pen: a gap is a gap, never a join across it.
    let down = false;
    for (let i = frame.from; i < frame.to; i += 1) {
      const p = at(i);
      if (p === null) {
        down = false;
        continue;
      }
      const x = xAxis.convertToPixel(i);
      const y = yAxis.convertToPixel(priceAt(frame.base, p));
      if (down) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      down = true;
    }
    ctx.stroke();
  });
  ctx.restore();
  // The lines are the whole picture; the indicator has no figure of its own.
  return true;
}

let registered = false;
/** The library registers an axis once for the whole page; the chart being made says how its numbers are grouped. */
let axisLocale: string | undefined;

/** Registers the compare indicator and the percent axis with the library. Safe to call again. */
export function registerCompare(locale?: string): void {
  axisLocale = locale;
  if (registered) return;
  registered = true;
  registerYAxis({
    name: COMPARE_AXIS,
    minSpan: () => 0.01,
    displayValueToText: (value) => pct(value, 2, axisLocale),
    valueToRealValue: (value, { range }) =>
      range.range === 0 ? range.realFrom : ((value - range.from) / range.range) * range.realRange + range.realFrom,
    realValueToValue: (value, { range }) =>
      range.realRange === 0 ? range.from : ((value - range.realFrom) / range.realRange) * range.range + range.from,
    createRange,
  });
  registerIndicator<Record<string, never>, number, CompareExtend>({
    name: COMPARE_INDICATOR,
    shortName: 'Compare',
    series: 'price',
    precision: 2,
    figures: [],
    calc: (list) => list.map(() => ({})),
    // Nothing is calculated: the lines are drawn from the raw closes, against the view as it is when they are drawn. A new
    // `extendData` (a series arrived, was taken off) only needs to be painted, and the axis range read again.
    shouldUpdate: () => ({ calc: false, draw: true }),
    draw: drawLines,
  });
}

export interface Compare {
  /** The series to show, matched to these rows. An empty list shows none. Returns the axis the price pane should use. */
  set(series: readonly CompareSeries[], rows: readonly CompareRow[]): void;
  /** The same series matched to new rows (the bar size or the bars changed). */
  refresh(rows: readonly CompareRow[]): void;
  /** The series' % at a bar (the last bar of the range when `null`, as the price legend reads), or `null` when none is compared or nothing is on screen. */
  readout(index: number | null): CompareReadout | null;
  /** Whether any series is compared. */
  active(): boolean;
}

/** The compare state of one chart: what is compared, matched to the bars, and what the legend reads. */
export function createCompare(chart: Chart): Compare {
  let series: readonly CompareSeries[] = [];
  let rows: readonly CompareRow[] = [];
  let aligned = new Map<string, (number | null)[]>();
  // The timestamps each line was last sent for, so a session that has gone is sent as `null` (the library merges).
  const sent = new Map<string, Set<number>>();
  let version = 0;
  // Made once, empty: it draws nothing until there are lines. The price pane is where its lines share the axis.
  chart.createIndicator(
    { name: COMPARE_INDICATOR, id: COMPARE_ID, paneId: PRICE_PANE, extendData: { version, lines: {} } satisfies CompareExtend },
    true,
  );

  const push = () => {
    const dates = rows.map((r) => toIso(r.timestamp));
    aligned = new Map(series.map((s) => [s.id, alignToBars(dates, s.points)]));
    const lines: Record<string, CompareLine | null> = {};
    series.forEach((s) => {
      const values = aligned.get(s.id) ?? [];
      const closes: Record<number, number | null> = {};
      const before = sent.get(s.id);
      before?.forEach((ts) => {
        closes[ts] = null;
      });
      const now = new Set<number>();
      rows.forEach((row, i) => {
        closes[row.timestamp] = values[i] ?? null;
        now.add(row.timestamp);
      });
      sent.set(s.id, now);
      lines[s.id] = { color: s.color, dashed: s.dashed, closes };
    });
    [...sent.keys()].forEach((id) => {
      if (series.some((s) => s.id === id)) return;
      lines[id] = null;
      sent.delete(id);
    });
    version += 1;
    chart.overrideIndicator({ name: COMPARE_INDICATOR, id: COMPARE_ID, extendData: { version, lines } satisfies CompareExtend });
    chart.overrideYAxis({ name: series.length > 0 ? COMPARE_AXIS : 'normal', paneId: PRICE_PANE, createTicks: ticksClearOfLastPrice(chart) });
  };

  return {
    set(next, nextRows) {
      series = next;
      rows = nextRows;
      push();
    },

    refresh(nextRows) {
      rows = nextRows;
      if (series.length > 0) push();
    },

    active: () => series.length > 0,

    readout(index) {
      if (series.length === 0 || rows.length === 0) return null;
      const frame = compareFrame(chart);
      if (!frame) return null;
      // No crosshair: the last bar of the range, the one the price legend shows, read against the base on screen.
      const at = Math.min(Math.max(index ?? rows.length - 1, 0), rows.length - 1);
      const row = rows[at];
      const result: CompareReadout['series'] = {};
      series.forEach((s) => {
        const values = aligned.get(s.id) ?? [];
        const ref = referenceIndex((i) => values[i] ?? null, frame.first, frame.to - 1);
        const reference = ref < 0 ? null : (values[ref] ?? null);
        result[s.id] = { pct: pctChange(values[at] ?? null, reference), inRange: ref >= 0 };
      });
      return {
        base: toIso(rows[frame.first]?.timestamp ?? row.timestamp),
        date: toIso(row.timestamp),
        main: row.gap ? null : pctChange(row.closeValue, frame.base),
        series: result,
      };
    },
  };
}
