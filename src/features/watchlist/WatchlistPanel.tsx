import { Plus } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useCountry, useCountryPath } from '../../app/country/CountryContext';
import { usePalette } from '../../app/palette/PaletteContext';
import { useServiceStatus } from '../../app/services/serviceStatus';
import { Change } from '../../components/Change';
import { EmptyState } from '../../components/EmptyState';
import { Missing } from '../../components/Missing';
import { PanelError } from '../../components/PanelError';
import { Skeleton } from '../../components/Skeleton';
import { Sparkline } from '../../components/Sparkline';
import { Star } from '../../components/Star';
import { StarGlyph } from '../../components/StarGlyph';
import type { StockRow } from '../../data/contract';
import { useFunds, useOverview, useStocks } from '../../data/queries';
import { useMoney } from '../../lib/money';
import { useCountryPref } from '../../lib/prefs/usePref';
import { RowMenu } from './RowMenu';
import { useRowDrag } from './useRowDrag';
import { useWatchlist } from './useWatchlist';
import { keyOf, largest, show, type Lookups, type Shown } from './watchlistRows';
import styles from './WatchlistPanel.module.css';

interface WatchlistPanelProps {
  /** `dock` is the 320px column; `page` is the full-width mobile page, which has room for the Nifty reference line. */
  variant?: 'dock' | 'page';
}

const SPARK_HEIGHT = 28;
/** The dock is never wide enough for the Nifty line over a stock's; the page is. */
const SPARK_WIDTH = { dock: 64, page: 96 } as const;
const SUGGESTIONS = 3;
const LOADING_ROWS = 3;
/** Where focus goes when there is no row to hand it to. */
const ADD = 'add';

/** A figure the data does not have: a dash with its reason, and never a tab stop inside the row's link. */
const missing = (reason: string) => <Missing reason={reason} focusable={false} />;

/** Mounting this reads the saved list again if its first read failed (the controller retries on a new subscriber). */
function Reread() {
  useCountryPref('watchlist');
  return null;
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

function RowFigures({ shown, width, market = false }: { shown: Shown; width: number; market?: boolean }) {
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
        {shown.spark && (
          <Sparkline values={shown.spark} niftyValues={shown.niftySpark} market={market} width={width} height={SPARK_HEIGHT} />
        )}
      </span>
      <span className={styles.figures}>
        <span className={styles.last}>{shown.last ?? missing(shown.lastReason)}</span>
        <span className={styles.change}>
          {shown.change == null ? missing(shown.changeReason) : <Change value={shown.change} pct glyph />}
        </span>
      </span>
    </>
  );
}

/**
 * The watchlist: the Nifty 50 pinned first, then the user's stocks and funds in their order. Rows reorder by drag
 * (mouse) or by the row menu (keyboard and touch); the saved list lives in `useWatchlist`.
 */
