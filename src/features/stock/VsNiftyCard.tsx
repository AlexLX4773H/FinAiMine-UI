import { useMemo, useState, type PointerEvent } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import { Change } from '../../components/Change';
import { Missing } from '../../components/Missing';
import { PanelError } from '../../components/PanelError';
import { Skeleton } from '../../components/Skeleton';
import type { IndexBar, StockBar } from '../../data/contract';
import { fullDate, weekdayDate } from '../../lib/format';
import { useMoney } from '../../lib/money';
import type { VisibleRange } from '../chart/engine';
import { Explain } from '../glossary/Explain';
import styles from './VsNiftyCard.module.css';

const WIDTH = 288;
const HEIGHT = 88;
/** Room above and below, so a stroke at the top or the bottom of the plot is not clipped. */
const PAD = 4;
const STOCK_STROKE = 2;
const NIFTY_STROKE = 1.5;
/** A dash, so the Nifty line is told from the stock's by its shape and not by silver against gold (ΔE 14.5, under the 15 floor). */
const NIFTY_DASH = '4 3';

export interface Point {
  date: string;
  /** Percent change from the first session, for the stock and the index. */
  stock: number;
  nifty: number;
}

export interface Measure {
  from: string;
  to: string;
  stockPct: number;
  niftyPct: number;
  /** The stock's return minus the index's, in percentage points. */
  excess: number;
  points: Point[];
}

/**
 * Both returns over the sessions inside `range` that have a close for the stock and for the index, each from the first
 * such session. `null` when fewer than two sessions have both: nothing to compare is nothing, never a zero.
 */
export function measure(bars: readonly StockBar[], nifty: readonly IndexBar[], range: VisibleRange): Measure | null {
  const closes = new Map<string, number>();
  for (const b of nifty) if (b.close !== null && b.close > 0) closes.set(b.date, b.close);
  const both: Array<{ date: string; s: number; n: number }> = [];
  for (const b of bars) {
    if (b.date < range.from || b.date > range.to || b.close === null || b.close <= 0) continue;
    const n = closes.get(b.date);
    if (n !== undefined) both.push({ date: b.date, s: b.close, n });
  }
  if (both.length < 2) return null;
  const first = both[0];
  const last = both[both.length - 1];
  const points = both.map((p) => ({ date: p.date, stock: (p.s / first.s - 1) * 100, nifty: (p.n / first.n - 1) * 100 }));
  const stockPct = points[points.length - 1].stock;
  const niftyPct = points[points.length - 1].nifty;
  return { from: first.date, to: last.date, stockPct, niftyPct, excess: stockPct - niftyPct, points };
}

