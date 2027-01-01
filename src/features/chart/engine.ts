// The one seam between the app and the chart library. Everything outside `kline.ts` talks to this, so the
// workspace and the toolbar can be tested against a fake and the library could be swapped without touching them.
import type { StockScoresResponse } from '../../data/contract';
import type { ChartType, IndicatorConfig, Interval, SavedFormula } from '../../lib/prefs/schema';
import type { Bar } from './bars';

export type DrawingTool =
  | 'trend'
  | 'ray'
  | 'extended'
  | 'hline'
  | 'hray'
  | 'vline'
  | 'channel'
  | 'fib'
  | 'rect'
  | 'text'
  | 'measure';

export type DrawingLine = 'solid' | 'dashed';

/** What the style bar changes about a drawing. The colour is a series-palette colour (never gold, silver, up or down). */
export interface DrawingStyle {
  color: string;
  /** In pixels. */
  width: number;
  line: DrawingLine;
}

/** The drawing the user has selected, with the style it is drawn in. */
export interface DrawingSelection {
  id: string;
  tool: DrawingTool;
  style: DrawingStyle;
}

/** A text note that wants its words: where it sits (pixels from the chart's top left) and what it says now. */
export interface NoteEdit {
  id: string;
  text: string;
  x: number;
  y: number;
}

export interface CompareSeries {
  /** What the layout stores: `"nifty50"`, a symbol, or `fund:<code>`. */
  id: string;
  label: string;
  color: string;
  /** Drawn dashed, so a line never depends on its colour alone (the Nifty: silver is close to the gold of the stock). */
  dashed: boolean;
  /** Its closes by date, oldest first, at any resolution: each is matched to the bar whose span holds it. A `null` close is a gap. */
  points: { date: string; close: number | null }[];
}

/** The percent change of each compared series at one bar, all from the one bar the % axis starts at. */
export interface CompareReadout {
  /** `yyyy-mm-dd` of the first bar on screen: the 0% the axis and every line are measured from. */
  base: string;
  /** The bar these figures are read at: the one under the crosshair, or the last bar of the range when there is none (the bar the price legend shows). */
  date: string;
  /** The stock itself. `null` where it has no close that session. */
  main: number | null;
  /**
   * By series id. `inRange` is false when the series has no close at all among the bars on screen, so it has no line
   * (a legend says so, where a missing session says nothing is known for that day).
   */
  series: Record<string, { pct: number | null; inRange: boolean }>;
}

export interface CrosshairPoint {
  /** `yyyy-mm-dd` (IST) of the bar under the crosshair. */
  date: string;
  /** Epoch seconds UTC when the bar is intraday. */
  t?: number;
  /** The bar's own figures (`open`, `high`, `low`, `close`, `volume`, `delivery_pct`), `null` where the bar has none. */
  values: Record<string, number | null>;
}

/** One figure of an indicator at a bar: `key` is the library's, `type` is how it is drawn (`line`, `bar`, ...) or `extra` for a figure only the legend shows. `null` where there is no value. */
export interface IndicatorValue {
  key: string;
  /** The library's name for the figure (`DIF`, `UP`, `K`), without the trailing colon. The key for an extra. */
  title: string;
  type: string;
  value: number | null;
}

/** The values of every indicator, by its id, at the bar under the crosshair (the last bar when there is none). */
export type IndicatorReadouts = Record<string, IndicatorValue[]>;

/** Where a pane sits in the chart, in pixels from the top. `id` is `price` or the id of the indicator that owns the pane. */
export interface PaneBox {
  id: string;
  top: number;
  height: number;
}

export interface VisibleRange {
  /** `yyyy-mm-dd` (IST) of the first and last bar on screen. */
  from: string;
  to: string;
  /** Epoch seconds UTC when viewing intraday bars. */
  fromT?: number;
  toT?: number;
}

/** What the chart draws: a stock's bars (open, high, low and close, to 2 dp) or a fund's NAV (a close alone, to 4 dp). */
export type SeriesKind = 'price' | 'nav';

export interface ChartEngine {
  /**
   * What the bars are. A `nav` series has a close and nothing else, so a bar with a close is a drawable one (a stock's
   * bar needs all four figures), and the price axis, the crosshair label and the last-price chip show 4 decimals. Call it
   * before `setBars`; a call after it draws the bars again.
   */
  setSeriesKind(kind: SeriesKind): void;
  /**
   * The whole history, oldest first, at the bar size shown. Indicators are calculated over all of it, so they have their
   * warm-up. New bars fit the chart to the current range again and drop the user's zoom, so send them only when they
   * really changed. Where the chart looks is `setRange`'s.
   */
  setBars(bars: Bar[]): void;
  /**
   * Incrementally updates the trailing bar(s) or appends new bars via the chart engine's subscribeBar path without
   * resetting zoom, scroll, crosshair or indicators. Falls back to `setBars` when the prefix changed.
   */
  updateBars?(bars: Bar[]): void;
  /** Switches axis/crosshair formatting between IST intraday time and daily session dates. */
  setIntraday?(on: boolean, spanMin?: number): void;
  /** Draws a thin dashed previous-close reference line on 1D intraday views, or hides it with `null`. */
  setPrevClose?(value: number | null): void;
  /**
   * What one bar is: a session, a week or a month. It sets the chart's period, so a drawing past the last bar is placed
   * by the right step, and it names the unit of a measure. Call it before `setBars` with the bars of that size.
   */
  setBarSize(size: Interval): void;
  /**
   * Fits the chart to the bars from this date on (`yyyy-mm-dd`, the first bar of the chosen range; `null` for all of
   * them) and scrolls to the latest. It never touches the data. A resize re-fits to the same window until the user zooms
   * or pans, and the indicators that read the window's first bar (`vs Nifty`) are rebased to it.
   */
  setRange(from: string | null): void;
  /**
   * The Nifty 50 closes by date (`yyyy-mm-dd`), for the indicators that compare with it. A date the index has no close
   * for is simply absent: nothing is carried over. It is not part of the bars, so it arriving never refits the chart.
   */
  setNifty(closes: ReadonlyMap<string, number>): void;
  /**
   * Fundamental score series (Piotroski F-score and Magic Formula) for the current stock.
   * Sent beside the bars like the Nifty closes so their arrival never resets zoom or pan.
   */
  setScores?(scores: StockScoresResponse | null): void;
  setType(t: ChartType): void;

