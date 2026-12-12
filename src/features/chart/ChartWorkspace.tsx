import { useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { Missing } from '../../components/Missing';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { IndexBar } from '../../data/contract';
import { inr, num, sessionDate, shares, shortDate, weekdayDate } from '../../lib/format';
import { isTypingTarget } from '../../lib/keys';
import { DEFAULTS, type ChartLayout, type IndicatorConfig, type Interval, type RangeKey } from '../../lib/prefs/schema';
import { aggregate, niftyAnchorDate, rangeAvailable, sameBars, sliceRange, type Bar } from './bars';
import styles from './ChartWorkspace.module.css';
import type { ChartEngine, CrosshairPoint, IndicatorReadouts, PaneBox, VisibleRange } from './engine';
import { IndicatorMenu } from './IndicatorMenu';
import { catalogEntry, colorForNew } from './indicators/catalog';
import { announceIndicators } from './indicators/readout';
import { createKlineEngine } from './kline';
import { useUndoableLayout } from './layoutReducer';
import { PaneLegend } from './Legend';
import { seriesPalette } from './theme';
import { Toolbar } from './Toolbar';

const START_STEP = -Number.MAX_SAFE_INTEGER;
const END_STEP = Number.MAX_SAFE_INTEGER;
const NOT_THERE = 'Not in the warehouse for this session';

interface ChartWorkspaceProps {
  symbol: string;
  /** The whole daily history, oldest first. */
  bars: Bar[];
  /** The Nifty 50's closes, for the indicators that compare with it. Without them those show no values. */
  nifty?: readonly IndexBar[];
  /** Where the chart starts: the saved layout. Changes after mount are the user's own. */
  initial?: Partial<ChartLayout>;
  /** The layout after each change the user makes (never the layout it started from), for saving. */
  onLayoutChange?: (layout: ChartLayout) => void;
  /** The first and last visible bar, once a zoom or pan has settled. */
  onVisibleRange?: (range: VisibleRange) => void;
  /** Builds the chart in an element. Replaced by a fake in tests. */
  createEngine?: (container: HTMLElement) => ChartEngine;
}

function Figure({ label, value }: { label: string; value: string | null }) {
  return (
    <span className={styles.figure}>
      {label}{' '}
      {value === null ? <Missing reason={NOT_THERE} focusable={false} /> : value}
    </span>
  );
}

function Legend({ symbol, interval, point }: { symbol: string; interval: Interval; point: CrosshairPoint | null }) {
  const v = point?.values;
  const price = (key: string) => (v?.[key] == null ? null : num(v[key], 2));
  return (
    <div className={styles.legend} data-testid="chart-legend" aria-hidden="true">
      <span className={styles.name}>
        {symbol} {'\u00B7'} {interval}
      </span>
      {point && <span className={styles.date}>{shortDate(point.date)}</span>}
      <Figure label="O" value={price('open')} />
      <Figure label="H" value={price('high')} />
      <Figure label="L" value={price('low')} />
      <Figure label="C" value={price('close')} />
      <Figure label="V" value={v?.volume == null ? null : shares(v.volume)} />
    </div>
  );
}

function lastPoint(bars: Bar[]): CrosshairPoint | null {
  const b = bars[bars.length - 1];
  if (!b) return null;
  return {
    date: b.date,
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

/** What the keyboard's move says: the session and its close, then the indicators on view at that bar. */
function announcement(point: CrosshairPoint, indicators: string): string {
  const close = point.values.close;
  const session = close == null ? `${sessionDate(point.date)}, no close` : `${sessionDate(point.date)}, close ${inr(close)}`;
  return indicators === '' ? session : `${session}. ${indicators}`;
}

const INTERVAL_WORD: Record<Interval, string> = { D: 'daily', W: 'weekly', M: 'monthly' };

/** What the canvas shows, in words: the range, the bar size, how many bars, and the last close with its session. */
function summary(range: RangeKey, interval: Interval, shown: Bar[]): string {
  const withClose = [...shown].reverse().find((b) => b.close !== null);
  const last =
    withClose === undefined ? 'no closes in view' : `last close ${inr(withClose.close)} on ${weekdayDate(withClose.date)}`;
  return `${range} ${INTERVAL_WORD[interval]}, ${shown.length} ${shown.length === 1 ? 'bar' : 'bars'}, ${last}`;
}

/** The price chart and its toolbar. It owns one engine for as long as it is on screen. */
export function ChartWorkspace({
  symbol,
  bars,
  nifty,
  initial,
  onLayoutChange,
  onVisibleRange,
  createEngine = createKlineEngine,
}: ChartWorkspaceProps) {
  // Held in a ref: an inline function would otherwise be a new engine on every render.
  const createEngineRef = useRef(createEngine);
  createEngineRef.current = createEngine;
  // The layout is the one thing the user changes, and every change to it can be undone.
  const { layout, dispatch, undo, redo, canUndo, canRedo } = useUndoableLayout({ ...DEFAULTS.layouts.default, ...initial });
  const { type, interval, indicators, range: wantedRange } = layout;
  const [engine, setEngine] = useState<ChartEngine | null>(null);
  const [point, setPoint] = useState<CrosshairPoint | null>(null);
  const [readouts, setReadouts] = useState<IndicatorReadouts>({});
  const [panes, setPanes] = useState<PaneBox[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchFocus, setSearchFocus] = useState(0);
  const [announce, setAnnounce] = useState('');
  // The bar the keyboard last moved to. What is said about it is made once its indicators' values have arrived too.
  const [moved, setMoved] = useState<CrosshairPoint | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  // The root is state as well as a ref: menus and tooltips are drawn inside it, which a fullscreen root needs.
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const setRootElement = useCallback((el: HTMLDivElement | null) => {
    rootRef.current = el;
    setRoot(el);
  }, []);
  const chartRef = useRef<HTMLDivElement>(null);
  const keyboardMove = useRef(false);
  // Where focus was when `/` opened the indicator menu, so closing it puts focus back there and not on the button.
  const menuReturnFocus = useRef<HTMLElement | null>(null);
  const visibleRangeRef = useRef(onVisibleRange);
  visibleRangeRef.current = onVisibleRange;
  // The pane heights the chart has been given or has reported, so none is sent back to where it came from.
  const appliedHeights = useRef(new Map<string, number>());
  const onLayoutChangeRef = useRef(onLayoutChange);
  onLayoutChangeRef.current = onLayoutChange;
  const helpId = useId();
  const summaryId = useId();

  // A range the history cannot cover shows the longest one it can.
  const range: RangeKey = rangeAvailable(bars, wantedRange) ? wantedRange : 'All';
  // The chart is given all of the history, so every indicator has its warm-up; the range only sets which part is in view.
  const all = useMemo(() => aggregate(bars, interval), [bars, interval]);
  const shown = useMemo(() => sliceRange(all, range), [all, range]);
  const windowFrom = shown[0]?.date ?? null;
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
    const made = createEngineRef.current(element);
    const watcher = new ResizeObserver(() => made.resize());
    watcher.observe(element);
    const stopCrosshair = made.onCrosshair((p) => {
      setPoint(p);
      if (keyboardMove.current && p) setMoved(p);
    });
    const stopRange = made.onVisibleRange((r) => visibleRangeRef.current?.(r));
    const stopReadouts = made.onIndicators(setReadouts);
    const stopPanes = made.onPanes(setPanes);
    // A pane the user dragged is the height to keep, once they let go: one drag is one step. It is noted as applied, so
    // it is not sent back to the chart.
    const stopResize = made.onPaneResize((heights) => {
      Object.entries(heights).forEach(([id, height]) => appliedHeights.current.set(id, height));
      dispatch({ type: 'setPaneHeights', heights });
    });
    setEngine(made);
    return () => {
      stopCrosshair();
      stopRange();
      stopReadouts();
      stopPanes();
      stopResize();
      watcher.disconnect();
      made.destroy();
      setEngine(null);
    };
  }, [dispatch]);

  useEffect(() => engine?.setType(type), [engine, type]);

  // The range is a window onto the bars, so choosing one moves the view and never sends bars. It comes before the bars:
  // new ones fit the view to the window that is set.
  useEffect(() => engine?.setRange(windowFrom), [engine, windowFrom]);
  useEffect(() => engine?.setNifty(niftyCloses), [engine, niftyCloses]);

  // New bars re-fit the view, which would throw away the user's zoom, so only bars that really changed are sent: a
  // refetch with the same figures, a range, or an indicator change leaves the chart as it is.
  const sentBars = useRef<{ engine: ChartEngine; bars: Bar[] } | null>(null);
  useEffect(() => {
    if (!engine) return;
    const sent = sentBars.current;
    if (sent && sent.engine === engine && sameBars(sent.bars, all)) return;
    sentBars.current = { engine, bars: all };
    engine.setBars(all);
  }, [engine, all]);

  // The chart follows the layout: what was added is created, what changed is updated, what is gone is removed.
  const syncedIndicators = useRef<{ engine: ChartEngine; byId: Map<string, IndicatorConfig> } | null>(null);
  useEffect(() => {
    if (!engine) return;
    if (syncedIndicators.current?.engine !== engine) syncedIndicators.current = { engine, byId: new Map() };
    const { byId } = syncedIndicators.current;
    const wanted = new Set(indicators.map((i) => i.id));
    byId.forEach((_, id) => {
      if (wanted.has(id)) return;
      engine.removeIndicator(id);
      byId.delete(id);
      appliedHeights.current.delete(id);
    });
    indicators.forEach((cfg) => {
      const before = byId.get(cfg.id);
      if (!before) engine.addIndicator(cfg);
      else if (before !== cfg) engine.updateIndicator(cfg);
      byId.set(cfg.id, cfg);
    });
  }, [engine, indicators]);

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

  // What the keyboard's move says is made when its bar's indicator values are in: the same render has both.
  const spoken = useRef({ indicators, readouts, bars: all.length });
  spoken.current = { indicators, readouts, bars: all.length };
  useEffect(() => {
    if (moved) setAnnounce(announcement(moved, announceIndicators(spoken.current.indicators, spoken.current.readouts, spoken.current.bars)));
  }, [moved]);

  // Each change the user makes goes on to be saved. The layout it started from is not a change.
  const savedLayout = useRef(layout);
  useEffect(() => {
    if (layout === savedLayout.current) return;
    savedLayout.current = layout;
    onLayoutChangeRef.current?.(layout);
  }, [layout]);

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

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!engine || event.ctrlKey || event.metaKey || event.altKey) return;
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

  // Undo, redo and the indicator search belong to the workspace: they act only while focus is inside it, and never
  // while someone is typing (a text field keeps its own undo).
  const onRootKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.altKey || isTypingTarget(event.target instanceof Element ? event.target : null)) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && key === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    } else if (mod && !event.shiftKey && key === 'y') {
      event.preventDefault();
      redo();
    } else if (!mod && event.key === '/') {
      event.preventDefault();
      menuReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setMenuOpen(true);
      setSearchFocus((n) => n + 1);
    }
  };

  const pricePane = indicators.filter((i) => i.pane === 'price');
  const ownPanes = indicators.filter((i) => i.pane === 'own');
  const topOf = (id: string) => panes.find((p) => p.id === id)?.top ?? 0;
  const addIndicator = (kind: string) => {
    const spec = catalogEntry(kind);
    if (!spec) return;
    const used = indicators.flatMap((i) => (i.color === null ? [] : [i.color]));
    dispatch({ type: 'addIndicator', kind, color: colorForNew(spec, used, seriesPalette()) });
  };

  return (
    <div className={styles.root} ref={setRootElement} onKeyDown={onRootKeyDown}>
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
        indicators={
          <IndicatorMenu
            indicators={indicators}
            onAdd={addIndicator}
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
        }
        portalContainer={root}
      />
      <div
        className={styles.stage}
        role="group"
        aria-label={`${symbol} price chart`}
        aria-describedby={`${helpId} ${summaryId}`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      >
        <Legend symbol={symbol} interval={interval} point={point ?? lastPoint(shown)} />
        <div className={styles.plot}>
          <div className={styles.canvas} ref={chartRef} />
          <div className={styles.legends}>
            <PaneLegend indicators={pricePane} top={topOf('price')} readouts={readouts} bars={all.length} rebasedAt={rebasedAt} container={root} dispatch={dispatch} />
            {ownPanes.map((cfg) => (
              <PaneLegend key={cfg.id} indicators={[cfg]} top={topOf(cfg.id)} readouts={readouts} bars={all.length} rebasedAt={rebasedAt} container={root} dispatch={dispatch} />
            ))}
          </div>
        </div>
        <VisuallyHidden>
          <span id={helpId}>Left and right arrows move along the bars. Plus and minus zoom. Home and End jump to the ends.</span>
        </VisuallyHidden>
        <VisuallyHidden>
          <span id={summaryId}>{summary(range, interval, shown)}</span>
        </VisuallyHidden>
        <VisuallyHidden>
          <span role="status">{announce}</span>
        </VisuallyHidden>
      </div>
    </div>
  );
}
