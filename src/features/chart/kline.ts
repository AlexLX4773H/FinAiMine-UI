// The KLineChart adapter: the only module that imports the library. See KLINE_NOTES.md for why each call is what it is.
import { dispose, init, registerIndicator, type Chart, type Crosshair, type KLineData, type Period } from 'klinecharts';
import { COUNTRIES, type Country } from '../../app/country/country';
import type { StockScoresResponse } from '../../data/contract';
import type { ChartType, IndicatorConfig, Interval, SavedFormula } from '../../lib/prefs/schema';
import { sessionDate, shortDate } from '../../lib/format';
import { moneyFor } from '../../lib/money';
import { registerFormulaIndicators, type FormulaStyle } from '../formula/registerFormula';
import type { Bar } from './bars';
import type {
  ChartEngine,
  CompareReadout,
  CompareSeries,
  CrosshairPoint,
  IndicatorReadouts,
  IndicatorValue,
  PaneBox,
  SeriesKind,
  VisibleRange,
} from './engine';
import { FORMULA_PREVIEW_ID, formulaKind, isFormulaKind, lineColors, specFor } from './indicators/catalog';
import { registerFinAiMineIndicators, type FinaiFields, type FinaiStyle } from './indicators/finaimine';
import { formatIstDateTimeFromMs, formatIstShortDateFromMs, formatIstTimeFromMs, istDateFromEpochMs } from './intraday';
import { FIXED_SCALE_GAP, fixedTicks, ticksClearOfLastPrice } from './kline.axisTicks';
import { createCompare, registerCompare } from './kline.compare';
import { toIso } from '../../lib/isoDate';
import { barTimestamp, keyToTimestamp, toTimestamp } from './kline.dates';
import { createDrawings } from './kline.drawings';
import { registerDrawingOverlays } from './overlays';
import { candleColors, chartColors, chartStyles, hiddenCandle, withAlpha, BAR_ALPHA, type ChartColors } from './theme';

const PRICE_PANE = 'candle_pane';
const TICKER = 'FINAI';
const CLOSE_INDICATOR = 'FINAI_CLOSE';
const CLOSE_ID = 'finai_close_line';
const PREV_CLOSE_INDICATOR = 'FINAI_PREV_CLOSE';
const PREV_CLOSE_ID = 'finai_prev_close';

/** A bar that has no number to draw is held at the last real close (so the price scale stays sane) and flagged `gap`. */
export interface Row extends KLineData, FinaiFields {
  /** When the close in `close` was made: this bar's own timestamp, or the last drawable bar's for a gap. */
  closeTimestamp: number;
}

/** How long, in milliseconds, the visible range must stay put before it is reported. */
const SETTLE_MS = 150;
const MIN_BAR_SPACE = 0.4;
const MAX_FIT_BAR_SPACE = 48;
const RIGHT_OFFSET_PX = 8;
/** The most blank plot, as a share of its width, that a whole-pixel bar space may leave on the right of a fitted range. */
const MAX_FIT_SLACK = 0.02;
const ZOOM_BASE = 1.1;
const AREA_ALPHA = 0.14;
const INDICATOR_PRECISION = 2;
/** A stock's price is shown to 2 decimals and a fund's NAV to 4, as AMFI publishes it. */
const PRICE_PRECISION = 2;
const NAV_PRECISION = 4;
/** After the library has had a turn to calculate and lay out. */
const LAYOUT_SETTLE_MS = 0;
/** The height the library gives a pane it makes (its own default), which a saved height replaces and an undo gives back. */
const DEFAULT_PANE_HEIGHT = 100;
/** The least the candle pane keeps while indicator panes share the chart with it: room for candles to be read. */
const PRICE_FLOOR = 200;
/** The least an indicator pane is squeezed to, to give the candle pane its floor. */
const PANE_FLOOR = 56;
/** What the chart's height holds that no pane's height does: the time axis, and a hairline between panes. */
const AXIS_ALLOWANCE = 40;
const SEPARATOR_ALLOWANCE = 2;

/** What one bar is, as the library's period: it extrapolates a time past the last bar, and the measure names its unit, by it. */
const PERIODS: Readonly<Record<Interval, Period>> = {
  D: { type: 'day', span: 1 },
  W: { type: 'week', span: 1 },
  M: { type: 'month', span: 1 },
};

const GROUPED = /^([−-]?)(\d+)(\.\d+)?(.*)$/;
const localeGroupers = new Map<string, Intl.NumberFormat>();

/** Locale-aware digit grouping for axis text the library has already rounded, e.g. `1285.13` to `1,285.13` or `100000` to `1,00,000` / `100,000`. */
function grouperFor(locale: string): (value: string | number) => string {
  let formatter = localeGroupers.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    localeGroupers.set(locale, formatter);
  }
  const active = formatter;
  return (value: string | number): string => {
    const text = String(value);
    const m = GROUPED.exec(text);
    if (!m) return text;
    const [, sign, whole, fraction = '', rest] = m;
    return `${sign === '' ? '' : '−'}${active.format(Number(whole))}${fraction}${rest}`;
  };
}

/**
 * The chart's rows for these bars. A bar that cannot be drawn (any of O/H/L/C missing) is held at the last real close,
 * or the first one if it leads, and flagged `gap`. With no drawable bar at all there is nothing to show.
 */
