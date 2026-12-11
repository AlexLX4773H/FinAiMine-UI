import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ArrowDown, ArrowUp, Ellipsis, Plus, Trash2 } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type DragEvent, type MutableRefObject, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { usePalette } from '../../app/palette/PaletteContext';
import { Change } from '../../components/Change';
import { EmptyState } from '../../components/EmptyState';
import { Missing } from '../../components/Missing';
import { PanelError } from '../../components/PanelError';
import { Skeleton } from '../../components/Skeleton';
import { Sparkline } from '../../components/Sparkline';
import { Star } from '../../components/Star';
import type { FundRow, Spark, StockRow } from '../../data/contract';
import { useFunds, useOverview, useStocks } from '../../data/queries';
import { inr, level, navFmt } from '../../lib/format';
import type { WatchItem } from '../../lib/prefs/schema';
import styles from './WatchlistPanel.module.css';
import { useWatchlist } from './useWatchlist';

interface WatchlistPanelProps {
  /** `dock` is the 320px column; `page` is the full-width mobile page, which has room for the Nifty reference line. */
  variant?: 'dock' | 'page';
}

const SPARK_HEIGHT = 28;
const SPARK_WIDTH = { dock: 64, page: 96 } as const;
const SUGGESTIONS = 3;
const LOADING_ROWS = 3;
/** Where focus goes when there is no row to hand it to. */
const ADD = 'add';

const keyOf = (item: WatchItem) => `${item.kind}:${item.id}`;
const enc = encodeURIComponent;

/** A figure the data does not have: a dash with its reason, and never a tab stop inside the row's link. */
const missing = (reason: string) => <Missing reason={reason} focusable={false} />;

function dayChange(value: number | null | undefined): ReactNode {
  return value == null ? missing('No change for the day') : <Change value={value} pct glyph missingReason="No change for the day" />;
}

interface Shown {
  state: 'loading' | 'ready' | 'gone';
  label: string;
  sub: string;
  /** Null for a row that is not a page: the Nifty 50, or an item the data no longer has. */
  to: string | null;
  last: ReactNode;
  change: ReactNode;
  spark: Spark | null;
  niftySpark: Spark | undefined;
}

interface Lookups {
  stocks: ReadonlyMap<string, StockRow> | undefined;
  funds: ReadonlyMap<string, FundRow> | undefined;
  niftySpark: Spark | undefined;
}

function show(item: WatchItem, data: Lookups): Shown {
  const base = { label: item.id, sub: '', to: null, last: null, change: null, spark: null, niftySpark: undefined };
  const source = item.kind === 'stock' ? data.stocks : data.funds;
  if (!source) return { ...base, state: 'loading' };
  const row = source.get(item.id);
  if (!row) {
    const reason = `FinAiMine no longer returns this ${item.kind}`;
    return { ...base, state: 'gone', sub: 'No longer available', last: missing(reason), change: missing(reason) };
  }
  if ('symbol' in row) {
    return {
      state: 'ready',
      label: row.symbol,
      sub: row.name,
      to: `/stocks/${enc(row.symbol)}`,
      last: row.close == null ? missing('No close for this session') : inr(row.close),
      change: dayChange(row.ret_1d_pct),
      spark: row.spark_30,
      niftySpark: data.niftySpark,
    };
  }
  return {
    state: 'ready',
    label: row.name,
    sub: 'Fund',
    to: `/funds/${enc(row.code)}`,
    last: row.nav == null ? missing('No NAV for this date') : navFmt(row.nav),
    change: dayChange(row.ret_1d_pct),
    spark: row.spark_30,
    niftySpark: undefined,
  };
}

/** The largest by market cap; a stock with none is left out rather than counted as zero. */
function largest(rows: ReadonlyArray<StockRow>, count: number): StockRow[] {
  return rows
    .flatMap((row) => (row.market_cap != null && Number.isFinite(row.market_cap) ? [{ row, cap: row.market_cap }] : []))
    .sort((a, b) => b.cap - a.cap || a.row.symbol.localeCompare(b.row.symbol))
    .slice(0, count)
    .map((entry) => entry.row);
}

