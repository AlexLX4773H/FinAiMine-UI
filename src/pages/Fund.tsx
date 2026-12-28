import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useBand } from '../app/layout/bands';
import { useDockSlot } from '../app/layout/DockContext';
import { usePalette } from '../app/palette/PaletteContext';
import button from '../components/button.module.css';
import { EmptyState } from '../components/EmptyState';
import { PanelError } from '../components/PanelError';
import { Skeleton } from '../components/Skeleton';
import { NotFoundError } from '../data/errors';
import { useFund, useFundNav, useNiftyHistory } from '../data/queries';
import { ChartWorkspace, type TableView } from '../features/chart/ChartWorkspace';
import type { VisibleRange } from '../features/chart/engine';
import { NIFTY_REFERENCE } from '../features/funds/copy';
import { FundDetails, type NavHistory } from '../features/funds/FundDetails';
import { FundHeader, FundHeaderSkeleton } from '../features/funds/FundHeader';
import { navBars } from '../features/funds/navBars';
import { useRecordRecent } from '../features/search/useRecordRecent';
import { ChartTable } from '../features/stock/ChartTable';
import { usePref } from '../lib/prefs/usePref';
import styles from './Fund.module.css';

/** The fund page: its header, the NAV chart with the Nifty 50 beside it, and Details in the dock (under the chart on a phone). */
export default function Fund() {
  const { code = '' } = useParams();
  const fund = useFund(code);
  const navQuery = useFundNav(code);
  const nifty = useNiftyHistory();
  const [, , layoutStatus] = usePref('layouts');
  const palette = usePalette();
  const stacked = useBand() === 'mobile';

  // What the chart shows now, which the worst fall measures. A new fund starts with nothing reported.
  const [range, setRange] = useState<VisibleRange | null>(null);
  useEffect(() => setRange(null), [code]);

  // The palette's Recent list: a fund that opened is one that exists.
  useRecordRecent('fund', fund.data?.fund.code ?? '');

  const unknown = fund.error instanceof NotFoundError || navQuery.error instanceof NotFoundError;
  // The search opens by itself for a fund that is not tracked, once for each.
  const openPalette = palette.open;
  useEffect(() => {
    if (unknown) openPalette();
  }, [unknown, code, openPalette]);

  const name = fund.data?.fund.name ?? code;
  const points = navQuery.data?.points;
  // The same array while the NAVs are the same: a background refetch with identical figures hands the chart nothing new.
  const bars = useMemo(() => (points ? navBars(points) : []), [points]);

  const { isError: navFailed, error: navError, dataUpdatedAt: navUpdatedAt, refetch: refetchNav } = navQuery;
  const navHistory = useMemo<NavHistory>(() => {
    if (points) return { status: 'success', points };
    if (navFailed) return { status: 'error', error: navError, onRetry: () => void refetchNav(), dataUpdatedAt: navUpdatedAt };
    return { status: 'pending' };
  }, [points, navFailed, navError, navUpdatedAt, refetchNav]);

  const refetchFund = fund.refetch;
  const details = useMemo(() => {
    if (fund.data) return <FundDetails detail={fund.data} nav={navHistory} range={range} />;
    // The header says this failure; the details do not say it again.
    if (fund.isError) return <PanelError quiet error={fund.error} onRetry={() => void refetchFund()} dataUpdatedAt={fund.dataUpdatedAt} />;
    return (
      <div className={styles.loading} aria-hidden="true">
        <Skeleton height={168} />
        <Skeleton height={96} />
        <Skeleton height={96} />
      </div>
    );
  }, [fund.data, fund.isError, fund.error, fund.dataUpdatedAt, refetchFund, navHistory, range]);

  // One function for as long as the name is the same, so the table (which only draws again for a change) is not drawn for each render of the page.
  const renderTable = useCallback(
    ({ bars: shown, interval, columns, cell }: TableView) => <ChartTable nav symbol={name} interval={interval} bars={shown} columns={columns} cell={cell} />,
    [name],
  );

  // On a phone there is no dock: the sections go under the chart instead.
  useDockSlot(stacked || unknown ? {} : { details, defaultTab: 'details' });

  if (unknown) {
    return (
      <div className={styles.page}>
        <div className={styles.unknown}>
          <h1 className={styles.title}>{code}</h1>
          <EmptyState
            title={`FinAiMine doesn't track ${code}. It tracks the Nifty 50.`}
            action={
              <button type="button" className={styles.search} onClick={() => palette.open()}>
                Search for a fund
              </button>
            }
          >
            Pick one of its funds to open its chart.
          </EmptyState>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page} data-page data-stacked={stacked ? 'true' : undefined}>
      {fund.data ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
          <div style={{ minWidth: 0, flex: '1 1 240px' }}>
            <FundHeader fund={fund.data.fund} />
          </div>
          <Link
            to={`/funds/calculator?code=${encodeURIComponent(fund.data.fund.code)}`}
            className={button.tool}
            style={{ textDecoration: 'none', flexShrink: 0 }}
          >
            Open in calculator
          </Link>
        </div>
      ) : (
        <div className={styles.headerLoading}>
          {fund.isError ? (
            <>
              <h1 className={styles.title}>{code}</h1>
              <PanelError error={fund.error} onRetry={() => void fund.refetch()} dataUpdatedAt={fund.dataUpdatedAt} />
            </>
          ) : (
            <FundHeaderSkeleton code={code} />
          )}
        </div>
      )}
      <div className={styles.chart}>
        {(navQuery.isPending || layoutStatus === 'loading') && !navQuery.isError && <Skeleton height="100%" />}
        {navQuery.isError && <PanelError quiet={fund.isError} error={navQuery.error} onRetry={() => void navQuery.refetch()} dataUpdatedAt={navQuery.dataUpdatedAt} />}
        {navQuery.data && navQuery.data.points.length === 0 && (
          <EmptyState title="No NAV history yet">NAVs appear once the warehouse holds them for {name}.</EmptyState>
        )}
        {/* The saved layouts are what the chart starts from (`useLayouts` reads and saves them), so it waits until they are known. */}
        {navQuery.data && navQuery.data.points.length > 0 && layoutStatus !== 'loading' && (
          <ChartWorkspace
            key={code}
            kind="fund"
            symbol={code}
            label={name}
            niftyLabel={NIFTY_REFERENCE}
            bars={bars}
            nifty={nifty.data?.bars}
            onVisibleRange={setRange}
            renderTable={renderTable}
          />
        )}
      </div>
      {stacked && <div className={styles.sections}>{details}</div>}
    </div>
  );
}
