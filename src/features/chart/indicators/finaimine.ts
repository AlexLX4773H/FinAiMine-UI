// FinAiMine's own indicators, registered with the chart library. Each calculation is a plain function of the rows
// the adapter builds (`Row` in `kline.ts`), so it can be tested without a canvas. The rule they share: a session with
// no figure is a break in the line or no bar. It is never a zero, and never a value carried over from another day.
import { registerIndicator, type IndicatorDrawParams, type KLineData } from 'klinecharts';
import { DELIVERY_WINDOW } from './catalog';

/** The figures a row carries beyond the open, high, low and close the library reads. */
export interface FinaiFields {
  /** No open, high, low or close to draw: the OHLC on the row is held at the last real close. */
  gap: boolean;
  /** A fund's NAV: the close is all there is, so the open, high and low on the row are the close held for the library, not figures. */
  closeOnly?: boolean;
  closeValue: number | null;
  /** The volume as the warehouse has it: `null` where it has none (the library's `volume` is 0 there). */
  volumeValue: number | null;
  delivery_pct: number | null;
  delivery_spike: boolean;
  avg_sentiment: number | null;
  news_count: number | null;
}

export type FinaiRow = KLineData & FinaiFields;

/** How an indicator is painted. The adapter builds it from the saved settings and the design tokens. */
export interface FinaiStyle {
  /** The saved colour of the indicator's main figure, or `null` for its own default. */
  color: string | null;
  width: number;
  up: string;
  down: string;
  flat: string;
  gold: string;
  platinum: string;
  silver: string;
  silverDim: string;
  /** When the window the chart shows starts (a timestamp), for the line that is rebased to it. `null`: the first bar. */
  anchor: number | null;
  /**
   * The Nifty 50's closes by session timestamp. A session the index has no close for is not in it, or is `null`: the
   * library merges a changed `extendData` into the old one key by key, so a session that has gone is sent as `null`. A
   * plain object, not a `Map`: the library clones `extendData`, and a clone of a `Map` is empty.
   */
  nifty: Readonly<Record<number, number | null>>;
  /**
   * Counts the times the Nifty's closes were replaced. The library recalculates an indicator only when its parameters or
   * calculation change, and not when its `extendData` does, so this and `anchor` are what `versusNiftyShouldUpdate` watches.
   */
  niftyVersion: number;
  /** The up and down colours at the opacity of a bar, so a histogram sits behind the lines. */
  upSoft: string;
  downSoft: string;
}

const MIN_SHARE_OF_WINDOW = 0.5;
const SPIKE_OFFSET_PX = 9;
const SPIKE_HALF_PX = 5;

type Num = number | null;

/** The mean of the last `n` values ending at `i`, from the ones that exist; `null` unless at least half of them do. */
export function windowMean(values: readonly Num[], i: number, n: number): Num {
  if (i < n - 1) return null;
  let sum = 0;
  let count = 0;
  for (let j = i - n + 1; j <= i; j += 1) {
    const v = values[j];
    if (v !== null) {
      sum += v;
      count += 1;
    }
  }
  return count >= Math.ceil(n * MIN_SHARE_OF_WINDOW) ? sum / count : null;
}

export interface DeliveryResult {
  delivery: Num;
  average: Num;
}

/** Delivery % per session, and its mean over the last 20. A session with no prices has neither. */
export function deliveryCalc(rows: readonly FinaiFields[]): DeliveryResult[] {
  const values = rows.map((r) => (r.gap ? null : r.delivery_pct));
  return rows.map((_, i) => ({ delivery: values[i], average: windowMean(values, i, DELIVERY_WINDOW) }));
}

export interface SpikeResult {
  /** The session's low where there is a spike (the marker hangs below it), else `null`. */
  spike: Num;
  delivery: Num;
  average: Num;
}