function SkeletonRow() {
  return (
    <li className={styles.row} aria-hidden="true">
      <div className={styles.link}>
        <span className={styles.name}>
          <Skeleton width={72} height={16} />
          <Skeleton width={120} height={12} />
        </span>
        <span />
        <span className={styles.figures}>
          <Skeleton width={64} height={16} />
          <Skeleton width={48} height={12} />
        </span>
      </div>
    </li>
  );
}

function RowFigures({ shown, width }: { shown: Shown; width: number }) {
  return (
    <>
      <span className={styles.name}>
        <span className={styles.label} data-part="label" title={shown.label}>
          {shown.label}
        </span>
        <span className={styles.sub} title={shown.sub}>
          {shown.sub}
        </span>
      </span>
      <span className={styles.spark}>
        {shown.spark && <Sparkline values={shown.spark} niftyValues={shown.niftySpark} width={width} height={SPARK_HEIGHT} />}
      </span>
      <span className={styles.figures}>
        <span className={styles.last}>{shown.last}</span>
        <span className={styles.change}>{shown.change}</span>
      </span>
    </>
  );
}

interface RowMenuProps {
  label: string;
  index: number;
  count: number;
  triggerRef: (el: HTMLButtonElement | null) => void;
  /** Set before an action that hands focus elsewhere itself, so the menu does not return it to its button. */
  keepFocus: MutableRefObject<boolean>;
  /** Hands focus to where the action left it; called once the menu has gone, since an open menu holds focus. */
  placeFocus: () => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
}

