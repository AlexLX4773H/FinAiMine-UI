import styles from './Sparkline.module.css';

interface SparklineProps {
  values: ReadonlyArray<number | null>;
  /** The Nifty 50 over the same sessions. Drawn only when there is room for it. */
  niftyValues?: ReadonlyArray<number | null>;
  /** `values` is the market itself (the Nifty 50): drawn in silver, as a reference, not gold. */
  market?: boolean;
  width: number;
  height: number;
  /** Narrowest width that still draws the Nifty line. Defaults to `NIFTY_MIN_WIDTH`; a table with little room may take less. */
  niftyMinWidth?: number;
}

/** Below this width the Nifty line is left out: two lines in a small box read as one smudge. */
export const NIFTY_MIN_WIDTH = 96;

const STOCK_STROKE = 1.5;
const NIFTY_STROKE = 1;
/** Room above and below so a stroke at the top or bottom edge is not clipped. */
const PAD = 2;

/**
 * Each value over the first usable one, or null where there is nothing to plot.
 * The inputs are prices and index levels, which are positive: a first value of zero or below
 * cannot be a base (the ratios would blow up or invert), so that series draws nothing.
 */
function rebase(values: ReadonlyArray<number | null>): Array<number | null> {
  const usable = (v: number | null): v is number => v != null && Number.isFinite(v);
  const first = values.find(usable);
  if (first === undefined || first <= 0) return values.map(() => null);
  return values.map((v) => (usable(v) ? v / first : null));
}

function range(series: ReadonlyArray<number | null>[]): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const s of series) {
    for (const v of s) {
      if (v == null) continue;
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
  }
  return min === Infinity ? null : { min, max };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/** A path with a new segment after every gap. A lone point becomes a zero-length segment, drawn as a dot. */
function toPath(
  series: ReadonlyArray<number | null>,
  columns: number,
  width: number,
  height: number,
  bounds: { min: number; max: number },
): string {
  const plotHeight = height - PAD * 2;
  const span = bounds.max - bounds.min;
  const x = (i: number) => (columns <= 1 ? width / 2 : (i / (columns - 1)) * width);
  const y = (v: number) => (span === 0 ? height / 2 : PAD + (1 - (v - bounds.min) / span) * plotHeight);
  let d = '';
  let inSegment = false;
  let lone: string | null = null;
  for (let i = 0; i < series.length; i += 1) {
    const v = series[i];
    if (v == null) {
      inSegment = false;
      continue;
    }
    const point = `${round(x(i))} ${round(y(v))}`;
    if (inSegment) {
      d += `L${point}`;
      lone = null;
    } else {
      // Close a one-point segment before starting the next, so it is drawn.
      if (lone) d += `L${lone}`;
      d += `M${point}`;
      lone = point;
      inSegment = true;
    }
  }
  if (lone) d += `L${lone}`;
  return d;
}

/**
 * A 30-session line: the stock in gold, the Nifty 50 in silver, both rebased to their first value so they start together.
 * Decorative: the figure beside it carries the meaning.
 */
export function Sparkline({ values, niftyValues, market = false, width, height, niftyMinWidth = NIFTY_MIN_WIDTH }: SparklineProps) {
  const stock = rebase(values);
  const showNifty = niftyValues !== undefined && width >= niftyMinWidth;
  const nifty = showNifty ? rebase(niftyValues) : null;
  const drawn = nifty ? [stock, nifty] : [stock];
  // With nothing to plot for the security there is nothing to compare either.
  const bounds = stock.some((v) => v != null) ? range(drawn) : null;
  const columns = Math.max(...drawn.map((s) => s.length));
  const stockPath = bounds ? toPath(stock, columns, width, height, bounds) : '';
  const niftyPath = bounds && nifty ? toPath(nifty, columns, width, height, bounds) : '';
  return (
    <svg
      className={styles.sparkline}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      focusable="false"
    >
      {niftyPath && (
        <path
          className={styles.nifty}
          data-series="nifty"
          d={niftyPath}
          fill="none"
          strokeWidth={NIFTY_STROKE}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {stockPath && (
        <path
          className={market ? styles.nifty : styles.stock}
          data-series={market ? 'nifty' : 'stock'}
          d={stockPath}
          fill="none"
          strokeWidth={market ? NIFTY_STROKE : STOCK_STROKE}
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}
