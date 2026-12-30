import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import type { IntradaySessions, StockIntraday } from '../../data/contract';
import { NotFoundError, UnavailableError } from '../../data/errors';
import { useMe } from '../../data/queries';
import { canSeeUs } from '../../data/session';
import { useDataSource } from '../../data/source';
import { ERROR_RETRY_MS, nextPollDelayMs } from './intraday';

export interface IntradayState {
  data: StockIntraday | undefined;
  isPending: boolean;
  isError: boolean;
  olderServer: boolean;
  noData: boolean;
  retryAtMs: number | null;
  refetch: () => void;
}

const isOlderServerError = (error: unknown): boolean =>
  (error instanceof UnavailableError && error.status === 404) ||
  (error instanceof NotFoundError && !error.message.startsWith("FinAiMine doesn't track"));

/**
 * Fetches intraday bars only while enabled and `sessions !== null`. Schedules at most one timer
 * from the server's `next_refresh_at` (>= 30s ahead; null stops polling), pauses when the tab is
 * hidden, refetches once on return only if overdue, and backs off to 60s on errors.
 */
export function useIntraday(symbol: string, sessions: IntradaySessions | null, enabled: boolean): IntradayState {
  const country = useCountry();
  const source = useDataSource();
  const me = useMe().data;
  const allowed = country.id !== 'us' || canSeeUs(me);
  const active = allowed && enabled && sessions !== null;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextRefreshRef = useRef<number | null>(null);
  const [retryAtMs, setRetryAtMs] = useState<number | null>(null);

  const query = useQuery<StockIntraday>({
    queryKey: [country.id, 'stock', symbol.toUpperCase(), 'intraday', sessions],
    queryFn: () => source.stockIntraday(symbol, sessions as IntradaySessions),
    enabled: active,
    retry: false,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // Keep fetched intraday data fresh while its own `next_refresh_at` is still in the future,
    // so switching 1D / 2D / 1W back and forth does not refetch data that is still current.
    staleTime: (q) => {
      const data = q.state.data;
      if (!data?.next_refresh_at) return data ? Infinity : 0;
      const target = Date.parse(data.next_refresh_at);
      if (!Number.isFinite(target)) return Infinity;
      return Math.max(0, target - q.state.dataUpdatedAt);
    },
  });

  const olderServer = query.isError && isOlderServerError(query.error);
  const { data, isError, isFetching, refetch, dataUpdatedAt, errorUpdatedAt } = query;
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
    clearTimer();

    if (!active || olderServer) {
      nextRefreshRef.current = null;
      setRetryAtMs(null);
      return clearTimer;
    }

    const now = Date.now();
    const delay = nextPollDelayMs(data, isError, now);
    if (delay === null) {
      nextRefreshRef.current = null;
      setRetryAtMs(null);
      return clearTimer;
    }

    const targetMs = isError ? now + ERROR_RETRY_MS : now + delay;
    nextRefreshRef.current = targetMs;
    setRetryAtMs(isError ? targetMs : null);

    const schedule = () => {
      clearTimer();
      if (document.hidden || nextRefreshRef.current === null) return;
      const remaining = Math.max(0, nextRefreshRef.current - Date.now());
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (!document.hidden) void refetchRef.current();
      }, remaining);
    };

    if (!document.hidden && !isFetching) schedule();

    const onVisibility = () => {
      if (document.hidden) {
        clearTimer();
        return;
      }
      const due = nextRefreshRef.current;
      if (due === null) return;
      if (Date.now() >= due) {
        void refetchRef.current();
      } else {
        schedule();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimer();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, olderServer, data, isError, isFetching, dataUpdatedAt, errorUpdatedAt]);

  return {
    data,
    isPending: active && query.isPending,
    isError: active && query.isError,
    olderServer,
    noData: data?.status === 'none',
    retryAtMs,
    refetch: () => void refetch(),
  };
}