/** The keyboard route to everything a drag does, and the only way to remove a row. */
function RowMenu({ label, index, count, triggerRef, keepFocus, placeFocus, onMove, onRemove }: RowMenuProps) {
  const act = (run: () => void) => () => {
    keepFocus.current = true;
    run();
  };
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger ref={triggerRef} className={styles.menuButton} aria-label={`Actions for ${label}`}>
        <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={styles.menu}
          align="end"
          sideOffset={4}
          onCloseAutoFocus={(event) => {
            if (!keepFocus.current) return;
            keepFocus.current = false;
            event.preventDefault();
            placeFocus();
          }}
        >
          <DropdownMenu.Item className={styles.item} disabled={index === 0} onSelect={act(() => onMove(-1))}>
            <ArrowUp size={14} strokeWidth={1.5} aria-hidden />
            Move up
          </DropdownMenu.Item>
          <DropdownMenu.Item className={styles.item} disabled={index === count - 1} onSelect={act(() => onMove(1))}>
            <ArrowDown size={14} strokeWidth={1.5} aria-hidden />
            Move down
          </DropdownMenu.Item>
          <DropdownMenu.Item className={styles.item} onSelect={act(onRemove)}>
            <Trash2 size={14} strokeWidth={1.5} aria-hidden />
            Remove
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * The watchlist: the Nifty 50 pinned first, then the user's stocks and funds in their order. Rows reorder by drag
 * (mouse) or by the row menu (keyboard and touch); the saved list lives in `useWatchlist`.
 */
export function WatchlistPanel({ variant = 'dock' }: WatchlistPanelProps) {
  const watchlist = useWatchlist();
  const { items } = watchlist;
  const palette = usePalette();
  const stocks = useStocks();
  const funds = useFunds();
  const overview = useOverview();

  const empty = watchlist.status !== 'loading' && items.length === 0;
  const needStocks = empty || items.some((item) => item.kind === 'stock');
  const needFunds = items.some((item) => item.kind === 'fund');

  const lookups = useMemo<Lookups>(
    () => ({
      stocks: stocks.data ? new Map(stocks.data.stocks.map((row) => [row.symbol, row])) : undefined,
      funds: funds.data ? new Map(funds.data.funds.map((row) => [row.code, row])) : undefined,
      niftySpark: stocks.data?.nifty_spark_30,
    }),
    [stocks.data, funds.data],
  );
  const suggestions = useMemo(() => (stocks.data ? largest(stocks.data.stocks, SUGGESTIONS) : null), [stocks.data]);

  // ---- announcements and focus ---------------------------------------------------------------------------------
  const [message, setMessage] = useState('');
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const addButton = useRef<HTMLButtonElement>(null);
  const keepFocus = useRef(false);
  /** The row (or + Add) that should hold focus once the list has changed; the moved row's node can be re-inserted, which drops focus. */
  const pendingFocus = useRef<string | null>(null);
  const placeFocus = () => {
    const target = pendingFocus.current;
    if (target === null) return;
    const el = target === ADD ? addButton.current : triggers.current.get(target);
    if (!el) return;
    pendingFocus.current = null;
    el.focus();
  };
  // A row menu is still open (and holding focus) when the list changes under it: it places focus itself as it closes.
  useLayoutEffect(() => {
    if (!keepFocus.current) placeFocus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change to the list moves focus
  }, [items]);

  const labelFor = (item: WatchItem) => {
    const shown = show(item, lookups);
    return shown.state === 'ready' ? shown.label : item.id;
  };

  const moveBy = (index: number, delta: number) => {
    const item = items[index];
    const to = Math.min(Math.max(index + delta, 0), items.length - 1);
    if (!item || to === index) return;
    pendingFocus.current = keyOf(item);
    watchlist.move(index, delta);
    setMessage(`${labelFor(item)} moved to position ${to + 1}`);
  };

  const removeAt = (index: number) => {
    const item = items[index];
    if (!item) return;
    const neighbour = items[index + 1] ?? items[index - 1];
    pendingFocus.current = neighbour ? keyOf(neighbour) : ADD;
    watchlist.remove(item.kind, item.id);
    setMessage(`${labelFor(item)} removed from watchlist`);
  };

  const addSuggestion = (row: StockRow) => {
    pendingFocus.current = keyOf({ kind: 'stock', id: row.symbol });
    watchlist.add('stock', row.symbol);
    setMessage(`${row.symbol} added to watchlist`);
  };

  // ---- drag and drop -------------------------------------------------------------------------------------------
  const [dragKey, setDragKey] = useState<string | null>(null);
  /** The gap the row would drop into: 0 is above the first item, `items.length` below the last. */
  const [slot, setSlot] = useState<number | null>(null);
  const from = dragKey === null ? -1 : items.findIndex((item) => keyOf(item) === dragKey);
  const landing = slot === null || from === -1 ? null : slot > from ? slot - 1 : slot;
  // Dropping a row where it already is changes nothing, so no marker.
  const marker = landing === null || landing === from ? null : slot;

  const endDrag = () => {
    setDragKey(null);
    setSlot(null);
  };

  const overRow = (event: DragEvent<HTMLElement>, index: number) => {
    if (dragKey === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const box = event.currentTarget.getBoundingClientRect();
    setSlot(event.clientY > box.top + box.height / 2 ? index + 1 : index);
  };

  // Over the pinned row the only place to land is the top of the user's items: never above the Nifty 50.
  const overNifty = (event: DragEvent<HTMLElement>) => {
    if (dragKey === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setSlot(0);
  };

  const drop = (event: DragEvent<HTMLElement>) => {
    if (dragKey === null) return;
    event.preventDefault();
    if (landing !== null && landing !== from) moveBy(from, landing - from);
    endDrag();
  };

  // ---- what to show --------------------------------------------------------------------------------------------
  const queries = [overview, ...(needStocks ? [stocks] : []), ...(needFunds ? [funds] : [])];
  const failed = queries.filter((query) => query.isError);
  const failedWithoutData = failed.some((query) => query.data === undefined);
  const retry = () => failed.forEach((query) => void query.refetch());

  const nifty = overview.data?.nifty;
  const niftyRow = !overview.data ? (
    <SkeletonRow />
  ) : (
    <li className={styles.row} data-kind="index" onDragOver={overNifty}>
      <div className={styles.link}>
        <RowFigures
          width={SPARK_WIDTH[variant]}
          shown={{
            state: 'ready',
            label: 'Nifty 50',
            sub: 'Index',
            to: null,
            last: nifty?.close == null ? missing('No Nifty 50 close for this session') : level(nifty.close),
            change: dayChange(nifty?.change_pct),
            spark: null,
            niftySpark: undefined,
          }}
        />
      </div>
    </li>
  );

  const itemRows = items.map((item, index) => {
    const key = keyOf(item);
    const shown = show(item, lookups);
    if (shown.state === 'loading') return <SkeletonRow key={key} />;
    const dropMark = marker === index ? 'before' : marker === index + 1 && index === items.length - 1 ? 'after' : undefined;
    const body = <RowFigures shown={shown} width={SPARK_WIDTH[variant]} />;
    return (
      <li
        key={key}
        className={styles.row}
        data-kind={item.kind}
        data-dragging={dragKey === key || undefined}
        data-drop={dropMark}
        draggable
        onDragStart={(event) => {
          if (event.target !== event.currentTarget) return;
          event.dataTransfer.effectAllowed = 'move';
          // Firefox starts no drag without data.
          event.dataTransfer.setData('text/plain', key);
          setDragKey(key);
        }}
        onDragOver={(event) => overRow(event, index)}
        onDragEnd={endDrag}
      >
        {shown.to ? (
          // The link would start a drag of its address; the row is what moves.
          <Link className={styles.link} to={shown.to} draggable={false}>
            {body}
          </Link>
        ) : (
          <div className={styles.link}>{body}</div>
        )}
        <RowMenu
          label={shown.label}
          index={index}
          count={items.length}
          keepFocus={keepFocus}
          placeFocus={placeFocus}
          triggerRef={(el) => {
            if (el) triggers.current.set(key, el);
            else triggers.current.delete(key);
          }}
          onMove={(delta) => moveBy(index, delta)}
          onRemove={() => removeAt(index)}
        />
      </li>
    );
  });

  const list = (
    <ul
      className={styles.list}
      aria-label="Watchlist"
      onDrop={drop}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSlot(null);
      }}
    >
      {niftyRow}
      {watchlist.status === 'loading'
        ? Array.from({ length: LOADING_ROWS }, (_, i) => <SkeletonRow key={`loading-${i}`} />)
        : itemRows}
    </ul>
  );

  const emptyState = empty && (
    <>
      <EmptyState>Your watchlist is empty. Star {'\u2606'} any stock or fund to keep it here.</EmptyState>
      <ul className={styles.suggestions}>
        {suggestions === null
          ? Array.from({ length: SUGGESTIONS }, (_, i) => (
              <li key={i} className={styles.suggestion} aria-hidden="true">
                <Skeleton width={140} height={16} />
              </li>
            ))
          : suggestions.map((row) => (
              <li key={row.symbol} className={styles.suggestion}>
                <span className={styles.suggestionText}>
                  <span className={styles.label}>{row.symbol}</span>
                  <span className={styles.sub}>{row.name}</span>
                </span>
                <Star kind="stock" id={row.symbol} on={false} onToggle={() => addSuggestion(row)} />
              </li>
            ))}
      </ul>
    </>
  );

  const content = (
    <>
      {list}
      {emptyState}
    </>
  );

  return (
    <div className={styles.panel} data-variant={variant}>
      <div className={styles.bar}>
        <button
          ref={addButton}
          type="button"
          className={styles.add}
          aria-label="Add to watchlist"
          onClick={() => palette.open()}
        >
          <Plus size={14} strokeWidth={1.5} aria-hidden />
          Add
        </button>
      </div>
      <div role="status" aria-label="Watchlist changes" className={styles.sr}>
        {message}
      </div>
      {failedWithoutData ? (
        <PanelError error={failed[0]?.error} onRetry={retry} />
      ) : failed.length > 0 ? (
        <PanelError
          error={failed[0]?.error}
          onRetry={retry}
          dataUpdatedAt={Math.min(...failed.map((query) => query.dataUpdatedAt))}
        >
          {content}
        </PanelError>
      ) : (
        content
      )}
    </div>
  );
}