export function buildRows(bars: readonly Bar[], closeOnly = false): Row[] {
  // A fund's NAV is a close alone, so a close is all a bar needs to be drawn; its open, high and low are that close.
  const drawable = (b: Bar) => b.close !== null && (closeOnly || (b.open !== null && b.high !== null && b.low !== null));
  const first = bars.find(drawable);
  if (first === undefined) return [];
  let held = first.close as number;
  let heldAt = barTimestamp(first);
  return bars.map((b) => {
    const ok = drawable(b);
    const timestamp = barTimestamp(b);
    if (ok) {
      held = b.close as number;
      heldAt = timestamp;
    }
    return {
      timestamp,
      open: ok && !closeOnly ? (b.open as number) : held,
      high: ok && !closeOnly ? (b.high as number) : held,
      low: ok && !closeOnly ? (b.low as number) : held,
      close: held,
      // The library wants a number. The built-in indicators that read volume see 0 for a session with none; ours read
      // `volumeValue` and leave a break (KLINE_NOTES.md).
      volume: b.volume ?? 0,
      gap: !ok,
      closeOnly,
      closeValue: b.close,
      closeTimestamp: heldAt,
      volumeValue: b.volume,
      delivery_pct: b.delivery_pct,
      delivery_spike: b.delivery_spike,
      avg_sentiment: b.avg_sentiment,
      news_count: b.news_count,
    };
  });
}

/** The most lines any built-in draws (CR has five); each gets a colour. */
const MAX_LINES = 6;

/** A built-in indicator's lines: the chosen colour for the first, the series palette for the rest, at the chosen width. */
function indicatorStyles(cfg: IndicatorConfig, colors: ChartColors) {
  return {
    lines: lineColors(cfg.color, MAX_LINES, colors.series).map((color) => ({ color, size: cfg.width })),
  };
}

/** What a FinAiMine indicator paints with. It reaches the library as the indicator's `extendData`. */
/**
 * How the chosen range's bars are laid across a plot `width` pixels wide: the bar space, the gap kept right of the last
 * bar, and whether the range then fills the plot from its left edge with nothing before it. The bars take the width less
 * the right gap, in whole pixels (crisp one-pixel outlines) when that leaves little blank, and exactly otherwise; any blank
 * goes on the right, so the first bar is never pushed off the left edge unless the range needs earlier bars to fill the plot.
 */
export function fitLayout(width: number, count: number, loaded = count): { space: number; offset: number; fills: boolean } {
  const room = width - RIGHT_OFFSET_PX;
  const exact = room / Math.max(count, 1);
  if (exact > MAX_FIT_BAR_SPACE) {
    // Earlier bars fill the spare room first. Only the space left after all loaded bars goes on the right.
    const offset = Math.max(RIGHT_OFFSET_PX, width - loaded * MAX_FIT_BAR_SPACE);
    return { space: MAX_FIT_BAR_SPACE, offset, fills: count > 0 && loaded === count };
  }
  if (exact < MIN_BAR_SPACE) return { space: MIN_BAR_SPACE, offset: RIGHT_OFFSET_PX, fills: false };
  const whole = Math.floor(exact);
  const slack = room - whole * count;
  if (whole >= 2 && slack <= width * MAX_FIT_SLACK) return { space: whole, offset: RIGHT_OFFSET_PX + slack, fills: true };
  return { space: exact, offset: RIGHT_OFFSET_PX, fills: true };
}