function path(values: number[], y: (v: number) => number): string {
  const step = values.length > 1 ? WIDTH / (values.length - 1) : 0;
  return values.map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)} ${y(v).toFixed(1)}`).join('');
}

/** Where the Nifty 50's history is: what the card compares with must not be called missing while it is only on its way. */
export type NiftyHistory =
  | { status: 'pending' }
  | { status: 'error'; error: unknown; onRetry: () => void; dataUpdatedAt: number }
  | { status: 'success'; bars: readonly IndexBar[] };

interface CardProps {
  symbol: string;
  /** The stock's whole daily history. */
  bars: readonly StockBar[];
  nifty: NiftyHistory;
  /** What the chart shows right now; `null` until it has said. */
  range: VisibleRange | null;
}

/**
 * The stock against the Nifty 50 over what the chart is showing: the stock in gold, the market in silver and dashed, both
 * from 0% at the first session. It says which dates it covers, so zooming or panning the chart never leaves a figure
 * that claims another period.
 */
export function VsNiftyCard({ symbol, bars, nifty, range }: CardProps) {
  const country = useCountry();
  const money = useMoney();
  const indexName = country.indexName;
  const notEnough = `Needs at least two sessions that both the stock and the ${indexName} closed on, inside the range on screen`;
  const [hover, setHover] = useState<number | null>(null);
  const niftyBars = nifty.status === 'success' ? nifty.bars : null;
  // Measured again only when what it measures changes: the pointer moving over the plot only changes `hover`.
  const m = useMemo(() => (range && niftyBars ? measure(bars, niftyBars, range) : null), [bars, niftyBars, range]);
  switch (nifty.status) {
    case 'pending':
      return (
        <div role="status" aria-busy="true" aria-label={`Loading the ${indexName} history`}>
          <Skeleton height={168} />
        </div>
      );
    case 'error':
      return (
        <div className={styles.card}>
          <p className={styles.line}>{`The ${indexName} history did not load, so ${symbol} has nothing to be compared with.`}</p>
          <PanelError error={nifty.error} onRetry={nifty.onRetry} dataUpdatedAt={nifty.dataUpdatedAt} />
        </div>
      );
    case 'success':
      break;
    default: {
      const unreachable: never = nifty;
      return unreachable;
    }
  }
  if (range === null && bars.length > 0) return <Skeleton height={168} />;
  if (m === null) return <p className={styles.line}><Missing reason={notEnough} /></p>;

  const all = m.points.flatMap((p) => [p.stock, p.nifty, 0]);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = hi - lo || 1;
  const y = (v: number) => PAD + (1 - (v - lo) / span) * (HEIGHT - PAD * 2);
  const at = hover === null ? null : m.points[hover];

  const onMove = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    setHover(Math.round(share * (m.points.length - 1)));
  };

  const label = `${symbol} ${money.pct(m.stockPct)} and ${indexName} ${money.pct(m.niftyPct)} from ${fullDate(m.from)} to ${fullDate(m.to)}, both measured from the first session`;
  return (
    <div className={styles.card}>
      <p className={styles.span}>
        {at ? (
          <>
            {weekdayDate(at.date)}: {symbol} {money.pct(at.stock)}, {indexName} {money.pct(at.nifty)}
          </>
        ) : (
          <>
            {fullDate(m.from)} to {fullDate(m.to)}
          </>
        )}
      </p>
      <svg
        className={styles.plot}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={label}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <line className={styles.zero} x1={0} x2={WIDTH} y1={y(0)} y2={y(0)} vectorEffect="non-scaling-stroke" />
        <path
          className={styles.nifty}
          data-series="nifty"
          d={path(m.points.map((p) => p.nifty), y)}
          fill="none"
          strokeWidth={NIFTY_STROKE}
          strokeDasharray={NIFTY_DASH}
          vectorEffect="non-scaling-stroke"
        />
        <path
          className={styles.stock}
          data-series="stock"
          d={path(m.points.map((p) => p.stock), y)}
          fill="none"
          strokeWidth={STOCK_STROKE}
          vectorEffect="non-scaling-stroke"
        />
        {hover !== null && m.points.length > 1 && (
          <line
            className={styles.cursor}
            x1={(hover / (m.points.length - 1)) * WIDTH}
            x2={(hover / (m.points.length - 1)) * WIDTH}
            y1={0}
            y2={HEIGHT}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      <ul className={styles.key}>
        <li>
          <svg className={styles.swatch} width="24" height="8" aria-hidden="true">
            <line className={styles.stock} x1="0" x2="24" y1="4" y2="4" strokeWidth={STOCK_STROKE} />
          </svg>
          <span>{symbol}</span>
          <span className={styles.figure}>{money.pct(m.stockPct)}</span>
        </li>
        <li>
          <svg className={styles.swatch} width="24" height="8" aria-hidden="true">
            <line className={styles.nifty} x1="0" x2="24" y1="4" y2="4" strokeWidth={NIFTY_STROKE} strokeDasharray={NIFTY_DASH} />
          </svg>
          <span>{indexName}</span>
          <span className={styles.figure}>{money.pct(m.niftyPct)}</span>
        </li>
      </ul>
      <p className={styles.excess}>
        <span className={styles.big}>
          <Change value={m.excess} pts />
        </span>
        <Explain term="vs_nifty" value={m.excess}>
          {`vs ${indexName}`}
        </Explain>
        {/* The figure's own period, so it is never read as the one session of the header's. It is the dates measured, so it follows a zoom or a pan. */}
        <span className={styles.period}>
          over {fullDate(m.from)} to {fullDate(m.to)}
        </span>
      </p>
    </div>
  );
}
