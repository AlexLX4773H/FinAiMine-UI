import { FileUp } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCountry } from '../app/country/CountryContext';
import { useServiceStatus } from '../app/services/serviceStatus';
import button from '../components/button.module.css';
import { EmptyState } from '../components/EmptyState';
import { PanelError } from '../components/PanelError';
import { Skeleton } from '../components/Skeleton';
import type { TrackingRequest } from '../data/contract';
import { ActionError } from '../data/errors';
import { useRequestTracking, useTrackingRequests, useTrackingSearch } from '../data/queries';
import { HoldingsUpload } from '../features/holdings-upload/HoldingsUpload';
import { fullDate, newsTime } from '../lib/format';
import { useDebouncedValue } from '../lib/useDebouncedValue';
import styles from './Tracking.module.css';

const MISSING = '\u2014';
const SEARCH_DEBOUNCE_MS = 250;

function formatTimestamp(value: string | null | undefined, timeZone: string, timeLabel: string): string {
  if (!value) return MISSING;
  const withTime = newsTime(value, timeZone, timeLabel);
  if (withTime !== MISSING) return withTime;
  return fullDate(value);
}

function textOrMissing(value: string | null | undefined): string {
  return value && value.trim() !== '' ? value : MISSING;
}

function trackingStatus(item: TrackingRequest): { label: string; searchLabel: string; className: string } {
  if (item.configured) return { label: 'Configured', searchLabel: 'Configured', className: styles.configured };
  if (item.review_status === 'rejected') {
    return { label: 'Rejected', searchLabel: 'Rejected', className: styles.rejected };
  }
  if (item.review_status === 'on_hold') {
    return { label: 'On hold', searchLabel: 'On hold', className: styles.onHold };
  }
  return { label: 'Pending', searchLabel: 'Requested', className: styles.pending };
}

