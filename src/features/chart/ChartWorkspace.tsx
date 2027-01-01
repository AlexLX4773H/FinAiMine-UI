import { FunctionSquare } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { Country } from '../../app/country/country';
import { useCountry } from '../../app/country/CountryContext';
import { Tip } from '../../app/layout/Tip';
import { Missing } from '../../components/Missing';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { IndexBar } from '../../data/contract';
import { useStockScores } from '../../data/queries';
import { sessionDate, shortDate, weekdayDate } from '../../lib/format';
import { isTypingTarget } from '../../lib/keys';
import { moneyFor, type MoneyFormatters } from '../../lib/money';
import { type IndicatorConfig, type Interval, type RangeKey, type SavedFormula } from '../../lib/prefs/schema';
import { usePref } from '../../lib/prefs/usePref';
import { useMinWidth } from '../../lib/useMinWidth';
import { FormulaPanel } from '../formula/FormulaPanel';
import { registerFormulaIndicator } from '../formula/registerFormula';
import { aggregate, effectiveInterval, niftyAnchorDate, rangeAvailable, sameBars, sliceRange, type Bar } from './bars';
import styles from './ChartWorkspace.module.css';
import { assignColors, compareTarget, fundCompareId, NIFTY_ID, sanitizeCompare } from './compare';
import { ComparePopover, type CompareChip } from './ComparePopover';
import { CompareLegend, compareRows, rowText } from './CompareLegend';
import { DrawingBar } from './DrawingBar';
import { DrawingStyleBar } from './DrawingStyleBar';
import { toolForShortcut, toolSpec } from './drawingTools';
import type {
  ChartEngine,
  CompareReadout,
  CompareSeries,
  CrosshairPoint,
  DrawingSelection,
  DrawingTool,
  IndicatorReadouts,
  NoteEdit,
  PaneBox,
  VisibleRange,
} from './engine';
import { FUND_LAYOUT, fundDrawingsOwner, fundLayoutKey } from './fundLayout';
import { IndicatorMenu } from './IndicatorMenu';
import { catalogEntry, colorForNew, FORMULA_PREVIEW_ID, formulaKind, nextSeriesColor } from './indicators/catalog';
import { announceIndicators, DELIVERY_INDICATOR_KINDS, indicatorCells, SCORE_INDICATOR_KINDS, type TableCells, type TableColumn } from './indicators/readout';
import { createKlineEngine, type KlineEngineOptions } from './kline';
import {
  formatIntradayStatus,
  formatIstDateTimeFromMs,
  formatClock,
  INTRADAY_COMPARE_REASON,
  INTRADAY_DRAWINGS_REASON,
  INTRADAY_NO_DATA_REASON,
  INTRADAY_OLD_SERVER_REASON,
  intradayToBars,
  NO_INTRADAY_KINDS,
  sessionsForRange,
} from './intraday';
import { LayoutMenu } from './LayoutMenu';
import { PaneLegend, type ScoresLegendState } from './Legend';
import { NoteEditor } from './NoteEditor';
import { chartColors, seriesPalette } from './theme';
import { Toolbar } from './Toolbar';
import toolbarStyles from './Toolbar.module.css';
import { useCompareData, useFundNames } from './useCompareData';
import { useDrawingsPersistence } from './useDrawingsPersistence';
import { useIntraday } from './useIntraday';
import { LAYOUTS_UNREADABLE, useLayouts } from './useLayouts';

const START_STEP = -Number.MAX_SAFE_INTEGER;
const END_STEP = Number.MAX_SAFE_INTEGER;
const NOT_THERE = 'Not in the warehouse for this session';
/** Below this width the drawing column is hidden (design 9.2): drawings still show, the tools need a larger screen. */
const DRAWING_TOOLS_MIN_WIDTH = 600;
/**
 * A held arrow key repeats about thirty times a second; a screen reader that spoke each bar would never catch up. The
 * first move is said at once, and the rest wait: at most one announcement in this many milliseconds, the latest.
 */
const ANNOUNCE_EVERY_MS = 400;
const TABLE_OPEN_NOTE = 'Showing the bars as a table';
const TABLE_CLOSED_NOTE = 'Showing the chart';
const TABLE_DRAWING_NOTE = 'Drawing is off while the bars are shown as a table';
const DESELECTED_NOTE = 'Drawing deselected';
const LOADING_DRAWINGS = 'Your saved drawings are loading';
const UNREADABLE_DRAWINGS = "Your saved drawings couldn't be loaded, so drawing is off rather than risk replacing them";

/** What the table of bars is given: the bars on screen, and a column for each figure of the indicators the legend shows. */
export interface TableView {
  bars: Bar[];
  interval: Interval;
  /** True while viewing intraday bars (5-min or 15-min IST). */
  intraday?: boolean;
  /** In the legend's order and words. Stable while the same figures are shown. */
  columns: TableColumn[];
  /** An indicator's text by column id at a date (or epoch-seconds key for intraday), from the engine. */
  cell: (date: string) => TableCells;
}

/** How long the engine may take to report a range before the chart's own range is taken as the one on screen. */
export const RANGE_FALLBACK_MS = 1500;
const NO_COLUMNS: TableColumn[] = [];

/** What the chart is of. A fund's NAV is area only, with ranges, Compare and Layout, and its figures have 4 decimals. */
export type ChartKind = 'stock' | 'fund';

interface ChartWorkspaceProps {
  /** A stock's symbol, or a fund's code. */
  symbol: string;
  /** Default `stock`. A `fund` saves its layout under its own key, and never starts from the stock default. */
  kind?: ChartKind;
  /** What the chart calls the security where it names it (the legend, the compare legend), when that is not the symbol: a fund's name. */
  label?: string;
  /** What the Nifty 50 line is called. The fund page says it is there for reference, not as the fund's benchmark. */
  niftyLabel?: string;
  /** The whole daily history, oldest first. */
  bars: Bar[];
  /** The Nifty 50's closes, for the indicators that compare with it. Without them those show no values. */
  nifty?: readonly IndexBar[];
  /** The first and last visible bar, once a zoom or pan has settled; null while intraday data is loading or failed with no bars held. */
  onVisibleRange?: (range: VisibleRange | null) => void;
  /**
   * The bars on screen as a table. When given, the toolbar's overflow menu offers *View as table*, which is only a view:
   * it is not in the layout, so it is never saved and never an undo step.
   */
  renderTable?: (view: TableView) => ReactNode;
  /** Builds the chart in an element. Replaced by a fake in tests. */
  createEngine?: (container: HTMLElement, options?: KlineEngineOptions) => ChartEngine;
}

