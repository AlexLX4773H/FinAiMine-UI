import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { pathFor } from '../app/country/country';
import { useCountry } from '../app/country/CountryContext';
import { useBand } from '../app/layout/bands';
import { useDockSlot } from '../app/layout/DockContext';
import { usePalette } from '../app/palette/PaletteContext';
import { EmptyState } from '../components/EmptyState';
import { PanelError } from '../components/PanelError';
import { Skeleton } from '../components/Skeleton';
import { NotFoundError } from '../data/errors';
import { useIndexHistory, useStock, useStockHistory } from '../data/queries';
import { ChartWorkspace, type TableView } from '../features/chart/ChartWorkspace';
import type { VisibleRange } from '../features/chart/engine';
import { useRecordRecent } from '../features/search/useRecordRecent';
import { ChartTable } from '../features/stock/ChartTable';
import { DetailsTab } from '../features/stock/DetailsTab';
import { StockHeader, StockHeaderSkeleton } from '../features/stock/StockHeader';
import { StockNewsTab } from '../features/stock/StockNewsTab';
import type { NiftyHistory } from '../features/stock/VsNiftyCard';
import { useCountryPref } from '../lib/prefs/usePref';
import styles from './Stock.module.css';

/** `BRK.B`, as most US sites write a share class. Its symbol here is `BRK-B`. */
const DOTTED_CLASS = /^([A-Z]{1,5})\.([A-Z])$/;

export default function Stock() {
  const country = useCountry();
  const { symbol = '' } = useParams();
  const { search } = useLocation();
  const dotted = country.id === 'us' ? DOTTED_CLASS.exec(symbol.toUpperCase()) : null;
  if (dotted) return <Navigate to={pathFor('us', `/stocks/${dotted[1]}-${dotted[2]}${search}`)} replace />;
  return <StockPage symbol={symbol} />;
}

/** The stock page: the header, the chart workspace, and Details and News in the dock (stacked under the chart on a phone). */
function StockPage({ symbol }: { symbol: string }) {
  const country = useCountry();
  const name = symbol.toUpperCase();
  const stock = useStock(symbol);
  const history = useStockHistory(symbol);
  const nifty = useIndexHistory();
  const [, , layoutStatus] = useCountryPref('layouts');
  const palette = usePalette();
  const stacked = useBand() === 'mobile';

  // What the chart shows now, which the VS NIFTY 50 card measures. A new stock starts with nothing reported.
  const [range, setRange] = useState<VisibleRange | null>(null);
  useEffect(() => setRange(null), [name]);

  // The palette's Recent list: a stock that opened is one that exists.
  useRecordRecent('stock', stock.data?.symbol ?? '');

  const unknown = stock.error instanceof NotFoundError || history.error instanceof NotFoundError;
  // The search opens by itself for a symbol that is not tracked, once for each.
  const openPalette = palette.open;
  useEffect(() => {
    if (unknown) openPalette();
  }, [unknown, name, openPalette]);

  const bars = history.data?.bars;
  // Not an empty list while it loads or has failed: the card says which of those it is, and not that there is too little to compare.
  const { data: niftyData, isError: niftyFailed, error: niftyError, dataUpdatedAt: niftyUpdatedAt, refetch: refetchNifty } = nifty;
  const niftyHistory = useMemo<NiftyHistory>(() => {
    if (niftyData) return { status: 'success', bars: niftyData.bars };
    if (niftyFailed) return { status: 'error', error: niftyError, onRetry: () => void refetchNifty(), dataUpdatedAt: niftyUpdatedAt };
    return { status: 'pending' };
  }, [niftyData, niftyFailed, niftyError, niftyUpdatedAt, refetchNifty]);
  const refetchStock = stock.refetch;
  const details = useMemo(() => {
    if (stock.data) return <DetailsTab detail={stock.data} bars={bars ?? []} nifty={niftyHistory} range={range} />;
    // The header says this failure; the details do not say it again.
    if (stock.isError) return <PanelError quiet error={stock.error} onRetry={() => void refetchStock()} dataUpdatedAt={stock.dataUpdatedAt} />;
    return (
      <div className={styles.loading} aria-hidden="true">
        <Skeleton height={168} />
        <Skeleton height={120} />
        <Skeleton height={120} />
      </div>
    );
  }, [stock.data, stock.isError, stock.error, stock.dataUpdatedAt, refetchStock, bars, niftyHistory, range]);
  // One function for as long as the symbol is the same, so the table (which only draws again for a change) is not drawn for each render of the page.
  const renderTable = useCallback(
    ({ bars: shown, interval, intraday, columns, cell }: TableView) => (
      <ChartTable symbol={name} intraday={intraday} interval={interval} bars={shown} columns={columns} cell={cell} />
    ),
    [name],
  );
  const news = useMemo(() => <StockNewsTab symbol={name} />, [name]);

  // On a phone there is no dock: the sections go under the chart instead.
  useDockSlot(stacked || unknown ? {} : { details, news, defaultTab: 'details' });

  if (unknown) {
    return (
      <div className={styles.page}>
        <div className={styles.unknown}>
          <h1 className={styles.title}>{name}</h1>
          <EmptyState
            title={`FinAiMine doesn't track ${name}. It tracks the ${country.indexName}.`}
            action={
              <button type="button" className={styles.search} onClick={() => palette.open()}>
                Search for a stock
              </button>
            }
          >
            Pick one of its stocks to open its chart.
          </EmptyState>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page} data-page data-stacked={stacked ? 'true' : undefined}>
      {stock.data ? (
        <StockHeader detail={stock.data} />
      ) : (
        <div className={styles.headerLoading}>
          {stock.isError ? (
            <>
              <h1 className={styles.title}>{name}</h1>
              <PanelError error={stock.error} onRetry={() => void stock.refetch()} dataUpdatedAt={stock.dataUpdatedAt} />
            </>
          ) : (
            <StockHeaderSkeleton symbol={name} />
          )}
        </div>
      )}
      <div className={styles.chart}>
        {(history.isPending || layoutStatus === 'loading') && !history.isError && <Skeleton height="100%" />}
        {history.isError && (
          <PanelError quiet={stock.isError} error={history.error} onRetry={() => void history.refetch()} dataUpdatedAt={history.dataUpdatedAt} />
        )}
        {history.data && history.data.bars.length === 0 && (
          <EmptyState title="No price history yet">Prices appear once the warehouse holds sessions for {name}.</EmptyState>
        )}
        {/* The saved layouts are what the chart starts from (`useLayouts` reads and saves them), so it waits until they are known. */}
        {history.data && history.data.bars.length > 0 && layoutStatus !== 'loading' && (
          <ChartWorkspace
            key={name}
            symbol={name}
            bars={history.data.bars}
            nifty={nifty.data?.bars}
            onVisibleRange={setRange}
            renderTable={renderTable}
          />
        )}
      </div>
      {stacked && (
        <div className={styles.sections}>
          {details}
          <section className={styles.news} aria-labelledby="stock-news">
            <h2 id="stock-news" className={styles.newsTitle}>
              News
            </h2>
            {news}
          </section>
        </div>
      )}
    </div>
  );
}
