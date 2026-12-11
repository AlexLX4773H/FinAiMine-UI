import { ArrowDown, ArrowUp } from 'lucide-react';
import { useMemo, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import styles from './DataTable.module.css';
import { Skeleton } from './Skeleton';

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
  /** Sizes the column and caps its cells: longer text is cut with an ellipsis, in full on hover. */
  width?: string;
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
  /** Names the table for assistive technology. */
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
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  // A column should not mix kinds; if it does, figures come before text.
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

function cx(...names: Array<string | false | undefined>): string {
  return names.filter(Boolean).join(' ');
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
    if (!onRowActivate || e.key !== 'Enter' || e.target !== e.currentTarget) return;
    e.preventDefault();
    onRowActivate(row);
  };

  const scrollable = onRowActivate === undefined;
  return (
    <div
      className={styles.scroll}
      // A region that scrolls sideways must be reachable from the keyboard; focusable rows already are.
      tabIndex={scrollable && label ? 0 : undefined}
      role={scrollable && label ? 'region' : undefined}
      aria-label={scrollable && label ? label : undefined}
    >
      <table className={styles.table} aria-label={label} aria-busy={loading || undefined}>
        <thead>
          <tr>
            {columns.map((column) => {
              const sortable = column.sortValue !== undefined && onSortChange !== undefined;
              const right = column.align === 'right';
              const active = sort?.id === column.id;
              return (
                <th
                  key={column.id}
                  scope="col"
                  className={cx(right && styles.right, active && styles.sorted)}
                  style={{ width: column.width }}
                  aria-sort={sortable ? ariaSort(sort, column.id) : undefined}
                >
                  {sortable ? (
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
                    return (
                      <td key={column.id} className={cx(right && styles.right)} style={{ maxWidth: column.width }}>
                        {typeof content === 'string' && !right ? (
                          <span className={styles.ellipsis} title={content}>
                            {content}
                          </span>
                        ) : (
                          content
                        )}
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