function Figure({ label, value }: { label: string; value: string | null }) {
  return (
    <span className={styles.figure}>
      {label}{' '}
      {value === null ? <Missing reason={NOT_THERE} focusable={false} /> : value}
    </span>
  );
}

/** A fund's figures under the crosshair: its NAV to 4 decimals, and nothing else (a NAV has no open, high, low or volume). */
function NavLegend({ name, point, money }: { name: string; point: CrosshairPoint | null; money: MoneyFormatters }) {
  const nav = point?.values.close;
  return (
    <div className={styles.legend} data-testid="chart-legend" aria-hidden="true">
      <span className={`${styles.name} ${styles.long}`} title={name}>
        {name}
      </span>
      {point && <span className={styles.date}>{shortDate(point.date)}</span>}
      <Figure label="NAV" value={nav == null ? null : money.num(nav, 4)} />
    </div>
  );
}

function Legend({
  symbol,
  interval,
  intraday,
  statusText,
  point,
  country,
  money,
}: {
  symbol: string;
  interval: Interval;
  intraday?: string | null;
  statusText?: string | null;
  point: CrosshairPoint | null;
  country: Country;
  money: MoneyFormatters;
}) {
  const v = point?.values;
  const price = (key: string) => (v?.[key] == null ? null : money.num(v[key], 2));
  const when = point
    ? point.t !== undefined
      ? formatIstDateTimeFromMs(point.t * 1000, country.timeZone)
      : shortDate(point.date)
    : null;
  return (
    <div className={styles.legend} data-testid="chart-legend" aria-hidden="true">
      <span className={styles.name}>
        {symbol} {'\u00B7'} {intraday ?? interval}
      </span>
      {when && <span className={styles.date}>{when}</span>}
      <Figure label="O" value={price('open')} />
      <Figure label="H" value={price('high')} />
      <Figure label="L" value={price('low')} />
      <Figure label="C" value={price('close')} />
      <Figure label="V" value={v?.volume == null ? null : money.shares(v.volume)} />
      {statusText && (
        <span className={styles.intradayStatus} data-testid="intraday-status">
          {statusText}
        </span>
      )}
    </div>
  );
}

/** Whether the chart would have to make the indicator again for `next` to be what `before` was: another kind, pane or plot. */
function sameKind(before: IndicatorConfig, next: IndicatorConfig): boolean {
  return before.kind === next.kind && before.pane === next.pane && before.formula?.style === next.formula?.style;
}

function lastPoint(bars: Bar[]): CrosshairPoint | null {
  const b = bars[bars.length - 1];
  if (!b) return null;
  return {
    date: b.date,
    ...(b.t !== undefined ? { t: b.t } : {}),
    values: {
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
      delivery_pct: b.delivery_pct,
    },
  };
}

/** What the keyboard's move says: the session and its close (a fund's NAV, to 4 decimals), then the indicators on view at that bar. */
function announcement(point: CrosshairPoint, indicators: string, compared: string, kind: ChartKind, money: MoneyFormatters): string {
  const close = point.values.close;
  const word = kind === 'fund' ? 'NAV' : 'close';
  const session = close == null ? `${sessionDate(point.date)}, no ${word}` : `${sessionDate(point.date)}, ${word} ${money.price(close, kind === 'fund' ? 4 : 2)}`;
  return [session, indicators, compared].filter((part) => part !== '').join('. ');
}

const INTERVAL_WORD: Record<Interval, string> = { D: 'daily', W: 'weekly', M: 'monthly' };

/** What the canvas shows, in words: the range, the bar size, how many bars, and the last close with its session. */
function summary(range: RangeKey, interval: Interval, shown: Bar[], kind: ChartKind, money: MoneyFormatters): string {
  let withClose: Bar | undefined;
  for (let i = shown.length - 1; i >= 0 && withClose === undefined; i -= 1) if (shown[i].close !== null) withClose = shown[i];
  const fund = kind === 'fund';
  const last =
    withClose === undefined
      ? `no ${fund ? 'NAVs' : 'closes'} in view`
      : `last ${fund ? 'NAV' : 'close'} ${money.price(withClose.close, fund ? 4 : 2)} on ${weekdayDate(withClose.date)}`;
  const noun = fund ? 'NAV' : 'bar';
  return `${range} ${INTERVAL_WORD[interval]}, ${shown.length} ${shown.length === 1 ? noun : `${noun}s`}, ${last}`;
}

