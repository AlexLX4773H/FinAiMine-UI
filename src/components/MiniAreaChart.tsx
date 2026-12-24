import { useMemo, useState, type CSSProperties, type PointerEvent } from 'react';
import { direction, num, shortDate } from '../lib/format';
import { niceTicks } from '../lib/niceTicks';
import styles from './MiniAreaChart.module.css';

export interface AreaPoint {
  date: string;
  value: number | null;
}

interface MiniAreaChartProps {
  /** Oldest first, one per session. A null value is a gap: the line breaks there. */
  points: ReadonlyArray<AreaPoint>;
  /** What is plotted, for the summary a screen reader gets: "Nifty 50 close". */
  label: string;
  formatValue: (value: number) => string;
  /** The full date, for the summary and the hover readout. */
  formatDate: (date: string) => string;
  /** The value labels on the left edge. Defaults to `formatValue`. */
  formatTick?: (value: number) => string;
  /** Height of the plot in px. */
  height?: number;
  /** A second line to read this one against, one value per point and in the same unit. Drawn in silver: it is the market. */
  reference?: { label: string; values: ReadonlyArray<number | null> };
}

const DEFAULT_HEIGHT = 168;
const TICK_TARGET = 5;
/** Room above and below the data so the line never touches the edge of the plot. */
const DOMAIN_PAD = 0.1;
/** The plot is drawn in a 100 x 100 box and stretched to fit; strokes stay the same width (`non-scaling-stroke`). */
const BOX = 100;
/** About half the readout's width, so it stays inside the plot at either end. */
const READOUT_HALF_WIDTH = 64;

