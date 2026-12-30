import { useCountry } from '../../app/country/CountryContext';
import { Missing } from '../../components/Missing';
import { Skeleton } from '../../components/Skeleton';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { CompareReadout } from './engine';
import { fullDate, pct, shortDate } from '../../lib/format';
import styles from './CompareLegend.module.css';
import type { CompareLoad } from './useCompareData';

const NOT_THERE = 'Not in the warehouse for this session';
const NO_DATA = 'No data in this range';

/** One line of the legend: a series, and what to say about it at the bar under the crosshair. */
export interface CompareRowView {
  id: string;
  label: string;
  /** `null` for the stock itself, which is named in bold and has no line sample. */
  color: string | null;
  dashed: boolean;
  state:
    | { kind: 'pct'; value: number }
    /** The series has a close on screen, but not for this session. */
    | { kind: 'missing' }
    /** The series has no close at all among the bars on screen: it has no line. */
    | { kind: 'none' }
    | { kind: 'loading' }
    | { kind: 'failed' };
}

interface SeriesView {
  id: string;
  label: string;
  color: string;
  dashed: boolean;
}

/** The legend's rows, in order: the stock, then each series as it was added. */
export function compareRows(
  symbol: string,
  series: readonly SeriesView[],
  loads: Readonly<Record<string, CompareLoad | undefined>>,
  readout: CompareReadout | null,
  /**
   * Whether `readout` was read for these very series. A series' figures from before its closes arrived say it has no data,
   * so until the engine has read the series now on the chart they are shown as loading.
   */
  fresh = true,
): CompareRowView[] {
  const stock: CompareRowView = {
    id: '',
    label: symbol,
    color: null,
    dashed: false,
    state: readout?.main == null ? { kind: 'missing' } : { kind: 'pct', value: readout.main },
  };
  const others = series.map((s): CompareRowView => {
    const load = loads[s.id];
    const read = fresh ? readout?.series[s.id] : undefined;
    const state: CompareRowView['state'] =
      load?.status === 'error'
        ? { kind: 'failed' }
        : load === undefined || load.status === 'loading'
          ? { kind: 'loading' }
          : read === undefined
            ? { kind: 'loading' }
            : !read.inRange
              ? { kind: 'none' }
              : read.pct === null
                ? { kind: 'missing' }
                : { kind: 'pct', value: read.pct };
    return { id: s.id, label: s.label, color: s.color, dashed: s.dashed, state };
  });
  return [stock, ...others];
}

/** What a row says in words: `RELIANCE +3.20%`, never by colour alone. */
export function rowText(row: CompareRowView, locale?: string): string {
  switch (row.state.kind) {
    case 'pct':
      return `${row.label} ${pct(row.state.value, 2, locale)}`;
    case 'missing':
      return `${row.label}, no close for this session`;
    case 'none':
      return `${row.label}, ${NO_DATA.toLowerCase()}`;
    case 'loading':
      return `${row.label}, loading`;
    case 'failed':
      return `${row.label}, could not be loaded`;
    default: {
      const unreachable: never = row.state;
      throw new Error(`Unknown compare state: ${JSON.stringify(unreachable)}`);
    }
  }
}

function Swatch({ color, dashed }: { color: string; dashed: boolean }) {
  return (
    <svg className={styles.swatch} width="16" height="8" viewBox="0 0 16 8" aria-hidden="true">
      <line x1="0" y1="4" x2="16" y2="4" style={{ stroke: color }} strokeWidth="2" strokeDasharray={dashed ? '4 3' : undefined} />
    </svg>
  );
}

function Value({ row, container }: { row: CompareRowView; container: HTMLElement | null }) {
  const { locale } = useCountry();
  switch (row.state.kind) {
    case 'pct':
      return <span className={styles.value}>{pct(row.state.value, 2, locale)}</span>;
    case 'missing':
      return <Missing reason={NOT_THERE} focusable={false} container={container} />;
    case 'none':
      return <span className={styles.note}>{NO_DATA}</span>;
    case 'loading':
      // A block a little narrower than a figure, not words: "Loading…" is wider than "+11.25%", so the row would wrap and then unwrap as the figure lands. The row's own name says it is loading.
      return (
        <span className={styles.value}>
          <Skeleton width={40} height={12} />
          <VisuallyHidden>Loading…</VisuallyHidden>
        </span>
      );
    case 'failed':
      return <Missing reason={`${row.label} could not be loaded`} focusable={false} container={container} />;
    default: {
      const unreachable: never = row.state;
      throw new Error(`Unknown compare state: ${JSON.stringify(unreachable)}`);
    }
  }
}

interface CompareLegendProps {
  rows: CompareRowView[];
  /** The bar the % are measured from, or `null` before the chart has one. */
  base: string | null;
  /** The bar the figures are read at. */
  date: string | null;
  container: HTMLElement | null;
}

/** Each compared series' % change at the crosshair, from the one bar the axis starts at. Named, so no line is told apart by colour alone. */
export function CompareLegend({ rows, base, date, container }: CompareLegendProps) {
  const { locale } = useCountry();
  return (
    <div className={styles.legend} role="group" aria-label="Percent change of the compared series" data-testid="compare-legend">
      {base !== null && (
        <span className={styles.basis}>
          % change from {fullDate(base)}
          {date !== null && ` to ${shortDate(date)}`}
        </span>
      )}
      {rows.map((row) => (
        <span key={row.id} className={styles.item} role="group" aria-label={rowText(row, locale)}>
          {row.color !== null && <Swatch color={row.color} dashed={row.dashed} />}
          <span className={styles.name} title={row.label}>
            {row.label}
          </span>
          <Value row={row} container={container} />
        </span>
      ))}
    </div>
  );
}