function finaiStyle(
  cfg: IndicatorConfig,
  colors: ChartColors,
  anchor: number | null,
  nifty: Readonly<Record<number, number | null>>,
  niftyVersion: number,
  scoresJson: string | null,
  scoresVersion: number,
): FinaiStyle {
  return {
    // An indicator with no colour of its own to choose ignores one a saved layout may still hold.
    color: specFor(cfg)?.colorable ? cfg.color : null,
    anchor,
    nifty,
    niftyVersion,
    scoresJson,
    scoresVersion,
    series: colors.series,
    width: cfg.width,
    up: colors.up,
    down: colors.down,
    flat: colors.flat,
    gold: colors.gold,
    platinum: colors.platinum,
    silver: colors.silver,
    silverDim: colors.silverDim,
    upSoft: withAlpha(colors.up, BAR_ALPHA),
    downSoft: withAlpha(colors.down, BAR_ALPHA),
  };
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

let registered = false;

/** The close as a price-pane line: it breaks where a bar has no close, which the library's own line/area type does not. */
function registerCloseLine() {
  if (registered) return;
  registered = true;
  registerIndicator<{ close: number | null }, number, { area: boolean; color: string } | null>({
    name: CLOSE_INDICATOR,
    shortName: 'Close',
    series: 'price',
    precision: 2,
    figures: [{ key: 'close', title: 'Close: ', type: 'line' }],
    calc: (list) => list.map((k) => ({ close: (k as Row).closeValue ?? null })),
    draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
      const options = indicator.extendData;
      if (!options?.area) return false;
      const { from, to } = chart.getVisibleRange();
      ctx.save();
      ctx.globalAlpha = AREA_ALPHA;
      ctx.fillStyle = options.color;
      let run: { x: number; y: number }[] = [];
      const flush = () => {
        if (run.length > 1) {
          ctx.beginPath();
          ctx.moveTo(run[0].x, bounding.height);
          run.forEach((p) => ctx.lineTo(p.x, p.y));
          ctx.lineTo(run[run.length - 1].x, bounding.height);
          ctx.closePath();
          ctx.fill();
        }
        run = [];
      };
      for (let i = Math.max(from, 0); i < to; i += 1) {
        const close = indicator.result[i]?.close;
        if (close === null || close === undefined) flush();
        else run.push({ x: xAxis.convertToPixel(i), y: yAxis.convertToPixel(close) });
      }
      flush();
      ctx.restore();
      return false;
    },
  });
  registerIndicator<Record<string, never>, number, { value: number | null; color: string } | null>({
    name: PREV_CLOSE_INDICATOR,
    shortName: 'Prev close',
    series: 'price',
    precision: 2,
    figures: [],
    calc: () => [],
    shouldUpdate: (prev, current) => ({
      calc: false,
      draw: prev.extendData?.value !== current.extendData?.value || prev.extendData?.color !== current.extendData?.color,
    }),
    draw: ({ ctx, indicator, bounding, yAxis }) => {
      const data = indicator.extendData;
      if (!data || data.value === null || !Number.isFinite(data.value)) return true;
      const y = yAxis.convertToPixel(data.value);
      if (y < 0 || y > bounding.height) return true;
      ctx.save();
      ctx.strokeStyle = data.color;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(bounding.width, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.restore();
      return true;
    },
  });
}

export interface KlineEngineOptions {
  country?: Country;
}

export function createKlineEngine(container: HTMLElement, options: KlineEngineOptions = {}): ChartEngine {
  const country = options.country ?? COUNTRIES.in;
  const money = moneyFor(country);
  registerCloseLine();
  registerFinAiMineIndicators();
  registerFormulaIndicators();
  registerCompare(country.locale);
  registerDrawingOverlays();
  const colors: ChartColors = chartColors();

  let rows: Row[] = [];
  /** Where each bar's timestamp is in `rows`, so the table of bars finds a row's bar without a search for each. */
  let rowIndex = new Map<number, number>();
  let bars: Bar[] = [];
  let destroyed = false;
  let crossIndex: number | null = null;
  let crossY: number | null = null;
  let barSize: Interval = 'D';
  let intraday = false;
  let intradaySpan = 5;
  let prevCloseValue: number | null = null;
  let pushBar: ((data: KLineData) => void) | null = null;
  let sessionStarts = new Set<number>();
  let seriesKind: SeriesKind = 'price';
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  // The first bar of the chosen range: the chart is fitted to the bars from here, and rebased lines start here.
  let windowFrom: string | null = null;
  // The Nifty 50's closes by session timestamp, for the indicators that compare with it.
  let niftyCloses: Readonly<Record<number, number | null>> = {};
  let niftyVersion = 0;
  // Fundamental score series sent beside the bars so arrival never resets zoom or pan.
  let scores: StockScoresResponse | null = null;
  let scoresJson: string | null = null;
  let scoresVersion = 0;

  const crosshairListeners = new Set<(p: CrosshairPoint | null) => void>();
  const rangeListeners = new Set<(r: VisibleRange) => void>();
  const readoutListeners = new Set<(r: IndicatorReadouts) => void>();
  const compareListeners = new Set<(r: CompareReadout) => void>();
  const paneListeners = new Set<(panes: PaneBox[]) => void>();
  const paneResizeListeners = new Set<(heights: Record<string, number>) => void>();
  // The indicators on the chart, by saved id, with where each one is drawn.
  const added = new Map<string, IndicatorConfig>();
  // The formula being written: drawn like one of the layout's, but kept out of `added` (no layout, no history). It has
  // a pane box and readouts, so its legend row can name it and show its value; its height is never saved.
  let preview: IndicatorConfig | null = null;
  // The height each own-pane indicator asked for: the one it starts with, a saved one, or one the user dragged to
  // (an undo or a redo of a drag asks again). A short chart squeezes the panes below it so the candles keep room, and
  // gives it back when there is room again. The floor wins over a dragged height too, on the next layout; the ask is kept.
  const wanted = new Map<string, number>();
  // The panes the squeeze has made shorter than they asked: only those are given their height back.
  const squeezed = new Set<string>();
  // How many times in a row the squeeze has asked the library, so a pane it will not make that tall is not asked for ever.
  let squeezeRounds = 0;
  const MAX_SQUEEZE_ROUNDS = 3;
  let lastPanes = '';
  let layoutTimer: ReturnType<typeof setTimeout> | null = null;
  // Whether the view was fitted when an indicator change began, until the layout that change causes has settled.
  let fitBefore: boolean | null = null;
  // Where the indicator panes were when a drag began, and the height of each as last laid out.
  let dragStart: Map<string, number> | null = null;
  const settledHeights = new Map<string, number>();
  let releasing = false;

  const chart: Chart | null = init(container, {
    timezone: 'UTC',
    styles: chartStyles(),
    layout: { barSpaceLimit: { min: MIN_BAR_SPACE, max: 50 } },
    // The library's hotkeys listen on the whole document, so they would scroll and zoom from anywhere on the page.
    // The workspace handles the keys itself, and only when the chart has focus.
    hotkey: { enabled: false },
    thousandsSeparator: { sign: ',', format: grouperFor(country.locale) },
    formatter: {
      formatDate: ({ timestamp, type, template }) => {
        if (intraday) {
          if (type !== 'xAxis') return formatIstDateTimeFromMs(timestamp, country.timeZone);
          return sessionStarts.has(timestamp)
            ? formatIstShortDateFromMs(timestamp, country.timeZone)
            : formatIstTimeFromMs(timestamp, country.timeZone);
        }
        const iso = toIso(timestamp);
        if (type !== 'xAxis') return sessionDate(iso);
        if (template === 'YYYY') return iso.slice(0, 4);
        if (template === 'YYYY-MM') return `${shortDate(iso).split(' ')[1]} ${iso.slice(0, 4)}`;
        return shortDate(iso);
      },
      formatBigNumber: (value) => money.shares(Number(value)),
      // The line under the price on the axis chip: the session that close was made (or market time on intraday views).
      formatExtendText: ({ type, data }) => {
        if (type !== 'last_price') return '';
        const ts = (data as Row).closeTimestamp;
        return intraday ? formatIstTimeFromMs(ts, country.timeZone) : shortDate(toIso(ts));
      },
    },
  });
  if (chart === null) throw new Error('The chart could not be created in this element');
  // The wrapper owns the one tab stop; the library's own container is only a pointer target.
  const dom = chart.getDom();
  if (dom) dom.tabIndex = -1;

  chart.setDataLoader({
    getBars: ({ callback }) => callback(rows, false),
    subscribeBar: ({ callback }) => {
      pushBar = callback;
    },
    unsubscribeBar: () => {
      pushBar = null;
    },
  });
  // India is the default everywhere, so only another market is named. The measuring tool reads it back.
  const symbolInfo = (pricePrecision: number) => ({
    ticker: TICKER,
    pricePrecision,
    volumePrecision: 0,
    ...(country.id === 'in' ? {} : { countryId: country.id }),
  });
  chart.setSymbol(symbolInfo(PRICE_PRECISION));
  chart.setPeriod(PERIODS.D);
  const { dispose: disposeDrawings, ...drawings } = createDrawings(chart, colors);
  chart.setOffsetRightDistance(RIGHT_OFFSET_PX);
  chart.createIndicator(
    { name: CLOSE_INDICATOR, id: CLOSE_ID, paneId: PRICE_PANE, visible: false, extendData: { area: false, color: colors.gold } },
    true,
  );
  chart.overrideIndicator({ name: CLOSE_INDICATOR, id: CLOSE_ID, styles: { lines: [{ color: colors.gold, size: 2 }] } });
  chart.createIndicator(
    { name: PREV_CLOSE_INDICATOR, id: PREV_CLOSE_ID, paneId: PRICE_PANE, visible: true, extendData: { value: null, color: colors.silverDim } },
    true,
  );
  // After the close line, so a compared line is drawn over it.
  // The price axis leaves out a tick label the last-price chip would cover.
  chart.overrideYAxis({ paneId: 'candle_pane', createTicks: ticksClearOfLastPrice(chart) });
  const compare = createCompare(chart);

  const emitCrosshair = (index: number | null) => {
    if (index === null && crossIndex === null) return;
    crossIndex = index;
    const bar = index === null ? undefined : bars[index];
    const point: CrosshairPoint | null = bar
      ? {
          date: bar.date,
          ...(bar.t !== undefined ? { t: bar.t } : {}),
          values: {
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            volume: bar.volume,
            delivery_pct: bar.delivery_pct,
          },
        }
      : null;
    crosshairListeners.forEach((cb) => cb(point));
    emitReadouts();
    emitCompare();
  };

  // What the legend last heard, as text: the view reports every scroll tick, and only a change is news.
  let lastCompare = '';
  /** The compared series' % at the crosshair (the last bar on screen without one), all from the bar at the left edge. */
  const emitCompare = () => {
    if (destroyed || compareListeners.size === 0) return;
    const readout = compare.readout(crossIndex);
    if (readout === null) {
      lastCompare = '';
      return;
    }
    const text = JSON.stringify(readout);
    if (text === lastCompare) return;
    lastCompare = text;
    compareListeners.forEach((cb) => cb(readout));
  };

  /** Every added indicator's figures at a bar. A session with no prices shows none: its built-in values are carried ones. */
  const readIndicatorsAtIndex = (index: number): IndicatorReadouts => {
    const readouts: IndicatorReadouts = {};
    const held = rows[index];
    if (index < 0 || !held) return readouts;
    [...added.keys(), ...(preview ? [FORMULA_PREVIEW_ID] : [])].forEach((id) => {
      const indicator = chart.getIndicators({ id })[0];
      if (!indicator) return;
      const result = (indicator.result[index] ?? {}) as Record<string, unknown>;
      const figures = indicator.figures.map((f): { key: string; title: string; type: string } => ({
        key: f.key,
        title: (f.title ?? f.key).replace(/:\s*$/, ''),
        type: f.type ?? 'line',
      }));
      const known = new Set(figures.map((f) => f.key));
      const extras = Object.keys(result)
        .filter((key) => !known.has(key) && typeof result[key] !== 'object')
        .map((key) => ({ key, title: key, type: 'extra' }));
      readouts[id] = [...figures, ...extras].map(
        ({ key, title, type }): IndicatorValue => ({ key, title, type, value: !held.gap && isNumber(result[key]) ? result[key] : null }),
      );
    });
    return readouts;
  };
  const readIndicators = (): IndicatorReadouts => readIndicatorsAtIndex(crossIndex ?? rows.length - 1);
  const emitReadouts = () => {
    if (readoutListeners.size === 0) return;
    const readouts = readIndicators();
    readoutListeners.forEach((cb) => cb(readouts));
  };

  const paneIdOf = (id: string) => chart.getIndicators({ id })[0]?.paneId;
  /** Every indicator that has a pane of its own, the preview last. */
  const ownPanes = (): IndicatorConfig[] => [...added.values(), ...(preview ? [preview] : [])].filter((cfg) => cfg.pane === 'own');
  /**
   * On a short chart the panes under the candles would leave them a few pixels. They are squeezed (each in proportion
   * to what it asked for, never below a floor) so the candle pane keeps room, and are given back what they asked for
   * when the chart grows. What a pane asked for is kept, so squeezing is never saved as a height. A height set from
   * outside (a drag, an undo or a redo of one) is followed by a settle, which squeezes again from what the panes are now.
   */
  const keepPriceRoom = (): boolean => {
    const panes = ownPanes().flatMap((cfg) => {
      const paneId = paneIdOf(cfg.id);
      return paneId ? [{ paneId, ask: wanted.get(cfg.id) ?? DEFAULT_PANE_HEIGHT }] : [];
    });
    const total = chart.getSize()?.height;
    if (panes.length === 0 || !total) return false;
    const floor = Math.min(PRICE_FLOOR, total / 2);
    const budget = Math.max(total - AXIS_ALLOWANCE - SEPARATOR_ALLOWANCE * panes.length - floor, 0);
    const asked = panes.reduce((sum, p) => sum + p.ask, 0);
    // No pane is squeezed below the floor, unless the chart is so short that they could not all have it (the library's own least is 30).
    const least = Math.max(30, Math.min(PANE_FLOOR, Math.floor(budget / panes.length)));
    let changed = false;
    panes.forEach(({ paneId, ask }) => {
      const fits = asked <= budget;
      // A pane that was not squeezed is where the library or the user put it: only a squeeze is undone.
      if (fits && !squeezed.has(paneId)) return;
      const height = fits ? ask : Math.max(least, Math.floor((ask * budget) / asked));
      if (fits) squeezed.delete(paneId);
      else squeezed.add(paneId);
      // Compared with where the pane is now, not with what was asked last time: it may have been moved since.
      const now = chart.getSize(paneId, 'root')?.height;
      if (now !== undefined && Math.abs(now - height) <= 1) return;
      chart.setPaneOptions({ id: paneId, height });
      changed = true;
    });
    return changed;
  };
  const paneBoxes = (): PaneBox[] => {
    const boxes: PaneBox[] = [];
    const price = chart.getSize(PRICE_PANE, 'root');
    if (price) boxes.push({ id: 'price', top: price.top, height: price.height });
    ownPanes().forEach((cfg) => {
      const paneId = paneIdOf(cfg.id);
      const box = paneId ? chart.getSize(paneId, 'root') : null;
      if (box) boxes.push({ id: cfg.id, top: box.top, height: box.height });
    });
    return boxes;
  };
  const emitPanes = () => {
    const boxes = paneBoxes();
    boxes.forEach((b) => b.id !== 'price' && b.id !== FORMULA_PREVIEW_ID && settledHeights.set(b.id, b.height));
    if (paneListeners.size === 0) return;
    // Only a change is news: a pane that has not moved should not redraw the legends.
    const key = JSON.stringify(boxes);
    if (key === lastPanes) return;
    lastPanes = key;
    paneListeners.forEach((cb) => cb(boxes));
  };
  // The library calculates and lays out a turn after it is asked to, so what it knows is read once that turn has passed.
  // `again` is the squeeze looking once more at what the library laid out; anything else is news, and starts the count afresh.
  const settleLayout = (again = false) => {
    if (!again) squeezeRounds = 0;
    if (layoutTimer !== null) clearTimeout(layoutTimer);
    layoutTimer = setTimeout(() => {
      layoutTimer = null;
      if (destroyed) return;
      // A pane that came or went can change the width of the plot (the axis is as wide as its widest label), and the
      // library scrolls while it lays out. A view that was fitted is fitted again, to the plot as it is now.
      const refit = fitBefore;
      fitBefore = null;
      if (refit) fit();
      // A squeeze changes the panes, so the library lays out once more, and what is read is read after that.
      if (squeezeRounds < MAX_SQUEEZE_ROUNDS && keepPriceRoom()) {
        squeezeRounds += 1;
        settleLayout(true);
        return;
      }
      squeezeRounds = 0;
      emitPanes();
      emitReadouts();
    }, LAYOUT_SETTLE_MS);
  };
  /** Runs a change that makes the library lay its panes out again, and keeps a fitted view fitted. */
  const changeLayout = (change: () => void) => {
    fitBefore ??= fitted;
    // The timer is set first: the library reports the scroll or zoom of its own layout while the change runs.
    settleLayout();
    change();
  };

  // A drag on a pane's edge is reported as it goes (the legends follow it), and kept when the pointer is let go.
  const RELEASE_EVENTS = ['pointerup', 'pointercancel', 'mouseup', 'touchend', 'touchcancel'] as const;
  const endDrag = () => {
    RELEASE_EVENTS.forEach((type) => container.ownerDocument.removeEventListener(type, endDrag, true));
    releasing = false;
    const start = dragStart;
    dragStart = null;
    if (!start || destroyed) return;
    // A separator moves the two panes either side of it, and the event does not say which is which: what changed is
    // read from the panes themselves. The price pane takes what is left, so it is never saved.
    const changed: Record<string, number> = {};
    paneBoxes().forEach((b) => {
      if (b.id === 'price' || b.id === FORMULA_PREVIEW_ID) return;
      if (Math.abs((start.get(b.id) ?? -1) - b.height) > 0.5) {
        changed[b.id] = Math.round(b.height);
        wanted.set(b.id, Math.round(b.height));
      }
    });
    if (Object.keys(changed).length > 0) paneResizeListeners.forEach((cb) => cb(changed));
  };
  const onPaneDrag = () => {
    if (!releasing) {
      releasing = true;
      dragStart = new Map(settledHeights);
      RELEASE_EVENTS.forEach((type) => container.ownerDocument.addEventListener(type, endDrag, true));
    }
    emitPanes();
  };
  chart.subscribeAction('onPaneDrag', onPaneDrag);

  const onCrosshairChange = (data?: unknown) => {
    const c = data as Crosshair | undefined;
    if (!c || typeof c.x !== 'number') return;
    crossY = c.y ?? crossY;
    const at = chart.convertFromPixel([{ x: c.x }], { paneId: c.paneId ?? PRICE_PANE });
    const index = (Array.isArray(at) ? at[0] : at)?.dataIndex;
    if (typeof index !== 'number' || rows.length === 0) return;
    emitCrosshair(Math.min(Math.max(Math.round(index), 0), rows.length - 1));
  };
  chart.subscribeAction('onCrosshairChange', onCrosshairChange);

  const onPointerLeave = () => emitCrosshair(null);
  // The library clears its own crosshair on a mouseleave; ours reports it and forgets where it was.
  const clearCrosshair = () => {
    dom?.dispatchEvent(new MouseEvent('mouseleave'));
    emitCrosshair(null);
  };
  dom?.addEventListener('mouseleave', onPointerLeave);

  const reportRange = () => {
    settleTimer = null;
    if (destroyed || rows.length === 0) return;
    // The library's `from` runs a few bars past the left edge (it rounds outward), so a fitted range is reported as chosen.
    const pinned = fitted && windowFills;
    const { from, to } = chart.getVisibleRange();
    const first = pinned ? rows[rows.length - windowSize()] : rows[Math.min(Math.max(from, 0), rows.length - 1)];
    const last = pinned ? rows[rows.length - 1] : rows[Math.min(Math.max(to - 1, 0), rows.length - 1)];
    const range: VisibleRange = {
      from: intraday ? istDateFromEpochMs(first.timestamp, country.timeZone) : toIso(first.timestamp),
      to: intraday ? istDateFromEpochMs(last.timestamp, country.timeZone) : toIso(last.timestamp),
      ...(intraday ? { fromT: Math.floor(first.timestamp / 1000), toT: Math.floor(last.timestamp / 1000) } : {}),
    };
    rangeListeners.forEach((cb) => cb(range));
  };
  const scheduleRange = () => {
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = setTimeout(reportRange, SETTLE_MS);
  };
  // The base of the % axis is the first bar on screen, so the legend follows the view as it moves, not once it settles.
  const onVisibleRangeChange = () => {
    scheduleRange();
    emitCompare();
  };
  chart.subscribeAction('onVisibleRangeChange', onVisibleRangeChange);

  // True while the view is the one `fit` made: nobody has zoomed or panned since. Only then does a resize refit.
  let fitted = true;
  let fitting = false;
  // The library reports a zoom or a scroll whoever asked for it, and does so before the call returns.
  const leaveFitted = () => {
    // Nor does the scroll the library makes while it lays out the panes of an indicator that was just changed.
    if (!fitting && fitBefore !== true) fitted = false;
  };
  chart.subscribeAction('onZoom', leaveFitted);
  chart.subscribeAction('onScroll', leaveFitted);

  /** How many of the bars, counted from the latest, the chosen range shows. */
  const windowSize = () => {
    if (windowFrom === null) return rows.length;
    const start = toTimestamp(windowFrom);
    const first = rows.findIndex((r) => r.timestamp >= start);
    return first < 0 ? rows.length : rows.length - first;
  };

  // Only report the chosen dates when the first bar of the range sits at the left edge with nothing before it.
  let windowFills = true;

  /** Fits the chosen range to the plot and scrolls to the latest bar. The bars before the range are there to scroll back to. */
  const fit = () => {
    const size = chart.getSize(PRICE_PANE, 'main');
    if (!size || rows.length === 0) return;
    const layout = fitLayout(size.width, windowSize(), rows.length);
    windowFills = layout.fills;
    fitting = true;
    try {
      chart.setBarSpace(layout.space);
      chart.setOffsetRightDistance(layout.offset);
      chart.scrollToRealTime(0);
    } finally {
      fitting = false;
    }
    fitted = true;
  };

  const anchor = () => (windowFrom === null ? null : toTimestamp(windowFrom));
  const styleOf = (cfg: IndicatorConfig): FinaiStyle | FormulaStyle =>
    isFormulaKind(cfg.kind)
      ? { expr: cfg.formula?.expr ?? '', color: cfg.color ?? colors.series[0], width: cfg.width, nifty: niftyCloses, niftyVersion }
      : finaiStyle(cfg, colors, anchor(), niftyCloses, niftyVersion, scoresJson, scoresVersion);
  /** What a `vs Nifty` line is calculated from changed: it is recalculated in place, and the view is not touched. */
  const refreshNiftyLines = () => {
    // The lines that read the index: `vs Nifty`, and every formula (it is cheap to be sure whether or not one names `nifty`).
    [...added.values(), ...(preview ? [preview] : [])].forEach((cfg) => {
      const spec = specFor(cfg);
      if (spec && (spec.kind === 'vs_nifty' || isFormulaKind(spec.kind))) {
        chart.overrideIndicator({ name: spec.engineName, id: cfg.id, extendData: styleOf(cfg) });
      }
    });
    settleLayout();
  };
  const refreshScoreLines = () => {
    [...added.values()].forEach((cfg) => {
      const spec = specFor(cfg);
      if (spec && (spec.kind === 'piotroski' || spec.kind === 'magic_formula')) {
        chart.overrideIndicator({ name: spec.engineName, id: cfg.id, extendData: styleOf(cfg) });
      }
    });
    settleLayout();
  };

  const pointerAt = (index: number) => {
    const root = chart.getDom();
    const size = chart.getSize(PRICE_PANE, 'main');
    const px = chart.convertToPixel({ dataIndex: index }, { paneId: PRICE_PANE }) as { x?: number };
    if (!root || !size || typeof px.x !== 'number') return;
    const box = root.getBoundingClientRect();
    const y = crossY ?? size.height / 2;
    const init = { clientX: box.left + px.x, clientY: box.top + y, bubbles: false };
    // The library moves its crosshair only from pointer events on its container, and offers no call for it.
    root.dispatchEvent(new MouseEvent('mouseenter', init));
    root.dispatchEvent(new MouseEvent('mousemove', init));
  };

  /** Marks the first timestamp of each session in `country.timeZone` so the x-axis labels session starts with the date. */
  const rebuildSessionStarts = (list: readonly Row[]) => {
    const starts = new Set<number>();
    let prevDate = '';
    for (const row of list) {
      const date = istDateFromEpochMs(row.timestamp, country.timeZone);
      if (prevDate !== '' && date !== prevDate) starts.add(row.timestamp);
      else if (prevDate === '') starts.add(row.timestamp);
      prevDate = date;
    }
    sessionStarts = starts;
  };

  /** The bars as last given, so a change of what they are can draw them again. */
  let given: Bar[] = [];
  const loadBars = (next: Bar[]) => {
    given = next.slice();
    bars = next.slice();
    rows = buildRows(next, seriesKind === 'nav');
    rowIndex = new Map(rows.map((r, i) => [r.timestamp, i]));
    if (intraday) rebuildSessionStarts(rows);
    if (rows.length === 0) bars = [];
    // The bars under an old crosshair are gone.
    clearCrosshair();
    chart.resetData();
    // Matched to the new bars before the view is fitted, so the axis range is made with the lines in it.
    compare.refresh(rows);
    fit();
    scheduleRange();
    settleLayout();
  };

  /** Incrementally updates the last bar and/or appends trailing bars via subscribeBar without resetting zoom/scroll/crosshair. */
  const updateBarsIncremental = (next: Bar[]) => {
    if (!pushBar || rows.length === 0 || next.length < rows.length) {
      loadBars(next);
      return;
    }
    const nextRows = buildRows(next, seriesKind === 'nav');
    if (nextRows.length < rows.length) {
      loadBars(next);
      return;
    }
    const prefixMatch = rows.slice(0, rows.length - 1).every((r, i) => nextRows[i].timestamp === r.timestamp && nextRows[i].close === r.close && nextRows[i].high === r.high && nextRows[i].low === r.low && nextRows[i].open === r.open && nextRows[i].volume === r.volume);
    if (!prefixMatch || nextRows[rows.length - 1].timestamp !== rows[rows.length - 1].timestamp) {
      loadBars(next);
      return;
    }
    const startIdx = rows.length - 1;
    given = next.slice();
    bars = next.slice();
    rows = nextRows;
    rowIndex = new Map(rows.map((r, i) => [r.timestamp, i]));
    if (intraday) rebuildSessionStarts(rows);
    for (let i = startIdx; i < nextRows.length; i += 1) {
      pushBar(nextRows[i]);
    }
    // A new bar takes up some of the gap on the right until the bars need to narrow to fit.
    if (fitted && rows.length > startIdx + 1) fit();
    scheduleRange();
    settleLayout();
  };

  return {
    setSeriesKind(kind) {
      if (kind === seriesKind) return;
      seriesKind = kind;
      const precision = kind === 'nav' ? NAV_PRECISION : PRICE_PRECISION;
      // The axis, the crosshair's label and the last-price chip are all rounded to the symbol's precision, and so is the close line's own.
      chart.setSymbol(symbolInfo(precision));
      chart.overrideIndicator({ name: CLOSE_INDICATOR, id: CLOSE_ID, precision });
      // Bars that were already given are made again: what makes one drawable has changed.
      if (given.length > 0) loadBars(given);
    },

    setBars: loadBars,
    updateBars: updateBarsIncremental,

    setIntraday(on, spanMin = 5) {
      if (on === intraday && (!on || spanMin === intradaySpan)) return;
      intraday = on;
      intradaySpan = spanMin;
      chart.setPeriod(on ? { type: 'minute', span: spanMin } : PERIODS[barSize]);
      if (on && rows.length > 0) rebuildSessionStarts(rows);
    },

    setPrevClose(value) {
      const next = value !== null && Number.isFinite(value) ? value : null;
      if (next === prevCloseValue) return;
      prevCloseValue = next;
      chart.overrideIndicator({
        name: PREV_CLOSE_INDICATOR,
        id: PREV_CLOSE_ID,
        extendData: { value: next, color: colors.silverDim },
      });
    },

    setBarSize(size) {
      if (size === barSize && !intraday) return;
      barSize = size;
      if (!intraday) chart.setPeriod(PERIODS[size]);
    },

    setRange(from) {
      windowFrom = from;
      // The line that is rebased to the window's first bar starts from the new one.
      refreshNiftyLines();
      if (rows.length === 0) return;
      fit();
      scheduleRange();
      settleLayout();
    },

    setNifty(closes) {
      const next: Record<number, number | null> = Object.fromEntries([...closes].map(([date, close]) => [toTimestamp(date), close]));
      // The library merges the new closes into the old ones, so a session that is gone says so, or it would stay.
      Object.keys(niftyCloses).forEach((key) => {
        if (!(key in next)) next[Number(key)] = null;
      });
      niftyCloses = next;
      niftyVersion += 1;
      refreshNiftyLines();
    },

    setScores(next) {
      if (next === scores) return;
      scores = next;
      scoresJson = next ? JSON.stringify(next) : null;
      scoresVersion += 1;
      refreshScoreLines();
    },

    setType(type: ChartType) {
      switch (type) {
        case 'candles':
          chart.setStyles({ candle: { bar: candleColors(colors) } });
          chart.overrideIndicator({ name: CLOSE_INDICATOR, id: CLOSE_ID, visible: false });
          break;
        case 'line':
        case 'area':
          chart.setStyles({ candle: { bar: hiddenCandle } });
          chart.overrideIndicator({
            name: CLOSE_INDICATOR,
            id: CLOSE_ID,
            visible: true,
            extendData: { area: type === 'area', color: colors.gold },
          });
          break;
        default: {
          const unreachable: never = type;
          throw new Error(`Unknown chart type: ${String(unreachable)}`);
        }
      }
    },

    addIndicator(cfg: IndicatorConfig) {
      const spec = specFor(cfg);
      if (!spec) return;
      added.set(cfg.id, cfg);
      const own = spec.pane === 'price' ? { paneId: PRICE_PANE } : {};
      const params = cfg.params.length > 0 ? { calcParams: cfg.params } : {};
      changeLayout(() => {
        chart.createIndicator(
          spec.source === 'custom'
            ? { name: spec.engineName, id: cfg.id, visible: cfg.visible, extendData: styleOf(cfg), ...params, ...own }
            : {
                name: spec.engineName,
                id: cfg.id,
                visible: cfg.visible,
                precision: INDICATOR_PRECISION,
                styles: indicatorStyles(cfg, colors),
                ...params,
                ...own,
              },
          spec.pane === 'price',
        );
        const paneId = spec.fixedTicks && paneIdOf(cfg.id);
        if (spec.fixedTicks && paneId) chart.overrideYAxis({ paneId, gap: FIXED_SCALE_GAP, createTicks: fixedTicks(spec.fixedTicks) });
      });
    },

    updateIndicator(cfg: IndicatorConfig) {
      const spec = specFor(cfg);
      if (!spec) return;
      added.set(cfg.id, cfg);
      const params = cfg.params.length > 0 ? { calcParams: cfg.params } : {};
      changeLayout(() =>
        chart.overrideIndicator(
          spec.source === 'custom'
            ? { name: spec.engineName, id: cfg.id, visible: cfg.visible, extendData: styleOf(cfg), ...params }
            : { name: spec.engineName, id: cfg.id, visible: cfg.visible, styles: indicatorStyles(cfg, colors), ...params },
        ),
      );
    },

    removeIndicator(id) {
      added.delete(id);
      wanted.delete(id);
      changeLayout(() => chart.removeIndicator({ id }));
    },

    previewFormula(formula: SavedFormula | null) {
      if (destroyed) return;
      const was = preview;
      if (formula === null) {
        if (was === null) return;
        preview = null;
        changeLayout(() => chart.removeIndicator({ id: FORMULA_PREVIEW_ID }));
        return;
      }
      const next: IndicatorConfig = {
        id: FORMULA_PREVIEW_ID,
        kind: formulaKind(formula.name),
        params: [],
        color: formula.color,
        width: formula.width,
        visible: true,
        pane: formula.plotIn,
        formula: { expr: formula.expr, style: formula.style },
      };
      const spec = specFor(next);
      if (!spec) return;
      preview = next;
      // The same indicator in the same pane is changed in place; a different pane or drawing is made again where it belongs.
      if (was !== null && specFor(was)?.engineName === spec.engineName && was.pane === next.pane) {
        changeLayout(() => chart.overrideIndicator({ name: spec.engineName, id: FORMULA_PREVIEW_ID, extendData: styleOf(next) }));
        return;
      }
      changeLayout(() => {
        if (was !== null) chart.removeIndicator({ id: FORMULA_PREVIEW_ID });
        chart.createIndicator(
          { name: spec.engineName, id: FORMULA_PREVIEW_ID, extendData: styleOf(next), ...(next.pane === 'price' ? { paneId: PRICE_PANE } : {}) },
          next.pane === 'price',
        );
      });
    },

    setPaneHeight(id, height) {
      const paneId = paneIdOf(id);
      if (height === null) wanted.delete(id);
      else wanted.set(id, height);
      if (paneId) changeLayout(() => chart.setPaneOptions({ id: paneId, height: height ?? DEFAULT_PANE_HEIGHT }));
    },

    setCompare(series: CompareSeries[]) {
      if (series.length === 0 && !compare.active()) return;
      // The axis text is wider or narrower than a price, so the plot's width can change: a fitted view is fitted again.
      changeLayout(() => compare.set(series, rows));
      lastCompare = '';
      emitCompare();
    },

    ...drawings,

    onCrosshair(cb) {
      crosshairListeners.add(cb);
      return () => crosshairListeners.delete(cb);
    },

    onVisibleRange(cb) {
      rangeListeners.add(cb);
      return () => rangeListeners.delete(cb);
    },

    onCompare(cb) {
      compareListeners.add(cb);
      return () => compareListeners.delete(cb);
    },

    onIndicators(cb) {
      readoutListeners.add(cb);
      return () => readoutListeners.delete(cb);
    },

    readIndicatorsAt(date) {
      const at = keyToTimestamp(date);
      const index = rowIndex.get(at);
      return index === undefined ? {} : readIndicatorsAtIndex(index);
    },

    onPanes(cb) {
      paneListeners.add(cb);
      return () => paneListeners.delete(cb);
    },

    onPaneResize(cb) {
      paneResizeListeners.add(cb);
      return () => paneResizeListeners.delete(cb);
    },

    clearCrosshair,

    moveCrosshair(delta) {
      if (rows.length === 0) return;
      const { from, to } = chart.getVisibleRange();
      const start = crossIndex ?? Math.min(to - 1, rows.length - 1);
      const next = Math.min(Math.max(start + delta, 0), rows.length - 1);
      const space = chart.getBarSpace().bar;
      // Bring a bar that is off screen into view first, so the crosshair lands on something visible.
      if (next >= to) chart.scrollByDistance(-(next - (to - 1)) * space, 0);
      else if (next < from) chart.scrollByDistance((from - next) * space, 0);
      pointerAt(next);
      // The library reports the move through its own crosshair event; this covers a bar at the very edge it clips.
      if (crossIndex !== next) emitCrosshair(next);
    },

    zoom(step) {
      chart.zoomAtCoordinate(ZOOM_BASE ** step, undefined, 0);
    },

    scrollToEnd() {
      fit();
      scheduleRange();
    },

    resize() {
      chart.resize();
      settleLayout();
      // The chosen range should keep filling the plot. A view the user has zoomed or panned is theirs, and stays.
      // The library measures its panes in a microtask after `resize`, so the new width is only there once this runs.
      if (fitted) {
        void Promise.resolve().then(() => {
          if (!destroyed && fitted) fit();
        });
      }
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (settleTimer !== null) clearTimeout(settleTimer);
      if (layoutTimer !== null) clearTimeout(layoutTimer);
      dom?.removeEventListener('mouseleave', onPointerLeave);
      RELEASE_EVENTS.forEach((type) => container.ownerDocument.removeEventListener(type, endDrag, true));
      chart.unsubscribeAction('onCrosshairChange', onCrosshairChange);
      chart.unsubscribeAction('onVisibleRangeChange', onVisibleRangeChange);
      chart.unsubscribeAction('onZoom', leaveFitted);
      chart.unsubscribeAction('onScroll', leaveFitted);
      chart.unsubscribeAction('onPaneDrag', onPaneDrag);
      readoutListeners.clear();
      compareListeners.clear();
      paneListeners.clear();
      paneResizeListeners.clear();
      added.clear();
      crosshairListeners.clear();
      disposeDrawings();
      rangeListeners.clear();
      dispose(container);
    },
  };
}