/** Search instruments and request tracking through Data's authenticated tracking API. */
export default function Tracking() {
  const country = useCountry();
  const { dataUnavailable } = useServiceStatus();
  const [params, setParams] = useSearchParams();
  const initialQuery = params.get('q') ?? '';
  const [draft, setDraft] = useState(initialQuery);
  const debounced = useDebouncedValue(draft.trim(), SEARCH_DEBOUNCE_MS);
  const [activeQuery, setActiveQuery] = useState(initialQuery.trim());
  const [announcement, setAnnouncement] = useState('');
  const [requestError, setRequestError] = useState<string | null>(null);
  const [pendingSymbol, setPendingSymbol] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const searchHeadingId = useId();
  const requestsHeadingId = useId();
  const searchInputId = useId();

  useEffect(() => {
    setActiveQuery(debounced);
  }, [debounced]);

  const requestsQuery = useTrackingRequests(!dataUnavailable);
  const searchQuery = useTrackingSearch(activeQuery, !dataUnavailable);
  const requestMutation = useRequestTracking();

  const requestsBySymbol = useMemo(() => {
    const map = new Map<string, TrackingRequest>();
    for (const item of requestsQuery.data ?? []) {
      map.set(item.symbol.toUpperCase(), item);
    }
    return map;
  }, [requestsQuery.data]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (dataUnavailable) return;
    const trimmed = draft.trim();
    setActiveQuery(trimmed);
    if (trimmed) setParams({ q: trimmed }, { replace: true });
    else setParams({}, { replace: true });
    if (trimmed === activeQuery && trimmed !== '') {
      void searchQuery.refetch();
    }
  };

  const onRequest = (symbol: string) => {
    if (dataUnavailable || requestMutation.isPending) return;
    setRequestError(null);
    setAnnouncement('');
    setPendingSymbol(symbol);
    requestMutation.mutate(symbol, {
      onSuccess: (saved) => {
        setPendingSymbol(null);
        setAnnouncement(
          saved.configured
            ? `${saved.symbol} is already configured for tracking.`
            : saved.review_status === 'rejected'
              ? `${saved.symbol} request was rejected.`
              : saved.review_status === 'on_hold'
                ? `${saved.symbol} request is on hold.`
                : `Requested tracking for ${saved.symbol}.`,
        );
      },
      onError: (error) => {
        setPendingSymbol(null);
        if (error instanceof ActionError) {
          setRequestError(error.message);
        } else {
          setRequestError("Couldn't submit tracking request right now. Try again in a moment.");
        }
      },
    });
  };

  const requests = requestsQuery.data ?? [];
  const results = searchQuery.data ?? [];

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Tracking</h1>
          <p className={styles.subtitle}>
            {country.hasPortfolio
              ? "Search symbols and request additions to FinAiMine's tracked universe, or upload a file to request many at once."
              : "Search symbols and request additions to FinAiMine's tracked universe."}
          </p>
        </div>
        {/* Files are matched against Indian holdings only. */}
        {country.hasPortfolio && (
          <button type="button" className={button.tool} disabled={dataUnavailable} onClick={() => setUploading(true)}>
            <FileUp size={16} strokeWidth={1.5} aria-hidden="true" />
            Upload a file
          </button>
        )}
        {uploading && <HoldingsUpload mode="tracking" onClose={() => setUploading(false)} />}
      </header>

      <section className={styles.section} aria-labelledby={searchHeadingId}>
        <div className={styles.sectionHead}>
          <h2 id={searchHeadingId} className={styles.sectionTitle}>
            Search symbols
          </h2>
        </div>
        <form className={styles.form} onSubmit={onSubmit}>
          <label htmlFor={searchInputId} className={styles.srOnly}>
            Search by symbol or company name
          </label>
          <input
            id={searchInputId}
            type="search"
            className={styles.input}
            value={draft}
            disabled={dataUnavailable}
            placeholder={`Search symbol or company name (e.g. ${country.trackingExample})`}
            autoComplete="off"
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className={styles.button} disabled={dataUnavailable || draft.trim() === ''}>
            Search
          </button>
        </form>

        {requestError && (
          <p className={styles.errorText} role="alert">
            {requestError}
          </p>
        )}
        <p className={styles.srOnly} role="status" aria-live="polite">
          {announcement}
        </p>

        {dataUnavailable && searchQuery.data === undefined ? (
          <EmptyState>Tracking search is unavailable while Data is unreachable.</EmptyState>
        ) : activeQuery === '' ? (
          <p className={styles.hint}>Enter a symbol or company name to search available instruments.</p>
        ) : searchQuery.isError ? (
          <PanelError error={searchQuery.error} onRetry={() => void searchQuery.refetch()} />
        ) : searchQuery.isPending ? (
          <div className={styles.skeleton} aria-hidden="true">
            <Skeleton height={36} />
            <Skeleton height={36} />
            <Skeleton height={36} />
          </div>
        ) : results.length === 0 ? (
          <EmptyState>{`No symbols found matching "${activeQuery}".`}</EmptyState>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Symbol</th>
                  <th scope="col">Name</th>
                  <th scope="col">Exchange</th>
                  <th scope="col">Type</th>
                  <th scope="col" className={styles.actionCol}>
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {results.map((item) => {
                  const existing = requestsBySymbol.get(item.symbol.toUpperCase());
                  const busy = pendingSymbol === item.symbol && requestMutation.isPending;
                  return (
                    <tr key={`${item.exchange}:${item.symbol}`}>
                      <td className={styles.symbol}>{item.symbol}</td>
                      <td>{textOrMissing(item.name)}</td>
                      <td className={styles.dim}>{textOrMissing(item.exchange)}</td>
                      <td className={styles.dim}>{textOrMissing(item.type)}</td>
                      <td className={styles.actionCol}>
                        {existing ? (
                          (() => {
                            const status = trackingStatus(existing);
                            return <span className={`${styles.badge} ${status.className}`}>{status.searchLabel}</span>;
                          })()
                        ) : (
                          <button
                            type="button"
                            className={styles.requestButton}
                            disabled={dataUnavailable || requestMutation.isPending}
                            onClick={() => onRequest(item.symbol)}
                          >
                            {busy ? 'Requesting\u2026' : 'Request'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={styles.section} aria-labelledby={requestsHeadingId}>
        <div className={styles.sectionHead}>
          <div className={styles.headGroup}>
            <h2 id={requestsHeadingId} className={styles.sectionTitle}>
              Requested symbols
            </h2>
            {!dataUnavailable && !requestsQuery.isPending && !requestsQuery.isError && (
              <span className={styles.count}>
                {`${requests.length} ${requests.length === 1 ? 'request' : 'requests'}`}
              </span>
            )}
          </div>
          <button
            type="button"
            className={styles.secondaryButton}
            disabled={dataUnavailable || requestsQuery.isFetching}
            onClick={() => void requestsQuery.refetch()}
          >
            {requestsQuery.isFetching ? 'Refreshing\u2026' : 'Refresh'}
          </button>
        </div>

        {dataUnavailable && requestsQuery.data === undefined ? (
          <EmptyState>Tracking requests are unavailable while Data is unreachable.</EmptyState>
        ) : requestsQuery.isError ? (
          <PanelError error={requestsQuery.error} onRetry={() => void requestsQuery.refetch()} />
        ) : requestsQuery.isPending ? (
          <div className={styles.skeleton} aria-hidden="true">
            <Skeleton height={36} />
            <Skeleton height={36} />
          </div>
        ) : requests.length === 0 ? (
          <EmptyState>No tracking requests yet. Search above to request a symbol.</EmptyState>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Symbol</th>
                  <th scope="col">Name</th>
                  <th scope="col">Exchange</th>
                  <th scope="col">Type</th>
                  <th scope="col">Requested</th>
                  <th scope="col">Status</th>
                  <th scope="col">Configured</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((item) => {
                  const status = trackingStatus(item);
                  const showReviewedAt = !item.configured && item.review_status && item.reviewed_at;
                  return (
                    <tr key={item.symbol}>
                      <td className={styles.symbol}>{item.symbol}</td>
                      <td>{textOrMissing(item.name)}</td>
                      <td className={styles.dim}>{textOrMissing(item.exchange)}</td>
                      <td className={styles.dim}>{textOrMissing(item.type)}</td>
                      <td className={styles.tabular}>{formatTimestamp(item.requested_at, country.timeZone, country.timeLabel)}</td>
                      <td>
                        <div className={styles.statusCell}>
                          <span className={`${styles.badge} ${status.className}`}>{status.label}</span>
                          {showReviewedAt && (
                            <span className={styles.statusMeta}>{formatTimestamp(item.reviewed_at, country.timeZone, country.timeLabel)}</span>
                          )}
                        </div>
                      </td>
                      <td className={styles.tabular}>{formatTimestamp(item.configured_at, country.timeZone, country.timeLabel)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
