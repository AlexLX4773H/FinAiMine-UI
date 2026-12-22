import { MutationCache, QueryCache, QueryClient, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { NewsQuery } from './contract';
import { AuthError, NotFoundError } from './errors';
import { reportSessionExpired } from './session';
import { dataSource } from './source';

const STALE_TIME_MS = 5 * 60 * 1000;
const MAX_RETRIES = 2;

/** No retry when the answer won't change (signed out, unknown symbol); otherwise at most 2 retries. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof AuthError || error instanceof NotFoundError) return false;
  return failureCount < MAX_RETRIES;
}

export const queryDefaults = {
  queries: { staleTime: STALE_TIME_MS, retry: shouldRetry },
};

/**
 * Any query or mutation refused with 401 means the session has ended, wherever it was asked. (The user's own query is
 * the gate's to read.)
 */
export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    defaultOptions: queryDefaults,
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (error instanceof AuthError && query.queryKey[0] !== 'me') reportSessionExpired(client);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        if (error instanceof AuthError) reportSessionExpired(client);
      },
    }),
  });
  return client;
}

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => dataSource.me() });

// Only the top bar polls. Panels share its cache and hidden tabs pause automatically.
export const useOverview = (refresh = false) =>
  useQuery({
    queryKey: ['overview'],
    queryFn: () => dataSource.overview(),
    refetchInterval: refresh ? STALE_TIME_MS : false,
  });

export const useStocks = () => useQuery({ queryKey: ['stocks'], queryFn: () => dataSource.stocks() });

export const useStock = (symbol: string) =>
  useQuery({ queryKey: ['stock', symbol.toUpperCase()], queryFn: () => dataSource.stock(symbol) });

export const useStockHistory = (symbol: string) =>
  useQuery({ queryKey: ['stock', symbol.toUpperCase(), 'history'], queryFn: () => dataSource.stockHistory(symbol) });

export const useNiftyHistory = () =>
  useQuery({ queryKey: ['index', 'nifty50', 'history'], queryFn: () => dataSource.niftyHistory() });

export const useFunds = () => useQuery({ queryKey: ['funds'], queryFn: () => dataSource.funds() });

export const useFund = (code: string) =>
  useQuery({ queryKey: ['fund', code], queryFn: () => dataSource.fund(code) });

export const useFundNav = (code: string) =>
  useQuery({ queryKey: ['fund', code, 'nav'], queryFn: () => dataSource.fundNav(code) });

/** `enabled: false` holds the read back, for a page that cannot yet say what to ask for. */
export const useNewsInfinite = (q: NewsQuery, options: { enabled?: boolean } = {}) =>
  useInfiniteQuery({
    enabled: options.enabled ?? true,
    queryKey: ['news', q],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => dataSource.news({ ...q, cursor: pageParam }),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });

export const useSearch = (q: string) =>
  useQuery({
    queryKey: ['search', q.trim()],
    queryFn: () => dataSource.search(q.trim()),
    enabled: q.trim() !== '',
  });
