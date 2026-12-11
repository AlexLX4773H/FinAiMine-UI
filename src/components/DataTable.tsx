import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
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
   * The glossary term this header explains. The header is wrapped in `<Explain>`. Explain is a button, so on a sortable
   * column the sort is a second, separate button (an arrow beside the label) and never wraps the label.
   */
  term?: TermId;
  /** What the arrow button sorts by, read as "Sort by {sortLabel}". Defaults to the header when that is plain text. */
  sortLabel?: string;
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

/** Whether the element has more to scroll to than it shows, either way. Kept current as it or its content resizes. */
function useOverflow(ref: RefObject<HTMLElement | null>): boolean {
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => setOverflows(el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // The table is what grows; the wrapper's own size may not change.
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [ref]);
  return overflows;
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
  const overflows = useOverflow(scrollRef);
  // A region that scrolls must be reachable from the keyboard. Focusable rows already are, and a region
  // with no name cannot be announced, so only a named, scrolling table of plain rows becomes a tab stop.
  const focusableRegion = overflows && !onRowActivate && label !== undefined;
  return (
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
                  className={cx(right && styles.right, active && styles.sorted)}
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
                    <button type="button" className={styles.sortButton} onClick={() => requestSort(column)}>
                      {column.header}
                      {/* The slot is always there, so choosing a sort does not shift the header. */}
                      <span className={styles.sortSlot} aria-hidden="true">
                        {active && (sort.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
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
                    <td key={column.id} className={cx(column.align === 'right' && styles.right)}>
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
                        className={cx(right && styles.right, column.width !== undefined && styles.capped)}
                        style={{ maxWidth: column.width }}
                      >
                        <InTableCellProvider value>
                          {truncate ? (
                            <span className={styles.ellipsis} title={title}>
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
  );
}
