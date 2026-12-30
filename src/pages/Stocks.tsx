import { useMemo, useRef, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Country } from '../app/country/country';
import { useCountry, useCountryPath } from '../app/country/CountryContext';
import { useBand } from '../app/layout/bands';
import { useServiceStatus } from '../app/services/serviceStatus';
import { DataTable, type SortState } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import { PanelError } from '../components/PanelError';
import { Skeleton } from '../components/Skeleton';
import type { StockRow, StocksResponse } from '../data/contract';
import { useMe, useStocks } from '../data/queries';
import { canSeePredictions } from '../data/session';
import { isScreenerColumnId, type ScreenerColumnId } from '../features/screener/columnIds';
import { buildColumns, phoneColumnIds, visibleColumnIds } from '../features/screener/columns';
import { DEFAULT_SORT, filterLabel, matches, type FilterContext, type ScreenerState } from '../features/screener/filters';
import { ScreenerToolbar } from '../features/screener/ScreenerToolbar';
import { useScreenerState } from '../features/screener/useScreenerState';
import { useWatchlist } from '../features/watchlist/useWatchlist';
import { sessionDate } from '../lib/format';
import { useCountryPref } from '../lib/prefs/usePref';
import styles from './Stocks.module.css';

/** "No stock matches all of: RSI > 70, Delivery spike." The search, if any, is named with the filters. */
function noMatchSentence(state: ScreenerState, country: Country): string {
  const parts = [...(state.q.trim() ? [`\u201C${state.q.trim()}\u201D`] : []), ...state.f.map((id) => filterLabel(id, country))];
  return `No stock matches all of: ${parts.join(', ')}.`;
}

interface ResultsProps {
  data: StocksResponse | undefined;
  rows: StockRow[];
  ids: readonly ScreenerColumnId[];
  state: ScreenerState;
  onSort: (sort: SortState) => void;
  onClear: () => void;
}

/** The count and the table, or what to do when the filters leave nothing. */
function Results({ data, rows, ids, state, onSort, onClear }: ResultsProps) {
  const navigate = useNavigate();
  const country = useCountry();
  const countryPath = useCountryPath();
  const columns = useMemo(() => buildColumns(ids, data?.nifty_spark_30 ?? [], country), [ids, data?.nifty_spark_30, country]);
  // A sort on a column that is not shown cannot be seen, so the table falls back to the symbol order.
  const sort: SortState = ids.includes(state.sort.col) ? { id: state.sort.col, dir: state.sort.dir } : { id: DEFAULT_SORT.col, dir: DEFAULT_SORT.dir };

  if (data && rows.length === 0) {
    const nothing = data.stocks.length === 0;
    return (
      <>
        <p className={styles.count} role="status">{`0 of ${data.stocks.length} ${data.stocks.length === 1 ? 'stock' : 'stocks'}`}</p>
        <div className={styles.panel}>
          <EmptyState
            action={
              nothing ? undefined : (
                <button type="button" className={styles.clear} onClick={onClear}>
                  Clear filters
                </button>
              )
            }
          >
            {nothing ? 'No stocks are in the warehouse yet.' : noMatchSentence(state, country)}
          </EmptyState>
        </div>
      </>
    );
  }

  return (
    <>
      <p className={styles.count} role="status">
        {data ? `${rows.length} of ${data.stocks.length} ${data.stocks.length === 1 ? 'stock' : 'stocks'}` : <Skeleton width={96} height={16} />}
      </p>
      <div className={styles.panel}>
        <DataTable
          label="Stocks"
          columns={columns}
          rows={rows}
          getKey={(r) => r.symbol}
          sort={sort}
          onSortChange={onSort}
          onRowActivate={(r) => void navigate(countryPath(`/stocks/${encodeURIComponent(r.symbol)}`))}
          loading={!data}
          windowFrom={100}
          resetScrollKey={`${country.id}|${state.q}|${state.f.join(',')}|${sort.id}:${sort.dir}`}
        />
      </div>
    </>
  );
}

/** The Nifty 50 as a table you can search, filter and sort. What you chose is in the address, so it can be shared. */
export default function Stocks() {
  const country = useCountry();
  const countryPath = useCountryPath();
  const { dataUnavailable } = useServiceStatus();
  const showModel = canSeePredictions(useMe().data);
  const query = useStocks();
  const { data, isError } = query;
  const watchlist = useWatchlist();
  const [prefs] = useCountryPref('prefs');
  const band = useBand();
  const screener = useScreenerState();
  const { state } = screener;

  const phone = band === 'mobile';
  const chosen = useMemo(
    () => visibleColumnIds(prefs.screenerColumns, showModel, country.hasDelivery),
    [prefs.screenerColumns, showModel, country.hasDelivery],
  );
  // What the table shows. The chooser shows what was chosen: on a phone this differs by a few columns.
  const ids = useMemo(() => (phone ? phoneColumnIds(chosen) : chosen), [phone, chosen]);
  const searchRef = useRef<HTMLInputElement>(null);
  const clearFilters = () => {
    screener.clearFilters();
    // The button that was pressed goes with the empty state; the search box is where the next step starts.
    searchRef.current?.focus();
  };

  const ctx = useMemo<FilterContext>(() => ({ inWatchlist: (symbol) => watchlist.has('stock', symbol) }), [watchlist]);
  const rows = useMemo(() => (data ? data.stocks.filter((row) => matches(row, state, ctx)) : []), [data, state, ctx]);

  const onSort = ({ id, dir }: SortState) => {
    if (isScreenerColumnId(id) && (showModel || id !== 'model')) screener.setSort({ col: id, dir });
  };

  const results: ReactNode = (
    <Results data={data} rows={rows} ids={ids} state={state} onSort={onSort} onClear={clearFilters} />
  );
  const retry = () => void query.refetch();

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>Stocks</h1>
          {dataUnavailable ? (
            <span className={`${styles.trackLink} ${styles.trackDisabled}`} aria-disabled="true">
              Request tracking
            </span>
          ) : (
            <Link to={countryPath('/tracking')} className={styles.trackLink}>
              Request tracking
            </Link>
          )}
        </div>
        {data ? <p className={styles.asOf}>{`Close of ${sessionDate(data.as_of)}`}</p> : !isError && <Skeleton width={152} height={16} />}
      </header>
      <ScreenerToolbar
        draft={screener.draft}
        setDraft={screener.setDraft}
        toggleFilter={screener.toggleFilter}
        active={state.f}
        chosen={chosen}
        phone={phone}
        showModel={showModel}
        inputRef={searchRef}
      />
      {isError && !data ? (
        <div className={styles.failure}>
          <PanelError error={query.error} onRetry={retry} />
        </div>
      ) : isError ? (
        <PanelError error={query.error} onRetry={retry} dataUpdatedAt={query.dataUpdatedAt}>
          {results}
        </PanelError>
      ) : (
        results
      )}
    </div>
  );
}