interface Placed {
  index: number;
  date: string;
  value: number;
  /** Percent of the plot's width and height, from the top left. */
  x: number;
  y: number;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/** One `M x y L x y ...` run per stretch of values, so a gap starts a new run. A lone point is a zero-length run (a dot). */
function runs(placed: ReadonlyArray<Placed>): Placed[][] {
  const out: Placed[][] = [];
  let current: Placed[] = [];
  let expected = -1;
  for (const p of placed) {
    if (p.index !== expected && current.length > 0) {
      out.push(current);
      current = [];
    }
    current.push(p);
    expected = p.index + 1;
  }
  if (current.length > 0) out.push(current);
  return out;
}

function linePath(group: ReadonlyArray<Placed>): string {
  const pts = group.length === 1 ? [group[0], group[0]] : group;
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${round(p.x)} ${round(p.y)}`).join('');
}

function areaPath(group: ReadonlyArray<Placed>): string {
  const first = group[0];
  const last = group[group.length - 1];
  return `M${round(first.x)} ${BOX}${group.map((p) => `L${round(p.x)} ${round(p.y)}`).join('')}L${round(last.x)} ${BOX}Z`;
}

function summary(label: string, first: Placed, last: Placed, formatValue: (v: number) => string, formatDate: (d: string) => string) {
  const change = first.value === 0 ? null : (last.value / first.value - 1) * 100;
  let moved = '';
  if (change != null) {
    const way = direction(change, 2);
    const size = `${num(Math.abs(change), 2)}%`;
    moved = way === 'up' ? `, up ${size}` : way === 'down' ? `, down ${size}` : ', unchanged';
  }
  return `${label}, ${formatDate(first.date)} to ${formatDate(last.date)}: ${formatValue(first.value)} to ${formatValue(last.value)}${moved}`;
}

/**
 * One series as a line over a soft area, on a session axis. The index is the subject of its panel, so the line is gold.
 * Gaps break the line. Drawn as a stretched SVG with non-scaling strokes, so it needs no measuring. Pointer hover reads
 * out one session; the summary in the accessible name carries the meaning for everyone else.
 */
export function MiniAreaChart({ points, label, formatValue, formatDate, formatTick, height = DEFAULT_HEIGHT, reference }: MiniAreaChartProps) {
  const [hover, setHover] = useState<number | null>(null);

  const geometry = useMemo(() => {
    const usable = points.flatMap((p, index) => (p.value != null && Number.isFinite(p.value) ? [{ index, p, value: p.value }] : []));
    if (usable.length === 0) return null;
    const against = (reference?.values ?? []).flatMap((value, index) => (value != null && Number.isFinite(value) ? [{ index, value }] : []));
    const values = [...usable, ...against].map((u) => u.value);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const pad = hi === lo ? Math.max(Math.abs(hi) * 0.01, 1) : (hi - lo) * DOMAIN_PAD;
    const min = lo - pad;
    const max = hi + pad;
    const xOf = (index: number) => (points.length <= 1 ? BOX / 2 : (index / (points.length - 1)) * BOX);
    const yOf = (value: number) => (1 - (value - min) / (max - min)) * BOX;
    const placed: Placed[] = usable.map((u) => ({ index: u.index, date: u.p.date, value: u.value, x: xOf(u.index), y: yOf(u.value) }));
    const groups = runs(placed);
    return {
      placed,
      byIndex: new Map(placed.map((p) => [p.index, p])),
      line: groups.map(linePath).join(''),
      reference: runs(against.map((u) => ({ ...u, date: points[u.index]?.date ?? '', x: xOf(u.index), y: yOf(u.value) }))).map(linePath).join(''),
      area: groups.map(areaPath).join(''),
      ticks: niceTicks(min, max, TICK_TARGET).map((value) => ({ value, y: yOf(value) })),
    };
  }, [points, reference]);

  if (!geometry) {
    return (
      <div className={styles.chart} style={{ '--plot-h': `${height}px` } as CSSProperties}>
        <div className={styles.plot} role="img" aria-label={`${label}: no data`} />
      </div>
    );
  }

  const { placed, byIndex, ticks } = geometry;
  const first = placed[0];
  const last = placed[placed.length - 1];
  const hovered = hover == null ? null : byIndex.get(hover) ?? null;
  const tickText = formatTick ?? formatValue;
  const known = (reference?.values ?? []).filter((v): v is number => v != null);
  const referenceText = reference && known.length > 1 ? `. ${reference.label}: ${formatValue(known[0])} to ${formatValue(known[known.length - 1])}` : '';
  const spoken = summary(label, first, last, formatValue, formatDate) + referenceText;
  const hoveredReference = hovered && reference ? reference.values[hovered.index] ?? null : null;

  const readSession = (event: PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    const fraction = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
    const target = Math.round(fraction * (points.length - 1));
    // The nearest session that has a value.
    let best = placed[0];
    for (const p of placed) if (Math.abs(p.index - target) < Math.abs(best.index - target)) best = p;
    setHover(best.index);
  };

  return (
    <div className={styles.chart} style={{ '--plot-h': `${height}px` } as CSSProperties}>
      <div className={styles.yAxis} aria-hidden="true">
        {ticks.map((t) => (
          <span key={t.value} className={styles.tick} style={{ top: `${t.y}%` }}>
            {tickText(t.value)}
          </span>
        ))}
      </div>
      <div
        className={styles.plot}
        data-part="plot"
        role="img"
        aria-label={spoken}
        onPointerMove={readSession}
        onPointerDown={readSession}
        onPointerLeave={() => setHover(null)}
        onPointerCancel={() => setHover(null)}
      >
        <svg className={styles.svg} viewBox={`0 0 ${BOX} ${BOX}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
          {ticks.map((t) => (
            <line key={t.value} className={styles.grid} x1={0} x2={BOX} y1={t.y} y2={t.y} vectorEffect="non-scaling-stroke" />
          ))}
          <path className={styles.area} data-part="area" d={geometry.area} />
          {geometry.reference && (
            <path className={styles.reference} data-part="reference" d={geometry.reference} fill="none" vectorEffect="non-scaling-stroke" />
          )}
          <path className={styles.line} data-part="line" d={geometry.line} fill="none" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className={styles.dot} style={{ left: `${last.x}%`, top: `${last.y}%` }} aria-hidden="true" />
        {hovered && (
          <>
            <span className={styles.crosshair} style={{ left: `${hovered.x}%` }} aria-hidden="true" />
            <span className={styles.dot} data-hover="true" style={{ left: `${hovered.x}%`, top: `${hovered.y}%` }} aria-hidden="true" />
            <span className={styles.readout} style={{ left: `clamp(${READOUT_HALF_WIDTH}px, ${hovered.x}%, calc(100% - ${READOUT_HALF_WIDTH}px))` }} aria-hidden="true">
              <span className={styles.readoutDate}>{formatDate(hovered.date)}</span>
              <span className={styles.readoutValue}>{formatValue(hovered.value)}</span>
              {hoveredReference !== null && (
                <span className={styles.readoutReference}>{`${reference?.label} ${formatValue(hoveredReference)}`}</span>
              )}
            </span>
          </>
        )}
      </div>
      <div className={styles.xAxis} aria-hidden="true">
        <span>{shortDate(first.date)}</span>
        <span>{shortDate(last.date)}</span>
      </div>
    </div>
  );
}
