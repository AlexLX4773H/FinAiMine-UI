import { observeElementRect, useVirtualizer, type VirtualItem } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Explain } from '../features/glossary/Explain';
import type { TermId } from '../features/glossary/terms';
import styles from './DataTable.module.css';
import { Skeleton } from './Skeleton';
import { InTableCellProvider } from './TableCellContext';
import { VisuallyHidden } from './VisuallyHidden';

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
  /** The way its first click sorts, where that isn't the usual one: a rank's best is its lowest. */
  firstSort?: SortDirection;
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
  /**
   * Optional text sample used to pick the widest row for the hidden sizing row when the table is windowed (`windowFrom`).
   * Keeps column widths fixed while scrolling without rendering every row.
   */
  sizingValue?: (row: Row) => number | string | null;
  /** Optional non-interactive cell content for the hidden sizing row when the table is windowed (`windowFrom`). */
  sizingCell?: (row: Row) => ReactNode;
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
  /**
   * When set and the row count reaches this threshold, draws only the visible rows using `@tanstack/react-virtual`.
   * Below this count the table renders identically to an unwindowed table.
   */
  windowFrom?: number;
  /**
   * Changing this key resets the scroll position to the top when focus is not inside the table body
   * (for example, when the user changes a filter, search, or sort header).
   */
  resetScrollKey?: string;
}

type SortValue = number | string | null;

const DEFAULT_LOADING_ROWS = 8;
const WINDOW_INITIAL_RECT = { width: 1200, height: 720 };
const WINDOW_ROW_ESTIMATE = 41;
const WINDOW_OVERSCAN = 4;
const WINDOW_SIZING_ROWS = 3;
const WINDOW_KEY_HELP =
  'Use Up and Down arrow keys to move between rows, Page Up and Page Down to move by a screen, Home and End to jump to the first and last row, and Enter to open a row.';
const collator = new Intl.Collator('en-IN', { numeric: true, sensitivity: 'base' });

/** Visual width estimate so the hidden sizing row chooses the genuinely widest formatted text. */
function approxTextWidth(value: SortValue | undefined): number {
  if (!usable(value)) return -1;
  const text = String(value);
  let width = 0;
  for (const ch of text) {
    if (ch === 'i' || ch === 'l' || ch === 'I' || ch === '.' || ch === ',' || ch === ':' || ch === ' ') width += 0.45;
    else if (ch === 'W' || ch === 'M' || ch === 'm' || ch === 'w' || ch === '%' || ch === '\u25B2' || ch === '\u25BC') width += 1.25;
    else if (ch >= 'A' && ch <= 'Z') width += 1.08;
    else width += 1;
  }
  return width;
}

/** The rows with (about) the widest text in a column. Several, because the width is an estimate and the browser decides. */
function pickWidestRows<Row>(rows: ReadonlyArray<Row>, column: Column<Row>): ReadonlyArray<Row> {
  const read = column.sizingValue ?? column.sortValue;
  if (!read) return rows.slice(0, 1);
  return rows
    .map((row) => ({ row, width: approxTextWidth(read(row)) }))
    .sort((a, b) => b.width - a.width)
    .slice(0, WINDOW_SIZING_ROWS)
    .map((r) => r.row);
}

/** Falls back to `WINDOW_INITIAL_RECT` when the scroll element has no layout height (e.g. jsdom). */
const observeWithFallback: typeof observeElementRect = (instance, cb) =>
  observeElementRect(instance, (rect) => {
    cb(rect.height > 0 ? rect : { width: rect.width || WINDOW_INITIAL_RECT.width, height: WINDOW_INITIAL_RECT.height });
  });

/** Clicks that start on one of these belong to it, not to the row. */
const INNER_CONTROL = 'button, a, input, select, textarea, [role="button"], [role="link"]';

