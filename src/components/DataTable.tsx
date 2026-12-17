import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { Explain } from '../features/glossary/Explain';
import type { TermId } from '../features/glossary/terms';
import styles from './DataTable.module.css';
import { Skeleton } from './Skeleton';
import { InTableCellProvider } from './TableCellContext';

export type SortDirection = 'asc' | 'desc';

export interface SortState {
  id: string;
  dir: SortDirection;
}

export interface Column<Row> {
  id: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  /** Makes the column sortable. A null sorts last in both directions. */
  sortValue?: (row: Row) => number | string | null;
  align?: 'left' | 'right';
  /** Sizes the column and caps its cells: longer content is cut with an ellipsis, not wrapped. */
  width?: string;
  /**
   * Cut this column's content with an ellipsis, whatever the cell renders (a link, a name with a badge).
   * Left unset, only plain-text cells in left-aligned columns are cut.
   */
  truncate?: boolean;
  /**
   * With `truncate`: let the text run to this many lines before the ellipsis, instead of one. For a name whose end tells it from
   * its neighbours (a fund's plan and option). The row grows to fit; the other cells stay in the middle of it.
   */
  lines?: number;
  /**
   * The glossary term this header explains. The header is wrapped in `<Explain>`. Explain is a button, so on a sortable
   * column the sort is a second, separate button (an arrow beside the label) and never wraps the label.
   */
  term?: TermId;
  /**
   * What the sort button sorts by, read as "Sort by {sortLabel}". On a column with a term it defaults to the header
   * when that is plain text. On a plain column the button is named by its header unless this is given.
   */
  sortLabel?: string;
  /** Keeps the column at the left edge while the table scrolls sideways, with a rule beside it once something is under it. */
  sticky?: boolean;
  /** The full text for a cut cell's tooltip. Defaults to the cell's text when the cell is a plain string. */
  title?: (row: Row) => string | undefined;
}

interface DataTableProps<Row> {
  columns: ReadonlyArray<Column<Row>>;
  rows: ReadonlyArray<Row>;
  getKey: (row: Row) => string;
  /** Rows can be opened by click or Enter, and become focusable. */
  onRowActivate?: (row: Row) => void;
  /** The current sort, held by the caller so it can be saved. Without `sort` the rows keep the order given. */
  sort?: SortState | null;
  /** Called with the sort a header click asks for. Without it headers are plain text. */
  onSortChange?: (sort: SortState) => void;
  /** Names the table for assistive technology. Required for the table to be reachable by keyboard when it scrolls. */
  label?: string;
  /** Shows skeleton rows in these columns, so nothing shifts when the data lands. */
  loading?: boolean;
  loadingRows?: number;
}

type SortValue = number | string | null;

const DEFAULT_LOADING_ROWS = 8;
const collator = new Intl.Collator('en-IN', { numeric: true, sensitivity: 'base' });

/** Clicks that start on one of these belong to it, not to the row. */
const INNER_CONTROL = 'button, a, input, select, textarea, [role="button"], [role="link"]';

function usable(v: SortValue | undefined): v is number | string {
  return v != null && !(typeof v === 'number' && Number.isNaN(v));
}

function compareValues(a: number | string, b: number | string): number {
  // Not `a - b`: Infinity - Infinity is NaN, which would make the order undefined.
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
  // A column should not mix kinds. If it does, figures sort before text ascending, and so after it descending.
  if (typeof a === 'number') return -1;
  if (typeof b === 'number') return 1;
  return collator.compare(a, b);
}

function sortRows<Row>(rows: ReadonlyArray<Row>, column: Column<Row> | undefined, dir: SortDirection): Row[] {
  if (!column?.sortValue) return [...rows];
  const read = column.sortValue;
  const factor = dir === 'asc' ? 1 : -1;
  const decorated = rows.map((row, index) => ({ row, index, value: read(row) }));
  decorated.sort((a, b) => {
    const aUsable = usable(a.value);
    const bUsable = usable(b.value);
    // Nulls go last whichever way the column runs; ties keep the order given.
    if (!aUsable || !bUsable) return aUsable === bUsable ? a.index - b.index : aUsable ? -1 : 1;
    return compareValues(a.value as number | string, b.value as number | string) * factor || a.index - b.index;
  });
  return decorated.map((d) => d.row);
}

/** Figures start with the largest, text starts at A. */
function firstDirection<Row>(column: Column<Row>, rows: ReadonlyArray<Row>): SortDirection {
  for (const row of rows) {
    const v = column.sortValue?.(row);
    if (usable(v)) return typeof v === 'number' ? 'desc' : 'asc';
  }
  return 'asc';
}