/** A marker on each session the warehouse flags as a delivery spike, with the figures for its tooltip. */
export function spikesCalc(rows: readonly (FinaiFields & Pick<KLineData, 'low'>)[]): SpikeResult[] {
  const values = rows.map((r) => (r.gap ? null : r.delivery_pct));
  return rows.map((r, i) => ({
    spike: r.delivery_spike && !r.gap ? r.low : null,
    delivery: r.delivery_spike && !r.gap ? values[i] : null,
    average: r.delivery_spike && !r.gap ? windowMean(values, i, DELIVERY_WINDOW) : null,
  }));
}

export interface SentimentResult {
  score: Num;
  count: Num;
}

/** The day's average news score, with the number of articles behind it. A session with no prices has neither. */
export function sentimentCalc(rows: readonly FinaiFields[]): SentimentResult[] {
  return rows.map((r) => (r.gap ? { score: null, count: null } : { score: r.avg_sentiment, count: r.news_count }));
}

export interface VersusNiftyResult {
  ratio: Num;
}

/**
 * The stock's close over the Nifty's, rebased to 100 at the first session from `anchor` on that has both (the first
 * session of the window the chart shows; `null` is the first of all). Sessions before it are on the same scale.
 */
export function versusNiftyCalc(
  rows: readonly (FinaiFields & Pick<KLineData, 'timestamp'>)[],
  nifty: Readonly<Record<number, number | null>>,
  anchor: number | null = null,
): VersusNiftyResult[] {
  const ratioOf = (r: FinaiFields & Pick<KLineData, 'timestamp'>): Num => {
    const index: number | null | undefined = nifty[r.timestamp];
    return r.gap || r.closeValue === null || index === undefined || index === null || index <= 0 ? null : r.closeValue / index;
  };
  const ratios = rows.map(ratioOf);
  const first = rows.findIndex((r, i) => (anchor === null || r.timestamp >= anchor) && ratios[i] !== null);
  const base = first < 0 ? null : ratios[first];
  return ratios.map((ratio) => ({ ratio: base !== null && ratio !== null ? (ratio / base) * 100 : null }));
}

export interface AtrResult {
  atr: Num;
}

/** Wilder's average true range. A session with no prices has no true range, so it has no ATR and the average waits. */
export function atrCalc(rows: readonly (FinaiFields & Pick<KLineData, 'high' | 'low'>)[], period: number): AtrResult[] {
  let prevClose: Num = null;
  let seen = 0;
  let sum = 0;
  let atr: Num = null;
  return rows.map((r) => {
    if (r.gap || r.closeValue === null) return { atr: null };
    const range = r.high - r.low;
    const trueRange = prevClose === null ? range : Math.max(range, Math.abs(r.high - prevClose), Math.abs(r.low - prevClose));
    prevClose = r.closeValue;
    if (atr === null) {
      seen += 1;
      sum += trueRange;
      if (seen === period) atr = sum / period;
    } else {
      atr = (atr * (period - 1) + trueRange) / period;
    }
    return { atr };
  });
}

export interface VolumeResult {
  volume: Num;
  average: Num;
  /** 1 for a session that closed above its open, -1 below, 0 level: the bar's colour. */
  direction: number | null;
}

/** Volume per session and its mean over `period` sessions. A session with no volume has no bar. */
export function volumeCalc(rows: readonly (FinaiFields & Pick<KLineData, 'open' | 'close'>)[], period: number): VolumeResult[] {
  const values = rows.map((r) => (r.gap ? null : r.volumeValue));
  return rows.map((r, i) => ({
    volume: values[i],
    average: windowMean(values, i, period),
    direction: values[i] === null ? null : Math.sign(r.close - r.open),
  }));
}

export interface ObvResult {
  obv: Num;
  average: Num;
}

/**
 * On-balance volume. A session with no volume leaves a break in the line, and the running total carries on from where
 * it was: the missing day adds nothing because nothing is known, not because it was zero. A session with no
 * prices is skipped the same way.
 */