export function WatchlistPanel({ variant = 'dock' }: WatchlistPanelProps) {
  const country = useCountry();
  const countryPath = useCountryPath();
  const money = useMoney();
  const watchlist = useWatchlist();
  const { items } = watchlist;
  const palette = usePalette();
  const { dataUnavailable } = useServiceStatus();
  const stocks = useStocks();
  const funds = useFunds(country.hasFunds);
  const overview = useOverview();

  // A failed first read leaves the defaults (an empty list) in place: that is not "nothing saved".
  const readFailed = watchlist.status === 'error' && items.length === 0;
  const empty = watchlist.status !== 'loading' && !readFailed && items.length === 0;
  const needStocks = empty || items.some((item) => item.kind === 'stock');
  const needFunds = country.hasFunds && items.some((item) => item.kind === 'fund');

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
  const [rereads, setRereads] = useState(0);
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
    // Only a change to the list moves focus. placeFocus reads refs alone, so it needs no place in the list.
  }, [items]);

  const labelFor = (item: (typeof items)[number]) => {
    const shown = show(item, lookups, country);
    return shown.state === 'ready' ? shown.label : item.id;
  };

  /** Returns whether the list changed. Focus follows the row only for a keyboard (menu) move: a drop is the mouse's. */
  const moveBy = (index: number, delta: number, followWithFocus: boolean): boolean => {
    const item = items[index];
    const to = Math.min(Math.max(index + delta, 0), items.length - 1);
    if (!item || to === index) return false;
    pendingFocus.current = followWithFocus ? keyOf(item) : null;
    if (!watchlist.move(index, delta)) {
      pendingFocus.current = null;
      return false;
    }
    // Positions count the pinned Nifty 50 as the first row.
    setMessage(`${labelFor(item)} moved to position ${to + 2}`);
    return true;
  };

  const removeAt = (index: number): boolean => {
    const item = items[index];
    if (!item) return false;
    const neighbour = items[index + 1] ?? items[index - 1];
    pendingFocus.current = neighbour ? keyOf(neighbour) : ADD;
    if (!watchlist.remove(item.kind, item.id)) {
      pendingFocus.current = null;
      return false;
    }
    setMessage(`${labelFor(item)} removed from watchlist`);
    return true;
  };

  const addSuggestion = (row: StockRow) => {
    pendingFocus.current = keyOf({ kind: 'stock', id: row.symbol });
    if (!watchlist.add('stock', row.symbol)) {
      pendingFocus.current = null;
      return;
    }
    setMessage(`${row.symbol} added to watchlist`);
  };

  const drag = useRowDrag(items.map(keyOf), (from, delta) => moveBy(from, delta, false));

  // ---- what to show --------------------------------------------------------------------------------------------
  const queries = [overview, ...(needStocks ? [stocks] : []), ...(needFunds ? [funds] : [])];
  const failed = queries.filter((query) => query.isError);
  // Prices that never loaded can't be shown at all. The Nifty row alone failing just shows a dash.
  const failedPrices = [stocks, funds].filter((query) => queries.includes(query) && query.isError && query.data === undefined);
  const failedWithData = failed.filter((query) => query.data !== undefined);
  const retry = () => failed.forEach((query) => void query.refetch());

  const nifty = overview.data?.nifty;
  const width = SPARK_WIDTH[variant];
  const niftyShown: Shown = {
    state: 'ready',
    label: country.indexName,
    sub: 'Index',
    to: null,
    last: nifty?.close == null ? null : money.level(nifty.close),
    lastReason: overview.isError ? `Can't load the ${country.indexName} right now` : `No ${country.indexName} close for this session`,
    change: nifty?.change_pct ?? null,
    changeReason: overview.isError ? `Can't load the ${country.indexName} right now` : 'No change for the day',
    spark: stocks.data?.nifty_spark_30 ?? null,
    niftySpark: undefined,
  };
  const niftyRow =
    overview.data || overview.isError ? (
      <li className={styles.row} data-kind="index" {...drag.pinnedProps}>
        <div className={styles.link}>
          <RowFigures shown={niftyShown} width={width} market />
        </div>
      </li>
    ) : (
      <SkeletonRow />
    );

  const itemRows = items.map((item, index) => {
    const key = keyOf(item);
    const shown = show(item, lookups, country);
    if (shown.state === 'loading') return <SkeletonRow key={key} />;
    const body = <RowFigures shown={shown} width={width} />;
    return (
      <li key={key} className={styles.row} data-kind={item.kind} {...drag.rowProps(key, index)}>
        {shown.to ? (
          // The link would start a drag of its address; the row is what moves.
          <Link className={styles.link} to={countryPath(shown.to)} draggable={false}>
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
          onMove={(delta) => moveBy(index, delta, true)}
          onRemove={() => removeAt(index)}
        />
      </li>
    );
  });

  const list = (
    <ul className={styles.list} aria-label="Watchlist" {...drag.listProps}>
      {niftyRow}
      {watchlist.status === 'loading'
        ? Array.from({ length: LOADING_ROWS }, (_, i) => <SkeletonRow key={`loading-${i}`} />)
        : itemRows}
    </ul>
  );

  const emptyState = empty && (
    <>
      <EmptyState>
        Your watchlist is empty. Star <StarGlyph /> {country.hasFunds ? 'any stock or fund' : 'any stock'} to keep it here.
      </EmptyState>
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

  let body: ReactNode = content;
  if (readFailed) {
    body = <PanelError error={null} onRetry={() => setRereads((n) => n + 1)} />;
  } else if (failedPrices.length > 0) {
    body = <PanelError error={failedPrices[0]?.error} onRetry={retry} />;
  } else if (failedWithData.length > 0) {
    body = (
      <PanelError
        error={failedWithData[0]?.error}
        onRetry={retry}
        dataUpdatedAt={Math.min(...failedWithData.map((query) => query.dataUpdatedAt))}
      >
        {content}
      </PanelError>
    );
  }

  return (
    <div className={styles.panel} data-variant={variant}>
      {rereads > 0 && <Reread key={rereads} />}
      <div className={styles.bar}>
        <button
          ref={addButton}
          type="button"
          className={styles.add}
          aria-label="Add to watchlist"
          disabled={dataUnavailable}
          onClick={() => palette.open('add')}
        >
          <Plus size={14} strokeWidth={1.5} aria-hidden />
          Add
        </button>
      </div>
      <div role="status" aria-label="Watchlist changes" className={styles.sr}>
        {message}
      </div>
      {body}
    </div>
  );
}
