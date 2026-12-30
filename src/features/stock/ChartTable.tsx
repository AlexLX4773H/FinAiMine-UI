import { memo, useEffect, useRef, useState } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import { Missing } from '../../components/Missing';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import { sessionDate, shortDate, fullDate } from '../../lib/format';
import { useMoney } from '../../lib/money';
import type { Interval } from '../../lib/prefs/schema';
import { barKey, type Bar } from '../chart/bars';
import { formatIstDateTimeFromMs } from '../chart/intraday';
import type { TableCells, TableColumn } from '../chart/indicators/readout';
import styles from './ChartTable.module.css';

const NOT_THERE = 'Not in the warehouse for this session';
const NO_INDICATOR = 'Not available for this session';
const INTERVAL_WORD: Record<Interval, string> = { D: 'daily', W: 'weekly', M: 'monthly' };
/** Rows drawn first, and added by each press of Show earlier: a long history is hundreds of rows, each with cells that explain themselves. */
const PAGE = 250;

function Cell({ value, text }: { value: number | null; text: (v: number) => string }) {
  return <td className={styles.num}>{value === null ? <Missing reason={NOT_THERE} focusable={false} /> : text(value)}</td>;
}

interface ChartTableProps {
  /** What the table is of: a stock's symbol, or a fund's name. */
  symbol: string;
  /** A fund's NAVs: a date and a NAV to 4 decimals, with no open, high, low, volume or delivery. */
  nav?: boolean;
  /** Intraday bars: shows timestamp in the active country's zone instead of session date, and omits Delivery %. */
  intraday?: boolean;
  interval: Interval;
  /** The bars on screen, oldest first, at the chart's bar size. */
  bars: readonly Bar[];
  /** A column for each figure of the indicators on the chart, in the legend's words. */
  columns?: readonly TableColumn[];
  /** The indicators' text at a date by column id; a column it does not hold has no value there. */
  cell?: (date: string) => TableCells;
}

const NO_COLUMNS: readonly TableColumn[] = [];

/**
 * The bars on the chart as a plain table, for anyone who reads figures better than candles. A session with no close
 * shows a dash in every cell it has no figure for, never a zero. It is read-only: opening it changes no layout and
 * makes no step in the undo history. It draws the latest rows and offers the earlier ones, so a long history opens at once;
 * it only draws again when what it is given changes.
 */
export const ChartTable = memo(function ChartTable({ symbol, nav = false, intraday = false, interval, bars, columns = NO_COLUMNS, cell }: ChartTableProps) {
  const country = useCountry();
  const money = useMoney();
  const showDelivery = country.hasDelivery && !intraday;
  const [count, setCount] = useState(PAGE);
  const [said, setSaid] = useState('');
  const region = useRef<HTMLDivElement | null>(null);
  const finished = useRef(false);
  const shown = Math.min(count, bars.length);

  // The button that was pressed is gone once nothing is left to show: focus goes to the table, not to the page's start.
  useEffect(() => {
    if (finished.current && shown >= bars.length) {
      finished.current = false;
      region.current?.focus();
    }
  }, [shown, bars.length]);

  if (bars.length === 0) {
    return <p className={styles.empty}>{nav ? `No NAVs in view for ${symbol}.` : `No bars in view for ${symbol}.`}</p>;
  }
  const rows = shown === bars.length ? bars : bars.slice(bars.length - shown);
  const first = rows[0].date;
  const last = rows[rows.length - 1].date;
  const noun = nav ? 'NAV' : 'bar';
  const among = rows.length === bars.length ? `${bars.length} ${bars.length === 1 ? noun : `${noun}s`}` : `latest ${rows.length} of ${bars.length} ${noun}s`;
  const caption = intraday
    ? `${symbol} intraday bars, ${among}`
    : `${symbol} ${nav ? 'daily NAVs' : `${INTERVAL_WORD[interval]} bars`}, ${first.slice(0, 4) === last.slice(0, 4) ? shortDate(first) : fullDate(first)} to ${fullDate(last)}, ${among}`;
  const left = bars.length - shown;
  const earlier = Math.min(PAGE, left);

  const showEarlier = () => {
    const next = Math.min(shown + PAGE, bars.length);
    finished.current = next >= bars.length;
    setCount(next);
    setSaid(next >= bars.length ? `Showing all ${bars.length} ${noun}s` : `Showing the latest ${next} of ${bars.length} ${noun}s`);
  };

  return (
    <>
      <div role="status">
        <VisuallyHidden>{said}</VisuallyHidden>
      </div>
      <div className={styles.scroll} tabIndex={0} role="region" aria-label={`${symbol} ${noun}s as a table`} ref={region}>
        {left > 0 && (
          <div className={styles.more}>
            <button type="button" className={styles.button} onClick={showEarlier}>
              Show {earlier} earlier {noun}s
            </button>
          </div>
        )}
        <table className={styles.table}>
          <caption className={styles.caption}>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{intraday ? `Time (${country.timeLabel})` : 'Date'}</th>
              {nav ? (
                <th scope="col">NAV</th>
              ) : (
                <>
                  <th scope="col">Open</th>
                  <th scope="col">High</th>
                  <th scope="col">Low</th>
                  <th scope="col">Close</th>
                  <th scope="col">Volume</th>
                  {showDelivery && <th scope="col">Delivery %</th>}
                </>
              )}
              {columns.map((c) => (
                <th key={c.id} scope="col">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => {
              const key = barKey(b);
              const extra = columns.length > 0 && cell ? cell(key) : null;
              return (
                <tr key={key}>
                  <th scope="row">{b.t !== undefined ? formatIstDateTimeFromMs(b.t * 1000, country.timeZone) : sessionDate(b.date)}</th>
                  {nav ? (
                    <Cell value={b.close} text={(v) => money.num(v, 4)} />
                  ) : (
                    <>
                      <Cell value={b.open} text={(v) => money.num(v, 2)} />
                      <Cell value={b.high} text={(v) => money.num(v, 2)} />
                      <Cell value={b.low} text={(v) => money.num(v, 2)} />
                      <Cell value={b.close} text={(v) => money.num(v, 2)} />
                      <Cell value={b.volume} text={money.shares} />
                      {showDelivery && <Cell value={b.delivery_pct} text={(v) => `${money.num(v, 1)}%`} />}
                    </>
                  )}
                  {columns.map((c) => {
                    const text = extra?.[c.id] ?? null;
                    return (
                      <td key={c.id} className={styles.num}>
                        {text === null ? <Missing reason={NO_INDICATOR} focusable={false} /> : text}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
});