/** The price chart and its toolbar. It owns one engine for as long as it is on screen. */
export function ChartWorkspace({
  symbol,
  kind = 'stock',
  label = symbol,
  niftyLabel: niftyLabelProp,
  bars,
  nifty,
  onVisibleRange,
  renderTable,
  createEngine = createKlineEngine,
}: ChartWorkspaceProps) {
  const country = useCountry();
  const money = useMemo(() => moneyFor(country), [country]);
  const niftyLabel = niftyLabelProp ?? country.indexName;
  // Held in a ref: an inline function would otherwise be a new engine on every render.
  const createEngineRef = useRef(createEngine);
  createEngineRef.current = createEngine;
  const countryRef = useRef(country);
  countryRef.current = country;
  // The layout is the one thing the user changes: every change can be undone, and each is saved for this stock.
  const isFund = kind === 'fund';
  // A fund's layout is its own: under its own key, starting from the fund layout and never from the stock default.
  const layouts = useLayouts(isFund ? fundLayoutKey(symbol) : symbol, isFund ? FUND_LAYOUT : undefined);
  const { layout, drawings, dispatch, commitDrawings, loadDrawings, undo, redo, canUndo, canRedo } = layouts;
  const { indicators, range: wantedRange } = layout;
  const requestedSessions = isFund ? null : sessionsForRange(wantedRange);
  const intradayQuery = useIntraday(symbol, requestedSessions, !isFund);
  const intradayUnavailable =
    !isFund && intradayQuery.olderServer
      ? INTRADAY_OLD_SERVER_REASON
      : !isFund && intradayQuery.noData
        ? INTRADAY_NO_DATA_REASON
        : undefined;
  const intradayHasBars = (intradayQuery.data?.bars.length ?? 0) > 0;
  const isIntraday = !isFund && requestedSessions !== null && intradayUnavailable === undefined && intradayHasBars;
  const intradayLoading = !isFund && requestedSessions !== null && intradayUnavailable === undefined && !intradayHasBars && intradayQuery.isPending;
  const intradayFailed = !isFund && requestedSessions !== null && intradayUnavailable === undefined && !intradayHasBars && intradayQuery.isError;
  const intradayEmpty =
    !isFund && requestedSessions !== null && intradayUnavailable === undefined && !intradayHasBars && !intradayQuery.isPending && !intradayQuery.isError;
  const intradayBlocked = intradayLoading || intradayFailed || intradayEmpty;
  const isIntradayView = isIntraday || intradayBlocked;
  const lastDaily = bars[bars.length - 1]?.date;
  // A range the history cannot cover shows the longest one it can. Older servers or empty intraday fall back 1D/2D to All, 1W to daily.
  const range: RangeKey =
    !isFund && (wantedRange === '1D' || wantedRange === '2D')
      ? intradayUnavailable
        ? 'All'
        : wantedRange
      : isIntradayView
        ? wantedRange
        : rangeAvailable(bars, wantedRange)
          ? wantedRange
          : 'All';
  // A NAV has one type and one bar size, whatever a layout says. On 1W/2W/1M, weekly/monthly bars fall back to daily
  // without overwriting the saved interval, so switching back to a longer range restores it.
  const type = isFund ? 'area' : layout.type;
  const interval: Interval = isFund ? 'D' : isIntradayView ? 'D' : effectiveInterval(layout.interval, range);
  const intradayBars = useMemo(
    () => (isIntraday ? intradayToBars(intradayQuery.data?.bars ?? [], requestedSessions === 5, country.timeZone) : []),
    [isIntraday, intradayQuery.data?.bars, requestedSessions, country.timeZone],
  );
  const intradaySpan = requestedSessions === 5 ? 15 : 5;
  const intradayLabel = isIntradayView ? `${intradaySpan}m` : null;
  const intradayStatusText = isIntraday
    ? formatIntradayStatus(intradayQuery.data, { isError: intradayQuery.isError, retryAtMs: intradayQuery.retryAtMs, timeZone: country.timeZone })
    : null;
  const intradayLoadingText =
    wantedRange === '1D'
      ? "Loading today's prices\u2026"
      : wantedRange === '2D'
        ? "Loading the last 2 days' prices\u2026"
        : "Loading this week's prices\u2026";
  const intradayErrorText = intradayQuery.retryAtMs
    ? `Couldn't load intraday prices. Trying again at ${formatClock(intradayQuery.retryAtMs, country.timeZone)}.`
    : "Couldn't load intraday prices.";
  // What the layout's compare list names as this very security, which it never compares with itself.
  const ownId = isFund ? fundCompareId(symbol) : symbol;
  const [engine, setEngine] = useState<ChartEngine | null>(null);
  const [point, setPoint] = useState<CrosshairPoint | null>(null);
  const [readouts, setReadouts] = useState<IndicatorReadouts>({});
  const [panes, setPanes] = useState<PaneBox[]>([]);
  // What the engine last read for the compared series, with the series it read them for: the legend trusts figures only
  // for the series now on the chart, so it never shows what was true before a series' closes arrived.
  const [compareState, setCompareState] = useState<{ readout: CompareReadout; series: CompareSeries[] } | null>(null);
  const sentSeries = useRef<CompareSeries[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchFocus, setSearchFocus] = useState(0);
  // What the status line says, with a count: the same words said twice are two changes to a screen reader, which only
  // speaks what changed, so each message is a new node.
  const [statusLine, setStatusLine] = useState({ text: '', count: 0 });
  const setAnnounce = useCallback((text: string) => setStatusLine((prev) => ({ text, count: prev.count + 1 })), []);
  // The bar the keyboard last moved to. What is said about it is made once its indicators' values have arrived too.
  const [moved, setMoved] = useState<CrosshairPoint | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  // What the chart reports as on screen: the table lists exactly these bars. A view, not a layout: nothing here is saved.
  const [visible, setVisible] = useState<VisibleRange | null>(null);
  const [tableView, setTableView] = useState(false);
  // Drawing: the tool being placed (`null` is the cursor), the drawing that is selected, and the note being typed.
  const [tool, setTool] = useState<DrawingTool | null>(null);
  const [selection, setSelection] = useState<DrawingSelection | null>(null);
  const [noteEdit, setNoteEdit] = useState<NoteEdit | null>(null);
  const [magnet, setMagnet] = useState(false);
  const [locked, setLocked] = useState(false);
  const [hidden, setHidden] = useState(false);
  const toolsShown = useMinWidth(DRAWING_TOOLS_MIN_WIDTH);
  // The formula editor: a panel under the chart.
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [library] = usePref('formulas');

  // The root is state as well as a ref: menus and tooltips are drawn inside it, which a fullscreen root needs.
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const setRootElement = useCallback((el: HTMLDivElement | null) => {
    rootRef.current = el;
    setRoot(el);
  }, []);
  const chartRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const formulaButtonRef = useRef<HTMLButtonElement>(null);
  // The drawings as the chart has them, as text: what it reported or was given last, so a drawing the history holds that
  // the chart already shows (its own change, the saved ones) is never put on the chart again.
  const shownDrawings = useRef('[]');
  const keyboardMove = useRef(false);
  // Where focus was when `/` opened the indicator menu, so closing it puts focus back there and not on the button.
  const menuReturnFocus = useRef<HTMLElement | null>(null);
  const visibleRangeRef = useRef(onVisibleRange);
  visibleRangeRef.current = onVisibleRange;
  const intradayBlockedRef = useRef(intradayBlocked);
  intradayBlockedRef.current = intradayBlocked;
  // The pane heights the chart has been given or has reported, so none is sent back to where it came from.
  const appliedHeights = useRef(new Map<string, number>());
  const helpId = useId();
  const summaryId = useId();
  const formulaId = useId();
  const persistence = useDrawingsPersistence(engine, isFund ? fundDrawingsOwner(symbol) : symbol);

  // Announce intraday market/status changes politely when bars are already held (never on every minute tick).
  const statusKind = isIntraday
    ? intradayQuery.isError
      ? 'error'
      : `${intradayQuery.data?.status ?? 'none'}:${intradayQuery.data?.market ?? 'closed'}`
    : '';
  const prevStatusKind = useRef('');
  useEffect(() => {
    if (statusKind !== '' && statusKind !== prevStatusKind.current && intradayStatusText) {
      setAnnounce(intradayStatusText);
    }
    prevStatusKind.current = statusKind;
  }, [statusKind, intradayStatusText, setAnnounce]);

  // Clear visible range and crosshair while intraday data is loading or failed with nothing held,
  // so neither the legend nor VS NIFTY 50 ever displays stale daily figures under an intraday label.
  useEffect(() => {
    if (!intradayBlocked) return;
    setVisible(null);
    setPoint(null);
    setMoved(null);
    // Loading is "not known yet"; after a failure there is nothing to wait for, so what compares over the range gets a
    // single session, which is too short to compare.
    visibleRangeRef.current?.(intradayLoading || !lastDaily ? null : { from: lastDaily, to: lastDaily });
  }, [intradayBlocked, intradayLoading, lastDaily]);

  // The chart is given all of the history (or intraday bars for 1D/2D/1W); while intraday is loading or failed with
  // no bars held, give the engine an empty list so daily bars are never drawn under an intraday label.
  const dailyAll = useMemo(() => aggregate(bars, interval), [bars, interval]);
  const all = isIntradayView ? intradayBars : dailyAll;
  const shown = useMemo(() => (isIntradayView ? intradayBars : sliceRange(dailyAll, range)), [isIntradayView, intradayBars, dailyAll, range]);
  const windowFrom = isIntradayView ? null : (shown[0]?.date ?? null);
  // Made when the bars or the range change, not on each move of the crosshair.
  const summaryText = useMemo(() => {
    if (intradayLoading) return `${range} ${intradayLoadingText}`;
    if (intradayFailed) return `${range} ${intradayErrorText}`;
    if (intradayEmpty) return `${range} ${INTRADAY_NO_DATA_REASON}`;
    return summary(range, interval, shown, kind, money);
  }, [intradayLoading, intradayFailed, intradayEmpty, intradayLoadingText, intradayErrorText, range, interval, shown, kind, money]);
  // The table lists what the chart says is on screen; before it has said, the chosen range.
  const tableBars = useMemo(() => {
    if (!visible) return shown;
    if (isIntraday) {
      if (visible.fromT !== undefined && visible.toT !== undefined) {
        return all.filter((b) => b.t !== undefined && b.t >= (visible.fromT as number) && b.t <= (visible.toT as number));
      }
      return all;
    }
    return all.filter((b) => b.date >= visible.from && b.date <= visible.to);
  }, [all, shown, visible, isIntraday]);
  // A chart that never reports its range (it failed to draw, or has not yet) must not leave what waits on it waiting for good.
  useEffect(() => {
    if (visible !== null || shown.length === 0) return undefined;
    const range: VisibleRange = { from: shown[0].date, to: shown[shown.length - 1].date };
    const timer = setTimeout(() => {
      setVisible(range);
      visibleRangeRef.current?.(range);
    }, RANGE_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [visible, shown]);
  // The table's indicator columns are the figures the legend shows now, and each row's are read for its own date by the same
  // words. The reader reads the engine, never `readouts` (those are the crosshair's bar), so a move of the crosshair does not
  // make a new one and draw the table again. What it does depend on is which figures the engine has calculated: the first
  // reading after an indicator is added finds none, and the reader must be new when they arrive.
  const calculated = tableView ? JSON.stringify(Object.entries(readouts).map(([id, values]) => [id, values.map((v) => v.key)])) : '';
  const columnList = tableView && renderTable ? indicatorCells(indicators, readouts, all.length, country).map(({ id, label }) => ({ id, label })) : NO_COLUMNS;
  const columnsKey = JSON.stringify(columnList);
  const tableColumns = useMemo(() => JSON.parse(columnsKey) as TableColumn[], [columnsKey]);
  const tableCell = useCallback(
    (date: string): TableCells => {
      const cells = indicatorCells(indicators, engine ? engine.readIndicatorsAt(date) : {}, all.length, country);
      return Object.fromEntries(cells.map((c) => [c.id, c.text]));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `calculated` is not read: it makes a new reader when the engine's figures arrive (see above)
    [engine, indicators, all, calculated, country],
  );
  // The index's closes by date. They go to the indicators that read them, never into the bars, so their arrival leaves the view alone.
  const niftyCloses = useMemo(
    () => new Map((nifty ?? []).flatMap((b) => (b.close === null ? [] : [[b.date, b.close] as [string, number]]))),
    [nifty],
  );
  const rebasedAt = useMemo(() => niftyAnchorDate(shown, niftyCloses), [shown, niftyCloses]);

  // One engine per mount: made here, destroyed in the cleanup. StrictMode runs this twice and the first is torn down.
  useEffect(() => {
    const element = chartRef.current;
    if (!element) return undefined;
    const made =
      countryRef.current.id === 'in'
        ? createEngineRef.current(element)
        : createEngineRef.current(element, { country: countryRef.current });
    const watcher = new ResizeObserver(() => made.resize());
    watcher.observe(element);
    const stopCrosshair = made.onCrosshair((p) => {
      setPoint(p);
      if (keyboardMove.current && p) setMoved(p);
    });
    const stopRange = made.onVisibleRange((r) => {
      if (intradayBlockedRef.current) return;
      setVisible(r);
      visibleRangeRef.current?.(r);
    });
    const stopReadouts = made.onIndicators(setReadouts);
    const stopPanes = made.onPanes(setPanes);
    const stopCompare = made.onCompare((readout) => setCompareState({ readout, series: sentSeries.current }));
    // A pane the user dragged is the height to keep, once they let go: one drag is one step. It is noted as applied, so
    // it is not sent back to the chart.
    const stopResize = made.onPaneResize((heights) => {
      Object.entries(heights).forEach(([id, height]) => appliedHeights.current.set(id, height));
      dispatch({ type: 'setPaneHeights', heights });
    });
    // A finished drawing change is one step in the history (and is saved by `useDrawingsPersistence`).
    const stopDrawings = made.onDrawingsChange(() => {
      const list = made.getDrawings();
      shownDrawings.current = JSON.stringify(list);
      commitDrawings(list);
    });
    const stopTool = made.onDrawingTool(setTool);
    const stopSelection = made.onDrawingSelection(setSelection);
    const stopNote = made.onNoteEdit(setNoteEdit);
    setEngine(made);
    return () => {
      stopDrawings();
      stopTool();
      stopSelection();
      stopNote();
      stopCrosshair();
      stopRange();
      stopReadouts();
      stopPanes();
      stopCompare();
      stopResize();
      watcher.disconnect();
      made.destroy();
      setEngine(null);
      setVisible(null);
      setTool(null);
      setSelection(null);
      setNoteEdit(null);
    };
  }, [dispatch, commitDrawings]);

  // What the bars are comes before the bars: it decides which of them can be drawn.
  useEffect(() => engine?.setSeriesKind(isFund ? 'nav' : 'price'), [engine, isFund]);
  useEffect(() => engine?.setType(type), [engine, type]);
  useEffect(() => engine?.setMagnet(magnet), [engine, magnet]);
  useEffect(() => engine?.setDrawingsLocked(locked), [engine, locked]);
  useEffect(() => engine?.setDrawingsVisible(!hidden && !isIntradayView), [engine, hidden, isIntradayView]);
  // What one bar is comes before the bars of that size.
  useEffect(() => engine?.setIntraday?.(isIntradayView, intradaySpan), [engine, isIntradayView, intradaySpan]);
  useEffect(() => engine?.setPrevClose?.(isIntraday && wantedRange === '1D' ? (intradayQuery.data?.prev_close ?? null) : null), [engine, isIntraday, wantedRange, intradayQuery.data?.prev_close]);
  useEffect(() => engine?.setBarSize(interval), [engine, interval]);

  // The range is a window onto the bars, so choosing one moves the view and never sends bars. It comes before the bars:
  // new ones fit the view to the window that is set.
  useEffect(() => engine?.setRange(windowFrom), [engine, windowFrom]);
  useEffect(() => engine?.setNifty(niftyCloses), [engine, niftyCloses]);

  // New bars re-fit the view, which would throw away the user's zoom, so only bars that really changed are sent: a
  // refetch with the same figures, a range, or an indicator change leaves the chart as it is. Intraday polls update
  // incrementally through `updateBars` so zoom, scroll, crosshair and indicators stay put.
  const modeKey = isIntradayView ? `intraday:${requestedSessions}` : `daily:${interval}`;
  const sentBars = useRef<{ engine: ChartEngine; bars: Bar[]; modeKey: string } | null>(null);
  useEffect(() => {
    if (!engine) return;
    const sent = sentBars.current;
    if (sent && sent.engine === engine && sent.modeKey === modeKey && sameBars(sent.bars, all)) return;
    const sameIntradayMode = isIntraday && sent && sent.engine === engine && sent.modeKey === modeKey && sent.bars.length > 0;
    sentBars.current = { engine, bars: all, modeKey };
    if (sameIntradayMode && engine.updateBars) engine.updateBars(all);
    else engine.setBars(all);
  }, [engine, all, isIntraday, modeKey]);

  // Delivery indicators have no data in the US (even if a saved layout holds them) and no intraday data anywhere.
  // Keep them untouched in the saved layout so switching back restores them.
  const drawnIndicators = useMemo(
    () =>
      indicators.filter(
        (i) => (country.hasDelivery || !DELIVERY_INDICATOR_KINDS.has(i.kind)) && (!isIntradayView || !NO_INTRADAY_KINDS.has(i.kind)),
      ),
    [indicators, isIntradayView, country.hasDelivery],
  );
  const wantsScores = !isFund && !isIntradayView && drawnIndicators.some((i) => SCORE_INDICATOR_KINDS.has(i.kind));
  const scoresQuery = useStockScores(symbol, wantsScores);
  const scoresLegend = useMemo<ScoresLegendState>(
    () => ({
      data: scoresQuery.data ?? null,
      loading: wantsScores && scoresQuery.isPending,
      error: wantsScores && scoresQuery.isError,
    }),
    [scoresQuery.data, scoresQuery.isPending, scoresQuery.isError, wantsScores],
  );
  useEffect(() => {
    if (!engine || !wantsScores) return;
    engine.setScores?.(scoresQuery.data ?? null);
  }, [engine, wantsScores, scoresQuery.data]);

  // The chart follows the layout: what was added is created, what changed is updated, what is gone is removed.
  const syncedIndicators = useRef<{ engine: ChartEngine; byId: Map<string, IndicatorConfig> } | null>(null);
  useEffect(() => {
    if (!engine) return;
    if (syncedIndicators.current?.engine !== engine) syncedIndicators.current = { engine, byId: new Map() };
    const { byId } = syncedIndicators.current;
    const wanted = new Set(drawnIndicators.map((i) => i.id));
    byId.forEach((_, id) => {
      if (wanted.has(id)) return;
      engine.removeIndicator(id);
      byId.delete(id);
      appliedHeights.current.delete(id);
    });
    drawnIndicators.forEach((cfg) => {
      const before = byId.get(cfg.id);
      if (before && !sameKind(before, cfg)) {
        // A layout that was applied can put another indicator under an id: it is a new one, not a changed one.
        engine.removeIndicator(cfg.id);
        appliedHeights.current.delete(cfg.id);
        engine.addIndicator(cfg);
      } else if (!before) engine.addIndicator(cfg);
      else if (before !== cfg) engine.updateIndicator(cfg);
      byId.set(cfg.id, cfg);
    });
  }, [engine, drawnIndicators]);

  // A saved pane height is applied when its pane exists, and again when an undo changes it. A pane with no height saved
  // (the first drag undone) goes back to the height it starts with.
  useEffect(() => {
    if (!engine) return;
    indicators.forEach(({ id }) => {
      const height = layout.paneHeights[id];
      if (appliedHeights.current.get(id) === height) return;
      if (height === undefined) appliedHeights.current.delete(id);
      else appliedHeights.current.set(id, height);
      engine.setPaneHeight(id, height ?? null);
    });
  }, [engine, indicators, layout.paneHeights]);

  // The series compared with the stock: the ids the layout holds (never the stock itself), each with its history as it
  // arrives, a name and a colour. A series that arrives late is drawn when it does, with no bars sent and the view left alone.
  const palette = useMemo(() => seriesPalette(), []);
  const silver = useMemo(() => chartColors().silver, []);
  const compareIds = useMemo(
    () => sanitizeCompare(layout.compare, ownId).filter((id) => country.hasFunds || compareTarget(id).kind !== 'fund'),
    [layout.compare, ownId, country.hasFunds],
  );
  const loads = useCompareData(compareIds);
  const fundNames = useFundNames(compareIds.some((id) => compareTarget(id).kind === 'fund'));
  // A series keeps its colour while it stays on the chart, so taking one off never repaints the rest.
  const colorsRef = useRef(new Map<string, string>());
  // The colours on the price pane are shared: a compare line avoids an indicator's colour, and a new indicator a line's.
  const priceColors = indicators.flatMap((i) => (i.pane === 'price' && i.color !== null ? [i.color] : []));
  const priceColorsKey = priceColors.join('|');
  const compareColors = useMemo(() => {
    const next = assignColors(compareIds, colorsRef.current, palette, silver, priceColorsKey === '' ? [] : priceColorsKey.split('|'));
    colorsRef.current = next;
    return next;
  }, [compareIds, palette, silver, priceColorsKey]);
  const compareSeries = useMemo(
    () =>
      compareIds.map((id): CompareSeries => {
        const target = compareTarget(id);
        const name = target.kind === 'nifty' ? niftyLabel : target.kind === 'stock' ? target.symbol : (fundNames.get(id) ?? target.code);
        return {
          id,
          label: name,
          color: compareColors.get(id) ?? silver,
          dashed: id === NIFTY_ID,
          points: loads[id]?.points ?? [],
        };
      }),
    [compareIds, compareColors, loads, fundNames, silver, niftyLabel],
  );
  useEffect(() => {
    sentSeries.current = compareSeries;
    engine?.setCompare(isIntradayView ? [] : compareSeries);
    if (compareSeries.length === 0 || isIntradayView) setCompareState(null);
  }, [engine, compareSeries, isIntradayView]);
  const compareReadout = compareState?.readout ?? null;
  const compareFresh = compareState?.series === compareSeries;
  const compareView = useMemo(
    () => compareRows(label, compareSeries, loads, compareReadout, compareFresh),
    [label, compareSeries, loads, compareReadout, compareFresh],
  );
  const chips = useMemo(
    () => compareSeries.map(({ id, label, color, dashed }): CompareChip => ({ id, label, color, dashed })),
    [compareSeries],
  );

  // What the keyboard's move says is made when its bar's indicator values are in: the same render has both.
  const compared = compareView.map((row) => rowText(row, country.locale)).join(', ');
  const spoken = useRef({ indicators, readouts, bars: all.length, compared });
  spoken.current = { indicators, readouts, bars: all.length, compared };
  // Throttled: the first move now, then no more than one in `ANNOUNCE_EVERY_MS`, always the latest (see the constant).
  // A held key (an arrow along the bars, a bracket through the drawings) repeats; each says its words through here.
  const lastSaid = useRef(Number.NEGATIVE_INFINITY);
  const waiting = useRef<{ timer: number; text: string } | null>(null);
  const sayThrottled = useCallback(
    (text: string) => {
      const wait = ANNOUNCE_EVERY_MS - (Date.now() - lastSaid.current);
      if (wait <= 0) {
        lastSaid.current = Date.now();
        setAnnounce(text);
      } else if (waiting.current) {
        waiting.current.text = text;
      } else {
        const pending = { timer: 0, text };
        pending.timer = window.setTimeout(() => {
          waiting.current = null;
          lastSaid.current = Date.now();
          setAnnounce(pending.text);
        }, wait);
        waiting.current = pending;
      }
    },
    [setAnnounce],
  );
  useEffect(() => {
    if (moved) {
      const { indicators: on, readouts: read, bars: count, compared: said } = spoken.current;
      sayThrottled(announcement(moved, announceIndicators(on, read, count, country), compareSeries.length > 0 ? said : '', kind, money));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the series are read as they are when the keyboard moves; a new series is not a move
  }, [moved]);
  useEffect(
    () => () => {
      if (waiting.current) window.clearTimeout(waiting.current.timer);
    },
    [],
  );

  // The saved drawings are where the history starts for them: not a step.
  const savedDrawings = persistence.loaded;
  useEffect(() => {
    if (!savedDrawings) return;
    shownDrawings.current = JSON.stringify(savedDrawings);
    loadDrawings(savedDrawings);
  }, [savedDrawings, loadDrawings]);

  // An undo or a redo that changes the drawings puts them on the chart (silently: it is not a new step) and saves them.
  const seenDrawings = useRef(drawings);
  const saveDrawings = persistence.save;
  useEffect(() => {
    if (drawings === seenDrawings.current) return;
    seenDrawings.current = drawings;
    if (!engine || !persistence.ready) return;
    const text = JSON.stringify(drawings);
    if (text === shownDrawings.current) return;
    shownDrawings.current = text;
    engine.setDrawings(drawings);
    saveDrawings(drawings);
  }, [engine, drawings, persistence.ready, saveDrawings]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    // A refused request (the browser, a policy, a missing user gesture) leaves the button showing what is true.
    const resync = () => setFullscreen(document.fullscreenElement === rootRef.current);
    try {
      const request = document.fullscreenElement ? document.exitFullscreen() : rootRef.current?.requestFullscreen();
      void request?.catch(resync);
    } catch {
      resync();
    }
  }, []);

  // Leaving the chart takes the crosshair with it, so no old figure waits under a pointer that is gone.
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) engine?.clearCrosshair();
  };

  /** Selects the next or previous drawing and says which. False when there is none to select, so the key is left to the browser (Page Down scrolls). */
  const cycleDrawings = (step: 1 | -1): boolean => {
    const picked = engine?.cycleDrawing(step) ?? null;
    if (!picked) return false;
    sayThrottled(`${toolSpec(picked.tool).label} selected, ${picked.index} of ${picked.count}`);
    return true;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // With the bars shown as a table the arrows scroll it: the chart under it keeps still.
    if (!engine || tableView || event.ctrlKey || event.metaKey || event.altKey) return;
    // The drawing bar, its style bar and a note being typed have keys of their own.
    if (event.target instanceof Element && (isTypingTarget(event.target) || event.target.closest('[data-drawing-ui]'))) return;
    // Shift with an arrow or Home/End is not ours: the browser keeps it (a selection, for one). `+` needs Shift on many keyboards.
    if (event.shiftKey && (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End')) return;
    const move = (delta: number) => {
      keyboardMove.current = true;
      try {
        engine.moveCrosshair(delta);
      } finally {
        keyboardMove.current = false;
      }
    };
    switch (event.key) {
      case 'ArrowLeft':
        move(-1);
        break;
      case 'ArrowRight':
        move(1);
        break;
      case 'Home':
        move(START_STEP);
        break;
      case 'End':
        move(END_STEP);
        break;
      case ']':
      case 'PageDown':
        if (!cycleDrawings(1)) return;
        break;
      case '[':
      case 'PageUp':
        if (!cycleDrawings(-1)) return;
        break;
      case '+':
      case '=':
        engine.zoom(1);
        break;
      case '-':
      case '_':
        engine.zoom(-1);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const drawingsOn = persistence.ready && toolsShown && !tableView && !isIntradayView;
  const startTool = useCallback(
    (next: DrawingTool | null) => {
      if (!engine) return;
      if (next === null) {
        engine.cancelDrawing();
      } else if (drawingsOn) {
        // A drawing that is locked or hidden could not be placed, so starting one lifts both.
        if (locked) {
          engine.setDrawingsLocked(false);
          setLocked(false);
        }
        if (hidden) {
          engine.setDrawingsVisible(true);
          setHidden(false);
        }
        engine.startDrawing(next);
      } else {
        return;
      }
      setTool(next);
    },
    [engine, drawingsOn, locked, hidden],
  );

  const removeAllDrawings = useCallback(() => engine?.clearDrawings(), [engine]);

  const changeTableView = (on: boolean) => {
    // A drawing that is half placed would be placed on a chart nobody can see.
    if (on) startTool(null);
    setTableView(on);
    setAnnounce(on ? TABLE_OPEN_NOTE : TABLE_CLOSED_NOTE);
  };

  // Undo, redo, the drawing keys and the indicator search belong to the workspace: they act only while focus is inside
  // it, and never while someone is typing (a text field keeps its own undo, its own Del and its own Esc).
  const onRootKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || isTypingTarget(event.target instanceof Element ? event.target : null)) return;
    // The formula editor's own controls (its separator, its buttons) have keys of their own.
    if (event.target instanceof Element && event.target.closest('[data-formula-ui], [data-layout-ui]')) return;
    // `code`, not `key`: on macOS Alt changes what the key types, never which key it is.
    const shortcut = toolForShortcut(event);
    if (shortcut !== null) {
      if (!event.repeat && drawingsOn) {
        event.preventDefault();
        startTool(shortcut);
      }
      return;
    }
    if (event.altKey) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && key === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    } else if (mod && !event.shiftKey && key === 'y') {
      event.preventDefault();
      redo();
    } else if (!mod && event.key === '/' && !isFund) {
      event.preventDefault();
      menuReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setMenuOpen(true);
      setSearchFocus((n) => n + 1);
    } else if (!mod && event.key === 'Escape' && tool !== null) {
      // Back to the cursor. A menu that was open took the Esc already (it prevents the default).
      event.preventDefault();
      startTool(null);
    } else if (!mod && event.key === 'Escape' && selection !== null && engine) {
      // A tool in use took the Esc above; this one lets go of the selected drawing, which stays.
      event.preventDefault();
      engine.deselectDrawing();
      // The style bar the focus may have been in is gone with the selection.
      if (event.target instanceof Element && event.target.closest('[data-drawing-ui]')) stageRef.current?.focus();
      setAnnounce(DESELECTED_NOTE);
    } else if (!mod && event.key === 'Delete' && selection !== null && engine) {
      event.preventDefault();
      engine.removeSelectedDrawing();
      setAnnounce(`${toolSpec(selection.tool).label} deleted`);
    }
  };

  const finishNote = (text: string | null, refocus: boolean) => {
    if (noteEdit) engine?.finishNote(noteEdit.id, text);
    setNoteEdit(null);
    // The input is gone, and focus with it: when the keyboard ended the edit, the chart's keys need it back. A click or a
    // Tab to another control has put focus where the user meant it, and it stays there.
    if (refocus) stageRef.current?.focus();
  };

  /** Puts a formula on the chart as one step, under the kind `registerFormulaIndicator` answers with (it also makes sure the shared formula indicators are registered). */
  const addFormula = (formula: SavedFormula, saved: boolean) => {
    dispatch({ type: 'addFormula', kind: registerFormulaIndicator(formula), formula });
    // Spoken through the chart's own status, where a keyboard move is.
    setAnnounce(
      `${formula.name} plotted in ${formula.plotIn === 'price' ? 'the price pane' : 'a new pane'}${saved ? '. Saved to My formulas' : ''}`,
    );
  };
  // Closing puts focus back on the button that opened the panel, which is what opened it whichever way it was closed.
  const closeFormula = () => {
    setFormulaOpen(false);
    formulaButtonRef.current?.focus();
  };
  // The formula being written is drawn by the chart and labelled by a legend row of its own; it is not in the layout.
  const [previewing, setPreviewing] = useState<SavedFormula | null>(null);
  const previewFormula = useCallback(
    (formula: SavedFormula | null) => {
      engine?.previewFormula(formula);
      setPreviewing(formula);
    },
    [engine],
  );
  const previewConfig = useMemo<IndicatorConfig | null>(
    () =>
      previewing && {
        id: FORMULA_PREVIEW_ID,
        kind: formulaKind(previewing.name),
        params: [],
        color: previewing.color,
        width: previewing.width,
        visible: true,
        pane: previewing.plotIn,
        formula: { expr: previewing.expr, style: previewing.style },
      },
    [previewing],
  );

  // A confirmation is a toast, which lives in the app shell: a fullscreen chart hides the shell, so there it is spoken instead.
  const confirm = (message: string) => (fullscreen ? setAnnounce(message) : void toast(message));

  const pricePane = drawnIndicators.filter((i) => i.pane === 'price');
  const ownPanes = drawnIndicators.filter((i) => i.pane === 'own');
  const skippedIntraday = isIntraday
    ? indicators.filter((i) => NO_INTRADAY_KINDS.has(i.kind) && (country.hasDelivery || !DELIVERY_INDICATOR_KINDS.has(i.kind)))
    : [];
  const skippedNames = skippedIntraday.map((i) => catalogEntry(i.kind)?.label ?? i.kind).join(', ');
  // No pane has a place (the price pane included) until the chart reports where it laid it out; `null` keeps its legend unseen meanwhile.
  const topOf = (id: string) => panes.find((p) => p.id === id)?.top ?? null;
  const addIndicator = (kind: string) => {
    const spec = catalogEntry(kind);
    if (!spec) return;
    const used = [...indicators.flatMap((i) => (i.color === null ? [] : [i.color])), ...compareColors.values()];
    dispatch({ type: 'addIndicator', kind, color: colorForNew(spec, used, seriesPalette()) });
  };
  const removeKind = (kind: string) => dispatch({ type: 'removeKind', kind });

  return (
    <div className={styles.root} ref={setRootElement} onKeyDown={onRootKeyDown} data-formula-open={formulaOpen ? 'true' : undefined}>
      <Toolbar
        bars={bars}
        range={range}
        onRange={(value) => dispatch({ type: 'setRange', value })}
        interval={interval}
        onInterval={(value) => dispatch({ type: 'setInterval', value })}
        type={type}
        onType={(value) => dispatch({ type: 'setType', value })}
        fullscreen={fullscreen}
        canFullscreen={Boolean(document.fullscreenEnabled)}
        onFullscreen={toggleFullscreen}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        intradayUnavailable={intradayUnavailable}
        drawingToolsHidden={!toolsShown}
        reduced={isFund}
        tableView={renderTable ? tableView : undefined}
        onTableView={renderTable ? changeTableView : undefined}
        indicators={
          isFund ? undefined : (
          <IndicatorMenu
            indicators={indicators}
            onAdd={addIndicator}
            onRemove={removeKind}
            formulas={library.items}
            onAddFormula={(formula) => addFormula(formula, false)}
            open={menuOpen}
            onOpenChange={(open) => {
              // Opened from its button, closing returns to the button.
              if (open && !menuOpen) menuReturnFocus.current = null;
              setMenuOpen(open);
            }}
            returnFocus={menuReturnFocus}
            focusSignal={searchFocus}
            container={root}
          />
          )
        }
        formula={
          <Tip label="Plot a formula" side="bottom" container={root}>
            <button
              ref={formulaButtonRef}
              type="button"
              className={toolbarStyles.trigger}
              data-core=""
              aria-expanded={formulaOpen}
              aria-controls={formulaOpen ? formulaId : undefined}
              onClick={() => (formulaOpen ? closeFormula() : setFormulaOpen(true))}
            >
              <FunctionSquare size={14} strokeWidth={1.5} aria-hidden />
              <span className={toolbarStyles.label}>Formula</span>
            </button>
          </Tip>
        }
        compare={
          <ComparePopover
            symbol={ownId}
            name={label}
            chips={chips}
            onChange={(ids) => dispatch({ type: 'setCompare', symbols: ids })}
            container={root}
            unavailable={isIntradayView ? INTRADAY_COMPARE_REASON : undefined}
          />
        }
        layouts={(slot) => (
          <LayoutMenu
            layouts={layouts}
            fund={isFund}
            container={root}
            onAnnounce={setAnnounce}
            onConfirm={confirm}
            compact={slot.compact}
            open={slot.open}
            onOpenChange={slot.onOpenChange}
            returnFocusTo={slot.returnFocusTo}
          />
        )}
        portalContainer={root}
      />
      {layouts.unreadable && (
        <p className={styles.notice} role="status">
          {LAYOUTS_UNREADABLE}
        </p>
      )}
      <div
        className={styles.stage}
        role="group"
        aria-label={isFund ? `${label} NAV chart` : `${symbol} price chart`}
        aria-describedby={`${helpId} ${summaryId}`}
        ref={stageRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      >
        {isFund ? (
          <NavLegend name={label} point={point ?? lastPoint(shown)} money={money} />
        ) : (
          <Legend
            symbol={symbol}
            interval={interval}
            intraday={intradayLabel}
            statusText={intradayStatusText}
            point={intradayBlocked ? null : (point ?? lastPoint(shown))}
            country={country}
            money={money}
          />
        )}
        {skippedIntraday.length > 0 && (
          <p className={styles.intradayNote} data-testid="intraday-skipped-indicators">
            {`${skippedNames}: no intraday data — shown on daily views.`}
          </p>
        )}
        {!isIntradayView && compareSeries.length > 0 && <CompareLegend rows={compareView} base={compareReadout?.base ?? null} date={compareReadout?.date ?? null} container={root} />}
        <div className={styles.body}>
          {toolsShown && (
            <DrawingBar
              tool={tool}
              onTool={startTool}
              magnet={magnet}
              onMagnet={setMagnet}
              locked={locked}
              onLocked={setLocked}
              hidden={hidden}
              onHidden={setHidden}
              count={drawings.length}
              onRemoveAll={removeAllDrawings}
              unavailable={
                tableView
                  ? TABLE_DRAWING_NOTE
                  : isIntradayView
                    ? INTRADAY_DRAWINGS_REASON
                    : persistence.ready
                      ? undefined
                      : persistence.unreadable
                        ? UNREADABLE_DRAWINGS
                        : LOADING_DRAWINGS
              }
              portalContainer={root}
            />
          )}
          <div className={styles.plot} data-table={tableView ? 'true' : undefined}>
            <div className={styles.canvas} ref={chartRef} />
            {intradayLoading && (
              <div className={styles.intradayEmpty} role="status" aria-live="polite" data-testid="intraday-loading">
                <p className={styles.intradayEmptyText}>{intradayLoadingText}</p>
              </div>
            )}
            {intradayFailed && (
              <div className={styles.intradayEmpty} role="alert" data-testid="intraday-error">
                <p className={styles.intradayEmptyText}>{intradayErrorText}</p>
                <button type="button" className={styles.retryBtn} onClick={() => intradayQuery.refetch()}>
                  Try again
                </button>
              </div>
            )}
            {intradayEmpty && (
              <div className={styles.intradayEmpty} role="status" data-testid="intraday-empty">
                <p className={styles.intradayEmptyText}>{INTRADAY_NO_DATA_REASON}</p>
              </div>
            )}
            {toolsShown && selection && (
              <DrawingStyleBar
                selection={selection}
                palette={palette}
                onStyle={(patch) => engine?.styleSelectedDrawing(patch)}
                onDelete={() => engine?.removeSelectedDrawing()}
                portalContainer={root}
              />
            )}
            {noteEdit && <NoteEditor key={noteEdit.id} edit={noteEdit} onDone={finishNote} />}
            {renderTable && tableView && (
              <div className={styles.table}>
                {renderTable({
                  bars: intradayBlocked ? [] : tableBars,
                  interval,
                  intraday: isIntradayView,
                  columns: tableColumns,
                  cell: tableCell,
                })}
              </div>
            )}
            {!intradayBlocked && (
              <div className={styles.legends}>
              <PaneLegend
                indicators={previewConfig?.pane === 'price' ? [...pricePane, previewConfig] : pricePane}
                top={topOf('price')}
                readouts={readouts}
                bars={all.length}
                rebasedAt={rebasedAt}
                container={root}
                dispatch={dispatch}
              />
              {ownPanes.map((cfg) => (
                <PaneLegend
                  key={cfg.id}
                  indicators={[cfg]}
                  top={topOf(cfg.id)}
                  readouts={readouts}
                  bars={all.length}
                  rebasedAt={rebasedAt}
                  scores={scoresLegend}
                  container={root}
                  dispatch={dispatch}
                />
              ))}
              {previewConfig?.pane === 'own' && (
                <PaneLegend indicators={[previewConfig]} top={topOf(FORMULA_PREVIEW_ID)} readouts={readouts} bars={all.length} rebasedAt={rebasedAt} container={root} dispatch={dispatch} />
              )}
            </div>
            )}
          </div>
        </div>
        <VisuallyHidden>
          <span id={helpId}>
            Left and right arrows move along the bars. Plus and minus zoom. Home and End jump to the ends. Square brackets, or Page Up and Page Down, select a drawing. Delete removes it and Escape lets it go. A new drawing needs a pointer.
          </span>
        </VisuallyHidden>
        <VisuallyHidden>
          <span id={summaryId}>{summaryText}</span>
        </VisuallyHidden>
        <VisuallyHidden>
          <span role="status">{statusLine.text !== '' && <span key={statusLine.count}>{statusLine.text}</span>}</span>
        </VisuallyHidden>
      </div>
      {formulaOpen && (
        <FormulaPanel
          id={formulaId}
          onPreview={previewFormula}
          onPlot={(formula, saved) => {
            addFormula(formula, saved);
            closeFormula();
          }}
          onClose={closeFormula}
          defaultColor={nextSeriesColor([...indicators.flatMap((i) => (i.color === null ? [] : [i.color])), ...compareColors.values()], palette)}
          container={root}
        />
      )}
    </div>
  );
}