export function obvCalc(rows: readonly FinaiFields[], period: number): ObvResult[] {
  let total = 0;
  let prevClose: Num = null;
  const obv: Num[] = rows.map((r) => {
    if (r.gap || r.closeValue === null) return null;
    const previous = prevClose;
    prevClose = r.closeValue;
    if (r.volumeValue === null) return null;
    if (previous !== null) {
      if (r.closeValue > previous) total += r.volumeValue;
      else if (r.closeValue < previous) total -= r.volumeValue;
    }
    return total;
  });
  return obv.map((value, i) => ({ obv: value, average: windowMean(obv, i, period) }));
}

const state = { done: false };

interface UpdateCheck {
  calcParams: unknown;
  figures: unknown;
  calc: unknown;
  extendData?: unknown;
}

/**
 * When the library should calculate the `vs Nifty` line again, and when only redraw it. Its default looks at the
 * parameters, the figures and the calculation, and never at `extendData`, so a new window start or new Nifty closes would
 * only redraw the old figures. The paint in `extendData` changes without a recalculation.
 */
export function versusNiftyShouldUpdate(prev: UpdateCheck, current: UpdateCheck): { calc: boolean; draw: boolean } {
  const was = (prev.extendData ?? {}) as Partial<FinaiStyle>;
  const now = (current.extendData ?? {}) as Partial<FinaiStyle>;
  const calc =
    JSON.stringify(prev.calcParams) !== JSON.stringify(current.calcParams) ||
    JSON.stringify(prev.figures) !== JSON.stringify(current.figures) ||
    prev.calc !== current.calc ||
    (was.anchor ?? null) !== (now.anchor ?? null) ||
    was.niftyVersion !== now.niftyVersion;
  return { calc, draw: true };
}

/** The paint the adapter put on the indicator when it was created. */
function style(indicator: { extendData: unknown }): FinaiStyle {
  return indicator.extendData as FinaiStyle;
}

/** The level the "vs Nifty" line is rebased to, and where its reference line is drawn. */
export const REBASE_LEVEL = 100;

function lineStyle(colour: (s: FinaiStyle) => string, size?: (s: FinaiStyle) => number) {
  return ({ indicator }: { indicator: { extendData: unknown } }) => {
    const s = style(indicator);
    return { color: colour(s), size: size ? size(s) : s.width };
  };
}

/** The diamond: a rotated square, drawn at its centre. */
function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, half: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - half);
  ctx.lineTo(x + half, y);
  ctx.lineTo(x, y + half);
  ctx.lineTo(x - half, y);
  ctx.closePath();
  ctx.fill();
}

function drawSpikes({ ctx, chart, indicator, bounding, xAxis, yAxis }: IndicatorDrawParams<SpikeResult, number, FinaiStyle>): boolean {
  const { from, to } = chart.getVisibleRange();
  ctx.fillStyle = indicator.extendData.gold;
  for (let i = Math.max(from, 0); i < to; i += 1) {
    const low = indicator.result[i]?.spike;
    if (low === null || low === undefined) continue;
    const y = Math.min(yAxis.convertToPixel(low) + SPIKE_OFFSET_PX, bounding.height - SPIKE_HALF_PX - 1);
    diamond(ctx, xAxis.convertToPixel(i), y, SPIKE_HALF_PX);
  }
  // The diamonds are the whole picture; the library draws nothing of its own for this indicator.
  return true;
}