function ariaSort(sort: SortState | null | undefined, id: string): 'ascending' | 'descending' | 'none' {
  if (sort?.id !== id) return 'none';
  return sort.dir === 'asc' ? 'ascending' : 'descending';
}

interface ScrollState {
  /** It has more to scroll to than it shows, either way. */
  overflows: boolean;
  /** Scrolled away from its left edge. */
  atStart: boolean;
  /** More lies to the right. */
  more: boolean;
  /** What the scrollbars take: they sit inside the box, and an edge cue must stop short of them. */
  barWidth: number;
  barHeight: number;
}

const NOT_SCROLLED: ScrollState = { overflows: false, atStart: false, more: false, barWidth: 0, barHeight: 0 };

/** How the element is scrolled, kept current as it scrolls and as it or its content resizes. */
function useScrollState(ref: RefObject<HTMLElement | null>): ScrollState {
  const [state, setState] = useState(NOT_SCROLLED);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      const sidewaysOverflow = el.scrollWidth > el.clientWidth;
      const next: ScrollState = {
        overflows: sidewaysOverflow || el.scrollHeight > el.clientHeight,
        atStart: el.scrollLeft > 0,
        // A pixel of slack: fractional widths must not leave the cue on at the very end.
        more: sidewaysOverflow && Math.ceil(el.scrollLeft + el.clientWidth) < el.scrollWidth - 1,
        barWidth: Math.max(0, el.offsetWidth - el.clientWidth - el.clientLeft * 2),
        barHeight: Math.max(0, el.offsetHeight - el.clientHeight - el.clientTop * 2),
      };
      setState((prev) => (Object.keys(next).every((k) => prev[k as keyof ScrollState] === next[k as keyof ScrollState]) ? prev : next));
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    if (typeof ResizeObserver === 'undefined') return () => el.removeEventListener('scroll', measure);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // The table is what grows; the wrapper's own size may not change.
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [ref]);
  return state;
}

function cx(...names: Array<string | false | undefined>): string {
  return names.filter(Boolean).join(' ');
}

interface TermHeaderProps<Row> {
  column: Column<Row>;
  term: TermId;
  right: boolean;
  /** The column can be sorted and the caller handles it: draw the arrow button. */
  sortButton: boolean;
  direction: SortDirection | null;
  onSort: () => void;
}

/**
 * A header that explains itself. Both controls are buttons, so they sit side by side. A right-aligned column puts the
 * arrow first, which keeps the label's edge over its figures and the tab order the same as the reading order.
 */
function TermHeader<Row>({ column, term, right, sortButton, direction, onSort }: TermHeaderProps<Row>) {
  const name = column.sortLabel ?? (typeof column.header === 'string' ? column.header : column.id);
  const label = <Explain term={term}>{column.header}</Explain>;
  if (!sortButton) return label;
  const arrow = (
    <button type="button" className={cx(styles.sortArrow, direction !== null && styles.sortArrowOn)} aria-label={`Sort by ${name}`} onClick={onSort}>
      {direction === 'asc' ? (
        <ArrowUp size={12} aria-hidden="true" />
      ) : direction === 'desc' ? (
        <ArrowDown size={12} aria-hidden="true" />
      ) : (
        <ArrowUpDown size={12} aria-hidden="true" />
      )}
    </button>
  );
  return (
    <span className={styles.termHeader}>
      {right && arrow}
      {label}
      {!right && arrow}
    </span>
  );
}