  addIndicator(cfg: IndicatorConfig): void;
  updateIndicator(cfg: IndicatorConfig): void;
  removeIndicator(id: string): void;
  /**
   * Draws a formula as a temporary indicator while it is being written, or takes it away with `null`. It is not one of
   * the layout's indicators: it has no legend and is never reported, so it makes no step in the history. A new expression
   * or paint updates the one that is there; a change of pane or style draws it again where it belongs.
   */
  previewFormula(formula: SavedFormula | null): void;
  /** Sets the height of the pane an indicator owns; `null` is the height a pane starts with. */
  setPaneHeight(id: string, height: number | null): void;
  /**
   * Replaces the compared series. A non-empty list switches the price axis to percent change from the first visible bar,
   * and the lines are measured from that same bar (it moves as the chart is zoomed or panned, and they follow). An empty
   * one puts the price axis back. It never loads bars and never moves the view, so a series arriving late is just drawn.
   */
  setCompare(series: CompareSeries[]): void;

  /** Starts drawing a tool: the next clicks on the chart place its points. The tool ends when the drawing does. */
  startDrawing(tool: DrawingTool): void;
  /** Back to the cursor: a drawing that is half placed is dropped. */
  cancelDrawing(): void;
  /**
   * The finished drawings as plain data: a name, its points as a timestamp and a price (never a data index, so they
   * survive a change of bar size or a longer history), and its style.
   */
  getDrawings(): unknown[];
  /** Replaces every drawing. Silent: it is not reported through `onDrawingsChange`. */
  setDrawings(d: unknown[]): void;
  removeSelectedDrawing(): void;
  /**
   * Selects the next (`1`) or previous (`-1`) drawing in the order they were made, round the ends; with none selected it
   * starts at the first, or the last going back. The drawing is selected as a click selects it. Says which one it chose
   * (`index` counts from 1), or `null` when there is nothing to select: no drawings, or they are locked or hidden.
   */
  cycleDrawing(step: 1 | -1): { tool: DrawingTool; index: number; count: number } | null;
  /** Lets go of the selected drawing; the drawing stays. */
  deselectDrawing(): void;
  /** Removes every drawing, and reports it once. */
  clearDrawings(): void;
  /** Changes the selected drawing's style and reports it as one change. */
  styleSelectedDrawing(patch: Partial<DrawingStyle>): void;
  /** Gives a note its words. Empty words remove the note; `null` leaves it as it was (a new note that has none is dropped). */
  finishNote(id: string, text: string | null): void;
  setDrawingsLocked(b: boolean): void;
  setDrawingsVisible(b: boolean): void;
  setMagnet(b: boolean): void;

  /** `null` when the pointer leaves the chart. Returns the way to stop listening. */
  onCrosshair(cb: (p: CrosshairPoint | null) => void): () => void;
  /** Called once for each finished change to the drawings: one drawn, one let go after a drag, a style, a removal. */
  onDrawingsChange(cb: () => void): () => void;
  /** The tool being drawn: `null` once it is placed or cancelled (the cursor). */
  onDrawingTool(cb: (tool: DrawingTool | null) => void): () => void;
  /** The selected drawing, or `null` when none is. */
  onDrawingSelection(cb: (selection: DrawingSelection | null) => void): () => void;
  /** A note that wants its words: new, or opened with a double click. */
  onNoteEdit(cb: (edit: NoteEdit) => void): () => void;
  /** Called with the compared series' % after the crosshair moves, the view moves, or the series change; never while none is compared. */
  onCompare(cb: (readout: CompareReadout) => void): () => void;
  /** Called with the indicators' values after the crosshair moves and after they are calculated. */
  onIndicators(cb: (readouts: IndicatorReadouts) => void): () => void;
  /**
   * The same values as `onIndicators`, for the bar of a date (`yyyy-mm-dd`) rather than the one under the crosshair: what the
   * table of bars lists. A date the chart has no bar for gives none.
   */
  readIndicatorsAt(date: string): IndicatorReadouts;
  /** Called with where the panes are, after indicators are added or removed, the chart is resized or a pane is dragged. */
  onPanes(cb: (panes: PaneBox[]) => void): () => void;
  /** Called when the user lets go of a separator they dragged, with the new height of each indicator pane it changed. */
  onPaneResize(cb: (heights: Record<string, number>) => void): () => void;
  /** Called once the visible range settles after a zoom or a pan, and after new bars load. */
  onVisibleRange(cb: (r: VisibleRange) => void): () => void;

  /** Removes the crosshair and reports `null`, e.g. when focus leaves the chart or the bars change. */
  clearCrosshair(): void;
  /** Moves the crosshair by whole bars: a positive step goes later in time. */
  moveCrosshair(delta: number): void;
  /** A positive step zooms in. */
  zoom(step: number): void;
  scrollToEnd(): void;
  resize(): void;
  destroy(): void;
}