/** Registers the indicators with the chart library. Safe to call again: it registers once. */
export function registerFinAiMineIndicators(): void {
  if (state.done) return;
  state.done = true;
  const rowsOf = (list: KLineData[]) => list as FinaiRow[];

  registerIndicator<DeliveryResult, number, FinaiStyle>({
    name: 'FINAI_DELIVERY',
    shortName: 'Delivery %',
    series: 'normal',
    precision: 1,
    minValue: 0,
    figures: [
      {
        key: 'delivery',
        title: 'Delivery %: ',
        type: 'bar',
        baseValue: 0,
        styles: ({ indicator }) => ({ color: style(indicator).color ?? style(indicator).silverDim }),
      },
      { key: 'average', title: '20-day average: ', type: 'line', styles: lineStyle((s) => s.platinum, () => 1) },
    ],
    calc: (list) => deliveryCalc(rowsOf(list)),
  });

  registerIndicator<SpikeResult, number, FinaiStyle>({
    name: 'FINAI_SPIKES',
    shortName: 'Delivery spikes',
    series: 'price',
    precision: 2,
    figures: [{ key: 'spike', title: 'Spike: ', type: 'circle' }],
    calc: (list) => spikesCalc(rowsOf(list)),
    draw: drawSpikes,
  });

  registerIndicator<SentimentResult, number, FinaiStyle>({
    name: 'FINAI_SENTIMENT',
    shortName: 'News sentiment',
    series: 'normal',
    precision: 2,
    figures: [
      {
        key: 'score',
        title: 'Score: ',
        type: 'bar',
        baseValue: 0,
        styles: ({ data, indicator }) => {
          const s = style(indicator);
          const score = data.current?.score ?? 0;
          return { color: s.color ?? (score >= 0 ? s.upSoft : s.downSoft) };
        },
      },
    ],
    calc: (list) => sentimentCalc(rowsOf(list)),
  });

  registerIndicator<VersusNiftyResult, number, FinaiStyle>({
    name: 'FINAI_VS_NIFTY',
    shortName: 'vs Nifty',
    series: 'normal',
    precision: 1,
    figures: [{ key: 'ratio', title: 'vs Nifty: ', type: 'line', styles: lineStyle((s) => s.color ?? s.silver) }],
    shouldUpdate: versusNiftyShouldUpdate,
    calc: (list, indicator) => {
      const { anchor = null, nifty = {} } = (indicator.extendData ?? {}) as Partial<FinaiStyle>;
      return versusNiftyCalc(rowsOf(list), nifty, anchor);
    },
    // The level it was rebased to: above the line the stock has done better than the index since the window began.
    draw: ({ ctx, bounding, yAxis, indicator }) => {
      const y = yAxis.convertToPixel(REBASE_LEVEL);
      if (y < 0 || y > bounding.height) return false;
      ctx.save();
      ctx.strokeStyle = style(indicator).silverDim;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(bounding.width, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.restore();
      return false;
    },
  });

  registerIndicator<AtrResult, number, FinaiStyle>({
    name: 'FINAI_ATR',
    shortName: 'ATR',
    series: 'normal',
    precision: 2,
    calcParams: [14],
    figures: [{ key: 'atr', title: 'ATR: ', type: 'line', styles: lineStyle((s) => s.color ?? s.platinum) }],
    calc: (list, indicator) => atrCalc(rowsOf(list), indicator.calcParams[0] ?? 14),
  });

  registerIndicator<VolumeResult, number, FinaiStyle>({
    name: 'FINAI_VOL',
    shortName: 'Volume',
    series: 'volume',
    precision: 0,
    minValue: 0,
    shouldFormatBigNumber: true,
    calcParams: [20],
    figures: [
      {
        key: 'volume',
        title: 'Volume: ',
        type: 'bar',
        baseValue: 0,
        styles: ({ data, indicator }) => {
          const s = style(indicator);
          const direction = data.current?.direction ?? 0;
          return { color: direction > 0 ? s.upSoft : direction < 0 ? s.downSoft : s.flat };
        },
      },
      { key: 'average', title: 'Average: ', type: 'line', styles: lineStyle((s) => s.color ?? s.platinum) },
    ],
    calc: (list, indicator) => volumeCalc(rowsOf(list), indicator.calcParams[0] ?? 20),
  });

  registerIndicator<ObvResult, number, FinaiStyle>({
    name: 'FINAI_OBV',
    shortName: 'OBV',
    series: 'normal',
    precision: 0,
    shouldFormatBigNumber: true,
    calcParams: [30],
    figures: [
      { key: 'obv', title: 'OBV: ', type: 'line', styles: lineStyle((s) => s.color ?? s.platinum) },
      { key: 'average', title: 'Average: ', type: 'line', styles: lineStyle((s) => s.silverDim, () => 1) },
    ],
    calc: (list, indicator) => obvCalc(rowsOf(list), indicator.calcParams[0] ?? 30),
  });
}