/** A table that sorts, truncates and opens rows. The page decides what is sorted and keeps the choice. */
export function DataTable<Row>({
  columns,
  rows,
  getKey,
  onRowActivate,
  sort,
  onSortChange,
  label,
  loading = false,
  loadingRows = DEFAULT_LOADING_ROWS,
}: DataTableProps<Row>) {
  const sorted = useMemo(
    () => (sort ? sortRows(rows, columns.find((c) => c.id === sort.id), sort.dir) : rows),
    [rows, columns, sort],
  );

  const requestSort = (column: Column<Row>) => {
    if (!onSortChange) return;
    const dir = sort?.id === column.id ? (sort.dir === 'asc' ? 'desc' : 'asc') : firstDirection(column, rows);
    onSortChange({ id: column.id, dir });
  };

  const activate = (row: Row) => (e: MouseEvent<HTMLTableRowElement>) => {
    if (!onRowActivate) return;
    const inner = (e.target as Element).closest(INNER_CONTROL);
    if (inner && e.currentTarget.contains(inner)) return;
    onRowActivate(row);
  };

  const activateByKey = (row: Row) => (e: KeyboardEvent<HTMLTableRowElement>) => {
    // Only the row itself: Enter on a button inside it belongs to the button.
    // A held key would open the row over and over.
    if (!onRowActivate || e.key !== 'Enter' || e.repeat || e.target !== e.currentTarget) return;
    e.preventDefault();
    onRowActivate(row);
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const { overflows, atStart, more, barWidth, barHeight } = useScrollState(scrollRef);
  // A region that scrolls must be reachable from the keyboard. Focusable rows already are, and a region
  // with no name cannot be announced, so only a named, scrolling table of plain rows becomes a tab stop.
  const focusableRegion = overflows && !onRowActivate && label !== undefined;
  const hasSticky = columns.some((c) => c.sticky);
  return (
    <div
      className={styles.frame}
      data-scrolled={atStart || undefined}
      style={{ '--bar-w': `${barWidth}px`, '--bar-h': `${barHeight}px` } as CSSProperties}
    >
    <div
      ref={scrollRef}
      className={styles.scroll}
      tabIndex={focusableRegion ? 0 : undefined}
      role={focusableRegion ? 'region' : undefined}
      aria-label={focusableRegion ? label : undefined}
    >
      <table className={styles.table} aria-label={label} aria-busy={loading || undefined}>
        <thead>
          <tr>
            {columns.map((column) => {
              const sortable = column.sortValue !== undefined;
              // Say how it is sorted whenever a sort is held; only a column that can be changed is a button.
              const interactive = sortable && onSortChange !== undefined;
              const right = column.align === 'right';
              const active = sort?.id === column.id;
              return (
                <th
                  key={column.id}
                  scope="col"
                  data-col={column.id}
                  data-align={column.align}
                  className={cx(right && styles.right, active && styles.sorted, column.sticky && styles.sticky)}
                  style={{ width: column.width }}
                  aria-sort={sortable && (interactive || sort !== undefined) ? ariaSort(sort, column.id) : undefined}
                >
                  {column.term ? (
                    <TermHeader
                      column={column}
                      term={column.term}
                      right={right}
                      sortButton={interactive}
                      direction={active ? sort.dir : null}
                      onSort={() => requestSort(column)}
                    />
                  ) : interactive ? (
                    <button
                      type="button"
                      className={styles.sortButton}
                      aria-label={column.sortLabel ? `Sort by ${column.sortLabel}` : undefined}
                      onClick={() => requestSort(column)}
                    >
                      {column.header}
                      {/* The same arrows as a header with an explanation: unsorted shows both, so every sortable header says so. */}
                      <span className={styles.sortSlot} aria-hidden="true">
                        {active ? sort.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} /> : <ArrowUpDown size={12} />}
                      </span>
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: loadingRows }, (_, i) => (
                <tr key={i}>
                  {columns.map((column) => (
                    <td
                      key={column.id}
                      data-col={column.id}
                      data-align={column.align}
                      className={cx(column.align === 'right' && styles.right, column.sticky && styles.sticky)}
                    >
                      <span className={cx(column.align === 'right' && styles.skeletonRight)}>
                        <Skeleton width={column.align === 'right' ? 56 : '70%'} height={14} />
                      </span>
                    </td>
                  ))}
                </tr>
              ))
            : sorted.map((row) => (
                <tr
                  key={getKey(row)}
                  className={cx(onRowActivate && styles.activatable)}
                  tabIndex={onRowActivate ? 0 : undefined}
                  onClick={activate(row)}
                  onKeyDown={activateByKey(row)}
                >
                  {columns.map((column) => {
                    const right = column.align === 'right';
                    const content = column.cell(row);
                    const plain = typeof content === 'string';
                    const truncate = column.truncate ?? (plain && !right);
                    const title = column.title?.(row) ?? (plain ? content : undefined);
                    return (
                      <td
                        key={column.id}
                        data-col={column.id}
                        data-align={column.align}
                        className={cx(right && styles.right, column.width !== undefined && styles.capped, column.sticky && styles.sticky)}
                        style={{ maxWidth: column.width }}
                      >
                        <InTableCellProvider value>
                          {truncate ? (
                            <span
                              className={cx(styles.ellipsis, column.lines !== undefined && column.lines > 1 && styles.clamp)}
                              style={column.lines !== undefined && column.lines > 1 ? ({ '--lines': column.lines } as CSSProperties) : undefined}
                              title={title}
                            >
                              {content}
                            </span>
                          ) : (
                            content
                          )}
                        </InTableCellProvider>
                      </td>
                    );
                  })}
                </tr>
              ))}
        </tbody>
      </table>
    </div>
      {/* Cues that more of the table lies off an edge. With a sticky column its rule says the same on the left. */}
      <span className={cx(styles.fade, styles.fadeStart, atStart && !hasSticky && styles.fadeOn)} aria-hidden="true" />
      <span className={cx(styles.fade, styles.fadeEnd, more && styles.fadeOn)} aria-hidden="true" />
    </div>
  );
}