/** The control in one of a row's cells, such as the star. */
const controlIn = (row: HTMLElement | undefined, colId: string): HTMLElement | null =>
  row?.querySelector(`td[data-col="${CSS.escape(colId)}"]`)?.querySelector<HTMLElement>(INNER_CONTROL) ?? null;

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
  if (column.firstSort) return column.firstSort;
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
  windowFrom,
  resetScrollKey,
}: DataTableProps<Row>) {
  const sorted = useMemo(
    () => (sort ? sortRows(rows, columns.find((c) => c.id === sort.id), sort.dir) : rows),
    [rows, columns, sort],
  );
  const windowed = !loading && windowFrom !== undefined && sorted.length >= windowFrom;
  const keyHelpId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const theadRef = useRef<HTMLTableSectionElement>(null);
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);

  // Track the focused row (or focused inner control such as the star) so it stays mounted when scrolled away.
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const focusedInfoRef = useRef<{ key: string; colId: string | null } | null>(null);
  const pendingFocusRef = useRef<{ key: string; scrollAdjust: boolean } | null>(null);
  const prevResetKeyRef = useRef(resetScrollKey);
  const prevWindowedRef = useRef(windowed);
  const prevBodyStateRef = useRef<{ sorted: ReadonlyArray<Row>; zone: 'none' | 'before' | 'in' | 'after' }>({
    sorted,
    zone: 'none',
  });

  useLayoutEffect(() => {
    if (!windowed) return undefined;
    const thead = theadRef.current;
    if (!thead) return undefined;
    const measure = () => setHeaderHeight(thead.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(thead);
    return () => ro.disconnect();
  }, [windowed, columns]);

  const pinnedIndex = useMemo(
    () => (windowed && pinnedKey !== null ? sorted.findIndex((r) => getKey(r) === pinnedKey) : -1),
    [windowed, pinnedKey, sorted, getKey],
  );

  const virtualizer = useVirtualizer({
    count: windowed ? sorted.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => WINDOW_ROW_ESTIMATE,
    overscan: WINDOW_OVERSCAN,
    initialRect: WINDOW_INITIAL_RECT,
    scrollPaddingStart: headerHeight,
    observeElementRect: observeWithFallback,
    measureElement: (el) => {
      const h = el.getBoundingClientRect().height;
      return h > 0 ? h : WINDOW_ROW_ESTIMATE;
    },
    getItemKey: (index) => (sorted[index] !== undefined ? getKey(sorted[index]) : index),
  });

  const virtualItems: VirtualItem[] = windowed ? virtualizer.getVirtualItems() : [];
  const visStart = virtualItems[0]?.index ?? 0;
  const visEnd = virtualItems[virtualItems.length - 1]?.index ?? -1;
  const showPinnedBefore = windowed && pinnedIndex >= 0 && pinnedIndex < visStart;
  const showPinnedAfter = windowed && pinnedIndex >= 0 && pinnedIndex > visEnd;
  const pinnedZone: 'none' | 'before' | 'in' | 'after' =
    pinnedIndex < 0 ? 'none' : showPinnedBefore ? 'before' : showPinnedAfter ? 'after' : 'in';

  // Reset scroll to the top when user changes search, filters or sort header (not when focus is on a body row).
  useLayoutEffect(() => {
    if (prevResetKeyRef.current === resetScrollKey) return;
    prevResetKeyRef.current = resetScrollKey;
    // Also for the filter that made a long list short: `prevWindowedRef` still says what was drawn before.
    if (!windowed && !prevWindowedRef.current) return;
    const active = document.activeElement;
    if (active && tbodyRef.current?.contains(active)) return;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    virtualizer.scrollToOffset(0);
  }, [resetScrollKey, windowed, virtualizer]);

  // Restore focus after keyboard navigation, scroll-induced DOM move, sort reorder, or removal by filter.
  useLayoutEffect(() => {
    const prev = prevBodyStateRef.current;
    prevBodyStateRef.current = { sorted, zone: pinnedZone };
    const wasWindowed = prevWindowedRef.current;
    prevWindowedRef.current = windowed;
    if (!windowed) {
      pendingFocusRef.current = null;
      // Kept, it would hide the row focused in the short list from the check below once the list is long again.
      setPinnedKey(null);
      const held = focusedInfoRef.current;
      // The list just became short enough to draw whole: its rows are new elements, so the focused one is gone.
      if (wasWindowed && held && document.activeElement === document.body) {
        const at = sorted.findIndex((r) => getKey(r) === held.key);
        const rowEl = at >= 0 ? tbodyRef.current?.rows[at] : undefined;
        const inner = rowEl && held.colId ? controlIn(rowEl, held.colId) : null;
        const table = tableRef.current;
        if (rowEl) (inner ?? rowEl).focus();
        else if (table) {
          // Its row is gone: the table itself, never another row, which Enter would open.
          focusedInfoRef.current = null;
          table.tabIndex = -1;
          table.focus({ preventScroll: true });
        }
      } else if (held && !sorted.some((r) => getKey(r) === held.key)) {
        focusedInfoRef.current = null;
      }
      return;
    }
    if (!wasWindowed && focusedInfoRef.current) {
      // The list just became long enough to draw in part: the focused row is drawn wherever it is, then focused below.
      setPinnedKey(focusedInfoRef.current.key);
    }
    const pending = pendingFocusRef.current;
    if (pending) {
      const targetRow = tbodyRef.current?.querySelector<HTMLTableRowElement>(`tr[data-row-key="${CSS.escape(pending.key)}"]`);
      if (targetRow) {
        pendingFocusRef.current = null;
        targetRow.focus({ preventScroll: true });
        if (pending.scrollAdjust && scrollRef.current) {
          const headBottom = theadRef.current?.getBoundingClientRect().bottom ?? 0;
          const rowRect = targetRow.getBoundingClientRect();
          const scroller = scrollRef.current;
          const scrollerBottom = scroller.getBoundingClientRect().bottom;
          if (rowRect.height > 0) {
            if (headBottom > 0 && rowRect.top < headBottom) {
              scroller.scrollTop -= headBottom - rowRect.top;
            } else if (rowRect.bottom > scrollerBottom) {
              scroller.scrollTop += rowRect.bottom - scrollerBottom;
            }
          }
        }
      }
      return;
    }
    const info = focusedInfoRef.current;
    if (!info) return;
    const exists = sorted.some((r) => getKey(r) === info.key);
    if (!exists) {
      focusedInfoRef.current = null;
      setPinnedKey(null);
      if (document.activeElement === document.body || !tableRef.current?.contains(document.activeElement)) {
        tableRef.current?.focus({ preventScroll: true });
      }
      return;
    }
    // Only restore when a reorder or a move into/out of the pinned slot caused the browser to drop focus to <body>.
    const movedInDom = prev.sorted !== sorted || prev.zone !== pinnedZone;
    if (movedInDom && document.activeElement === document.body) {
      const rowEl = tbodyRef.current?.querySelector<HTMLTableRowElement>(`tr[data-row-key="${CSS.escape(info.key)}"]`);
      if (!rowEl) return;
      const inner = info.colId ? controlIn(rowEl, info.colId) : null;
      (inner ?? rowEl).focus({ preventScroll: true });
    }
  }, [windowed, sorted, getKey, pinnedKey, pinnedZone]);

  const requestSort = (column: Column<Row>) => {
    if (!onSortChange) return;
    focusedInfoRef.current = null;
    setPinnedKey(null);
    const dir = sort?.id === column.id ? (sort.dir === 'asc' ? 'desc' : 'asc') : firstDirection(column, rows);
    onSortChange({ id: column.id, dir });
  };

  const activate = (row: Row) => (e: MouseEvent<HTMLTableRowElement>) => {
    if (!onRowActivate) return;
    const inner = (e.target as Element).closest(INNER_CONTROL);
    if (inner && e.currentTarget.contains(inner)) return;
    onRowActivate(row);
  };

  const moveFocusToIndex = (nextIndex: number) => {
    if (sorted.length === 0) return;
    const clamped = Math.max(0, Math.min(sorted.length - 1, nextIndex));
    const nextKey = getKey(sorted[clamped]);
    focusedInfoRef.current = { key: nextKey, colId: null };
    pendingFocusRef.current = { key: nextKey, scrollAdjust: true };
    setPinnedKey(nextKey);
    virtualizer.scrollToIndex(clamped, { align: 'auto' });
  };

  const activateByKey = (row: Row, rowIndex: number) => (e: KeyboardEvent<HTMLTableRowElement>) => {
    // Only the row itself: keys on a button inside it (e.g. the star) keep their own meaning.
    if (!onRowActivate || e.target !== e.currentTarget) return;
    if (e.key === 'Enter') {
      // A held key would open the row over and over.
      if (e.repeat) return;
      e.preventDefault();
      onRowActivate(row);
      return;
    }
    if (!windowed) return;
    const scroller = scrollRef.current;
    const visibleHeight = scroller && scroller.clientHeight > 0 ? scroller.clientHeight - headerHeight : WINDOW_INITIAL_RECT.height;
    const pageStep = Math.max(1, Math.floor(visibleHeight / WINDOW_ROW_ESTIMATE));
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        moveFocusToIndex(rowIndex + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        moveFocusToIndex(rowIndex - 1);
        break;
      case 'PageDown':
        e.preventDefault();
        moveFocusToIndex(rowIndex + pageStep);
        break;
      case 'PageUp':
        e.preventDefault();
        moveFocusToIndex(rowIndex - pageStep);
        break;
      case 'Home':
        e.preventDefault();
        moveFocusToIndex(0);
        break;
      case 'End':
        e.preventDefault();
        moveFocusToIndex(sorted.length - 1);
        break;
      default:
        break;
    }
  };

  const onBodyFocusCapture = (e: FocusEvent<HTMLTableSectionElement>) => {
    if (windowFrom === undefined) return;
    const target = e.target as Element;
    const tr = target.closest<HTMLTableRowElement>('tr[data-row-key]');
    if (!tr?.dataset.rowKey) return;
    const key = tr.dataset.rowKey;
    const colId = target === tr ? null : (target.closest<HTMLTableCellElement>('td[data-col]')?.dataset.col ?? null);
    focusedInfoRef.current = { key, colId };
    if (windowed) setPinnedKey((prev) => (prev === key ? prev : key));
  };

  const onBodyBlurCapture = (e: FocusEvent<HTMLTableSectionElement>) => {
    if (windowFrom === undefined) return;
    const related = e.relatedTarget;
    // Without a next element, either the person clicked on nothing (focus has left) or the whole window lost focus
    // (it has not). React sends no blur for a row it moves or removes itself.
    const left = related instanceof Node ? !tbodyRef.current?.contains(related) : document.activeElement !== e.target;
    if (left) {
      focusedInfoRef.current = null;
      setPinnedKey(null);
    }
  };

  const sizingCells = useMemo(() => {
    if (!windowed) return null;
    const widest = columns.map((column) =>
      column.sizingCell && !column.sizingValue ? sorted.slice(0, 1) : pickWidestRows(sorted, column),
    );
    return Array.from({ length: WINDOW_SIZING_ROWS }, (_, n) =>
      columns.map((column, ci): ReactNode => {
        const row = widest[ci][n];
        if (row === undefined) return null;
        return (column.sizingCell ?? column.sizingValue ?? column.cell)(row);
      }),
    );
  }, [windowed, columns, sorted]);

  const { overflows, atStart, more, barWidth, barHeight } = useScrollState(scrollRef);
  // A region that scrolls must be reachable from the keyboard. Focusable rows already are, and a region
  // with no name cannot be announced, so only a named, scrolling table of plain rows becomes a tab stop.
  const focusableRegion = overflows && !onRowActivate && label !== undefined;
  const hasSticky = columns.some((c) => c.sticky);

  const renderDataRow = (row: Row, index: number, refCb?: (el: HTMLTableRowElement | null) => void) => {
    const key = getKey(row);
    const isLast = index === sorted.length - 1;
    return (
      <tr
        key={key}
        ref={refCb}
        data-index={windowed ? index : undefined}
        data-row-key={windowFrom !== undefined ? key : undefined}
        data-last={windowed && isLast ? '' : undefined}
        aria-rowindex={windowed ? index + 2 : undefined}
        className={cx(onRowActivate && styles.activatable, windowed && styles.windowedRow)}
        tabIndex={onRowActivate ? 0 : undefined}
        onClick={activate(row)}
        onKeyDown={activateByKey(row, index)}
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
    );
  };

  const renderSpacer = (key: string, height: number) =>
    height > 0 ? (
      <tr key={key} aria-hidden="true" className={styles.spacerRow}>
        <td colSpan={columns.length} style={{ height }} />
      </tr>
    ) : null;

  let bodyRows: ReactNode;
  if (loading) {
    bodyRows = Array.from({ length: loadingRows }, (_, i) => (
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
    ));
  } else if (windowed) {
    const totalSize = virtualizer.getTotalSize();
    const first = virtualItems[0];
    const last = virtualItems[virtualItems.length - 1];
    const pinnedOffset =
      pinnedIndex >= 0
        ? (virtualizer.measurementsCache[pinnedIndex] ?? {
            start: pinnedIndex * WINDOW_ROW_ESTIMATE,
            end: (pinnedIndex + 1) * WINDOW_ROW_ESTIMATE,
          })
        : null;

    const topPad = showPinnedBefore && pinnedOffset ? pinnedOffset.start : (first?.start ?? 0);
    const gapBefore = showPinnedBefore && pinnedOffset && first ? Math.max(0, first.start - pinnedOffset.end) : 0;
    const gapAfter = showPinnedAfter && pinnedOffset && last ? Math.max(0, pinnedOffset.start - last.end) : 0;
    const bottomPad = showPinnedAfter && pinnedOffset ? Math.max(0, totalSize - pinnedOffset.end) : last ? Math.max(0, totalSize - last.end) : 0;

    bodyRows = (
      <>
        {sizingCells?.map((cells, n) => (
          <tr key={`__sizing_${n}__`} aria-hidden="true" className={styles.sizingRow}>
            {columns.map((column, ci) => {
              const right = column.align === 'right';
              return (
                <td
                  key={column.id}
                  data-col={column.id}
                  data-align={column.align}
                  // Sticky too: its cells have an edge that counts in the column's width.
                  className={cx(right && styles.right, column.width !== undefined && styles.capped, column.sticky && styles.sticky)}
                  style={{ maxWidth: column.width }}
                >
                  <InTableCellProvider value>{cells[ci]}</InTableCellProvider>
                </td>
              );
            })}
          </tr>
        ))}
        {renderSpacer('__top__', topPad)}
        {showPinnedBefore && renderDataRow(sorted[pinnedIndex], pinnedIndex)}
        {renderSpacer('__gap_before__', gapBefore)}
        {virtualItems.map((item) => renderDataRow(sorted[item.index], item.index, virtualizer.measureElement))}
        {renderSpacer('__gap_after__', gapAfter)}
        {showPinnedAfter && renderDataRow(sorted[pinnedIndex], pinnedIndex)}
        {renderSpacer('__bottom__', bottomPad)}
      </>
    );
  } else {
    bodyRows = sorted.map((row, index) => renderDataRow(row, index));
  }

  return (
    <div
      className={styles.frame}
      data-scrolled={atStart || undefined}
      style={{ '--bar-w': `${barWidth}px`, '--bar-h': `${barHeight}px` } as CSSProperties}
    >
      {windowed && onRowActivate && (
        <VisuallyHidden>
          <span id={keyHelpId}>{WINDOW_KEY_HELP}</span>
        </VisuallyHidden>
      )}
      <div
        ref={scrollRef}
        className={styles.scroll}
        tabIndex={focusableRegion ? 0 : undefined}
        role={focusableRegion ? 'region' : undefined}
        aria-label={focusableRegion ? label : undefined}
      >
        <table
          ref={tableRef}
          className={styles.table}
          aria-label={label}
          aria-busy={loading || undefined}
          aria-rowcount={windowed ? sorted.length + 1 : undefined}
          aria-describedby={windowed && onRowActivate ? keyHelpId : undefined}
          tabIndex={windowed ? -1 : undefined}
        >
          <thead ref={theadRef}>
            <tr aria-rowindex={windowed ? 1 : undefined}>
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
          <tbody ref={tbodyRef} onFocusCapture={onBodyFocusCapture} onBlurCapture={onBodyBlurCapture}>
            {bodyRows}
          </tbody>
        </table>
      </div>
      {/* Cues that more of the table lies off an edge. With a sticky column its rule says the same on the left. */}
      <span className={cx(styles.fade, styles.fadeStart, atStart && !hasSticky && styles.fadeOn)} aria-hidden="true" />
      <span className={cx(styles.fade, styles.fadeEnd, more && styles.fadeOn)} aria-hidden="true" />
    </div>
  );
}
