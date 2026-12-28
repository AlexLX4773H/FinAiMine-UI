import { useMemo, useState, type CSSProperties, type PointerEvent } from 'react';
import { fullDate, inr, inrBig } from '../../lib/format';
import { niceTicks } from '../../lib/niceTicks';
import type { GrowthPoint } from './calculate';
import styles from './GrowthChart.module.css';

interface GrowthChartProps {
  primaryLabel: string;
  points: readonly GrowthPoint[];
  compareLabel?: string;
  comparePoints?: readonly GrowthPoint[];
  height?: number;
}

const BOX = 100;
const DEFAULT_HEIGHT = 240;
const MAX_DRAWN_POINTS = 260;
const TICK_TARGET = 5;
const READOUT_HALF_WIDTH = 78;

interface SampledRow {
  date: string;
  invested: number;
  value: number;
  compareValue: number | null;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function downsample(points: readonly GrowthPoint[], comparePoints?: readonly GrowthPoint[]): SampledRow[] {
  if (points.length === 0) return [];
  const compareByDate = new Map<string, number>();
  if (comparePoints) {
    for (const pt of comparePoints) compareByDate.set(pt.date, pt.value);
  }
  const merged: SampledRow[] = points.map((p) => ({
    date: p.date,
    invested: p.invested,
    value: p.value,
    compareValue: compareByDate.get(p.date) ?? null,
  }));
  if (merged.length <= MAX_DRAWN_POINTS) return merged;
  const step = (merged.length - 1) / (MAX_DRAWN_POINTS - 1);
  const sampled: SampledRow[] = [];
  for (let i = 0; i < MAX_DRAWN_POINTS; i += 1) {
    const idx = i === MAX_DRAWN_POINTS - 1 ? merged.length - 1 : Math.round(i * step);
    sampled.push(merged[idx]);
  }
  return sampled;
}

function buildLine(coords: ReadonlyArray<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) {
    return `M${round(coords[0].x)} ${round(coords[0].y)}L${round(coords[0].x)} ${round(coords[0].y)}`;
  }
  return coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${round(c.x)} ${round(c.y)}`).join('');
}

function buildArea(coords: ReadonlyArray<{ x: number; y: number }>, baseY: number): string {
  if (coords.length === 0) return '';
  const first = coords[0];
  const last = coords[coords.length - 1];
  return `M${round(first.x)} ${round(baseY)}${coords.map((c) => `L${round(c.x)} ${round(c.y)}`).join('')}L${round(last.x)} ${round(baseY)}Z`;
}

export function GrowthChart({
  primaryLabel,
  points,
  compareLabel,
  comparePoints,
  height = DEFAULT_HEIGHT,
}: GrowthChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const geometry = useMemo(() => {
    const rows = downsample(points, comparePoints);
    if (rows.length === 0) return null;
    const allValues: number[] = [];
    for (const r of rows) {
      allValues.push(r.invested, r.value);
      if (r.compareValue !== null) allValues.push(r.compareValue);
    }
    const lo = Math.min(0, ...allValues);
    const hi = Math.max(...allValues);
    const span = hi - lo;
    const max = span <= 0 ? Math.max(100, hi * 1.1) : hi + span * 0.08;
    const min = lo < 0 ? lo - span * 0.05 : 0;
    const xOf = (i: number) => (rows.length <= 1 ? BOX / 2 : (i / (rows.length - 1)) * BOX);
    const yOf = (v: number) => (1 - (v - min) / (max - min)) * BOX;

    const valueCoords = rows.map((r, i) => ({ x: xOf(i), y: yOf(r.value) }));
    const investedCoords = rows.map((r, i) => ({ x: xOf(i), y: yOf(r.invested) }));
    const compareCoords = rows.flatMap((r, i) => (r.compareValue !== null ? [{ x: xOf(i), y: yOf(r.compareValue) }] : []));

    return {
      rows,
      xOf,
      yOf,
      valueCoords,
      investedCoords,
      valuePath: buildLine(valueCoords),
      valueArea: buildArea(valueCoords, yOf(0)),
      investedPath: buildLine(investedCoords),
      comparePath: compareCoords.length > 0 ? buildLine(compareCoords) : '',
      ticks: niceTicks(min, max, TICK_TARGET).map((v) => ({ value: v, y: yOf(v) })),
    };
  }, [points, comparePoints]);

  if (!geometry) {
    return (
      <div className={styles.wrap}>
        <div className={styles.empty} role="img" aria-label="Growth chart: no data">
          No chart data for this period.
        </div>
      </div>
    );
  }

  const { rows, ticks, valueCoords, investedCoords } = geometry;
  const first = rows[0];
  const last = rows[rows.length - 1];
  const activeIdx = hoverIdx !== null && hoverIdx >= 0 && hoverIdx < rows.length ? hoverIdx : null;
  const hovered = activeIdx !== null ? rows[activeIdx] : null;
  const summary = `${primaryLabel} from ${fullDate(first.date)} to ${fullDate(last.date)}: invested ${inr(last.invested, 0)}, value ${inr(last.value, 0)}${
    compareLabel && last.compareValue !== null ? `, ${compareLabel} ${inr(last.compareValue, 0)}` : ''
  }`;

  const onPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    const frac = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
    setHoverIdx(Math.round(frac * (rows.length - 1)));
  };

  return (
    <div className={styles.wrap}>
      <div className={styles.chart} style={{ '--plot-h': `${height}px` } as CSSProperties}>
        <div className={styles.yAxis} aria-hidden="true">
          {ticks.map((t) => (
            <span key={t.value} className={styles.tick} style={{ top: `${t.y}%` }}>
              {inrBig(t.value)}
            </span>
          ))}
        </div>
        <div
          className={styles.plot}
          role="img"
          aria-label={summary}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={() => setHoverIdx(null)}
          onPointerCancel={() => setHoverIdx(null)}
        >
          <svg
            className={styles.svg}
            viewBox={`0 0 ${BOX} ${BOX}`}
            preserveAspectRatio="none"
            aria-hidden="true"
            focusable="false"
          >
            {ticks.map((t) => (
              <line key={t.value} className={styles.grid} x1={0} x2={BOX} y1={t.y} y2={t.y} vectorEffect="non-scaling-stroke" />
            ))}
            <path className={styles.area} d={geometry.valueArea} />
            <path className={styles.invested} d={geometry.investedPath} fill="none" vectorEffect="non-scaling-stroke" />
            {geometry.comparePath && (
              <path className={styles.compare} d={geometry.comparePath} fill="none" vectorEffect="non-scaling-stroke" />
            )}
            <path className={styles.value} d={geometry.valuePath} fill="none" vectorEffect="non-scaling-stroke" />
          </svg>
          {hovered && activeIdx !== null && (
            <>
              <span className={styles.crosshair} style={{ left: `${valueCoords[activeIdx].x}%` }} aria-hidden="true" />
              <span
                className={styles.dot}
                style={{ left: `${valueCoords[activeIdx].x}%`, top: `${valueCoords[activeIdx].y}%` }}
                aria-hidden="true"
              />
              <span
                className={styles.dotInvested}
                style={{ left: `${investedCoords[activeIdx].x}%`, top: `${investedCoords[activeIdx].y}%` }}
                aria-hidden="true"
              />
              <span
                className={styles.readout}
                style={{
                  left: `clamp(${READOUT_HALF_WIDTH}px, ${valueCoords[activeIdx].x}%, calc(100% - ${READOUT_HALF_WIDTH}px))`,
                }}
                aria-hidden="true"
              >
                <span className={styles.readoutDate}>{fullDate(hovered.date)}</span>
                <span className={styles.readoutValue}>
                  {primaryLabel}: {inr(hovered.value, 0)}
                </span>
                <span className={styles.readoutSub}>Invested: {inr(hovered.invested, 0)}</span>
                {compareLabel && hovered.compareValue !== null && (
                  <span className={styles.readoutCompare}>
                    {compareLabel}: {inr(hovered.compareValue, 0)}
                  </span>
                )}
              </span>
            </>
          )}
        </div>
        <div className={styles.xAxis} aria-hidden="true">
          <span>{fullDate(first.date)}</span>
          <span>{fullDate(last.date)}</span>
        </div>
      </div>
      <ul className={styles.legend} aria-hidden="true">
        <li data-line="value">{primaryLabel}</li>
        <li data-line="invested">Invested</li>
        {compareLabel && geometry.comparePath && <li data-line="compare">{compareLabel}</li>}
      </ul>
    </div>
  );
}
