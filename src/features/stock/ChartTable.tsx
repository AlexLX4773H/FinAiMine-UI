import { Missing } from '../../components/Missing';
import { num, sessionDate, shares, shortDate, fullDate } from '../../lib/format';
import type { Interval } from '../../lib/prefs/schema';
import type { Bar } from '../chart/bars';
import styles from './ChartTable.module.css';

const NOT_THERE = 'Not in the warehouse for this session';
const INTERVAL_WORD: Record<Interval, string> = { D: 'daily', W: 'weekly', M: 'monthly' };

function Cell({ value, text }: { value: number | null; text: (v: number) => string }) {
  return <td className={styles.num}>{value === null ? <Missing reason={NOT_THERE} focusable={false} /> : text(value)}</td>;
}

interface ChartTableProps {
  symbol: string;
  interval: Interval;
  /** The bars on screen, oldest first, at the chart's bar size. */
  bars: readonly Bar[];
}

/**
 * The bars on the chart as a plain table, for anyone who reads figures better than candles. A session with no close
 * shows a dash in every cell it has no figure for, never a zero. It is read-only: opening it changes no layout and
 * makes no step in the undo history.
 */
export function ChartTable({ symbol, interval, bars }: ChartTableProps) {
  if (bars.length === 0) {
    return <p className={styles.empty}>No bars in view for {symbol}.</p>;
  }
  const first = bars[0].date;
  const last = bars[bars.length - 1].date;
  const caption = `${symbol} ${INTERVAL_WORD[interval]} bars, ${first.slice(0, 4) === last.slice(0, 4) ? shortDate(first) : fullDate(first)} to ${fullDate(last)}, ${bars.length} ${bars.length === 1 ? 'bar' : 'bars'}`;
  return (
    <div className={styles.scroll} tabIndex={0} role="region" aria-label={`${symbol} bars as a table`}>
      <table className={styles.table}>
        <caption className={styles.caption}>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Open</th>
            <th scope="col">High</th>
            <th scope="col">Low</th>
            <th scope="col">Close</th>
            <th scope="col">Volume</th>
            <th scope="col">Delivery %</th>
          </tr>
        </thead>
        <tbody>
          {bars.map((b) => (
            <tr key={b.date}>
              <th scope="row">{sessionDate(b.date)}</th>
              <Cell value={b.open} text={(v) => num(v, 2)} />
              <Cell value={b.high} text={(v) => num(v, 2)} />
              <Cell value={b.low} text={(v) => num(v, 2)} />
              <Cell value={b.close} text={(v) => num(v, 2)} />
              <Cell value={b.volume} text={shares} />
              <Cell value={b.delivery_pct} text={(v) => `${num(v, 1)}%`} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
