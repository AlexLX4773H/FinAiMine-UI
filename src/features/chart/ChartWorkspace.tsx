import { useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { Missing } from '../../components/Missing';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import { inr, num, sessionDate, shares, shortDate, weekdayDate } from '../../lib/format';
import { DEFAULTS, type ChartLayout, type ChartType, type Interval, type RangeKey } from '../../lib/prefs/schema';
import { aggregate, rangeAvailable, sliceRange, type Bar } from './bars';
import styles from './ChartWorkspace.module.css';
import type { ChartEngine, CrosshairPoint, VisibleRange } from './engine';
import { createKlineEngine } from './kline';
import { Toolbar } from './Toolbar';

const START_STEP = -Number.MAX_SAFE_INTEGER;
const END_STEP = Number.MAX_SAFE_INTEGER;
const NOT_THERE = 'Not in the warehouse for this session';

type Initial = Partial<Pick<ChartLayout, 'type' | 'range' | 'interval' | 'indicators'>>;

interface ChartWorkspaceProps {
  symbol: string;
  /** The whole daily history, oldest first. */
  bars: Bar[];
  /** Where the chart starts: the saved layout. Changes after mount are the user's own. */
  initial?: Initial;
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

function announcement(point: CrosshairPoint): string {
  const close = point.values.close;
  return close == null ? `${sessionDate(point.date)}, no close` : `${sessionDate(point.date)}, close ${inr(close)}`;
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
  initial,
  onVisibleRange,
  createEngine = createKlineEngine,
}: ChartWorkspaceProps) {
  // Held in a ref: an inline function would otherwise be a new engine on every render.
  const createEngineRef = useRef(createEngine);
  createEngineRef.current = createEngine;
  const start = { ...DEFAULTS.layouts.default, ...initial };
  const [wantedRange, setRange] = useState<RangeKey>(start.range);
  const [interval, setInterval] = useState<Interval>(start.interval);
  const [type, setType] = useState<ChartType>(start.type);
  const [engine, setEngine] = useState<ChartEngine | null>(null);
  const [point, setPoint] = useState<CrosshairPoint | null>(null);
  const [announce, setAnnounce] = useState('');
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
  const visibleRangeRef = useRef(onVisibleRange);
  visibleRangeRef.current = onVisibleRange;
  const indicatorsRef = useRef(start.indicators);
  const helpId = useId();
  const summaryId = useId();

  // A range the history cannot cover shows the longest one it can.
  const range: RangeKey = rangeAvailable(bars, wantedRange) ? wantedRange : 'All';
  const shown = useMemo(() => sliceRange(aggregate(bars, interval), range), [bars, interval, range]);

  // One engine per mount: made here, destroyed in the cleanup. StrictMode runs this twice and the first is torn down.
  useEffect(() => {
    const element = chartRef.current;
    if (!element) return undefined;
    const made = createEngineRef.current(element);
    const watcher = new ResizeObserver(() => made.resize());
    watcher.observe(element);
    const stopCrosshair = made.onCrosshair((p) => {
      setPoint(p);
      if (keyboardMove.current && p) setAnnounce(announcement(p));
    });
    const stopRange = made.onVisibleRange((r) => visibleRangeRef.current?.(r));
    indicatorsRef.current.forEach((cfg) => made.addIndicator(cfg));
    setEngine(made);
    return () => {
      stopCrosshair();
      stopRange();
      watcher.disconnect();
      made.destroy();
      setEngine(null);
    };
  }, []);

  useEffect(() => engine?.setType(type), [engine, type]);
  useEffect(() => engine?.setBars(shown), [engine, shown]);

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

  return (
    <div className={styles.root} ref={setRootElement}>
      <Toolbar
        bars={bars}
        range={range}
        onRange={setRange}
        interval={interval}
        onInterval={setInterval}
        type={type}
        onType={setType}
        fullscreen={fullscreen}
        canFullscreen={Boolean(document.fullscreenEnabled)}
        onFullscreen={toggleFullscreen}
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
        <div className={styles.canvas} ref={chartRef} />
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
