import { MutationCache, QueryCache, QueryClient, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccessRequestBody, EmailUpdateBody, NewsQuery, TrackingRequest } from './contract';
import { AccountChangedError, ActionError, AuthError, NotFoundError } from './errors';
import { normaliseMe, reportAccountChanged, reportSessionExpired } from './session';
import { dataSource } from './source';

const STALE_TIME_MS = 5 * 60 * 1000;
const MAX_RETRIES = 2;

/** No retry when the answer won't change (signed out, switched account, unknown symbol, refused write); otherwise at most 2 retries. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (
    error instanceof AuthError ||
    error instanceof AccountChangedError ||
    error instanceof NotFoundError ||
    error instanceof ActionError
  ) {
    return false;
  }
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
        else if (error instanceof AccountChangedError) reportAccountChanged(client);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        if (error instanceof AuthError) reportSessionExpired(client);
        else if (error instanceof AccountChangedError) reportAccountChanged(client);
      },
    }),
  });
  return client;
}

export const useMe = () =>
  useQuery({ queryKey: ['me'], queryFn: async () => normaliseMe(await dataSource.me()) });

export const useProfile = (username: string | undefined, enabled = true) =>
  useQuery({
    queryKey: ['profile', username ?? ''],
    queryFn: async () => {
      const expected = username ?? '';
      const data = await dataSource.profile(expected);
      if (data.username !== expected) throw new AccountChangedError();
      return data;
    },
    enabled: enabled && Boolean(username),
  });

export function useUpdateEmail() {
  const client = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: ({ body, expectedUser }: { body: EmailUpdateBody; expectedUser: string }) =>
      dataSource.updateEmail(body, expectedUser),
    onSuccess: (_data, variables) => {
      void client.invalidateQueries({ queryKey: ['profile', variables.expectedUser] });
      void client.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

export function useCreateAccessRequest() {
  const client = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: ({ body, expectedUser }: { body: AccessRequestBody; expectedUser: string }) =>
      dataSource.createAccessRequest(body, expectedUser),
    onSuccess: (_data, variables) => {
      void client.invalidateQueries({ queryKey: ['profile', variables.expectedUser] });
      void client.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

export function useWithdrawAccessRequest() {
  const client = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: ({ id, expectedUser }: { id: string; expectedUser: string }) =>
      dataSource.withdrawAccessRequest(id, expectedUser),
    onSuccess: (_data, variables) => {
      void client.invalidateQueries({ queryKey: ['profile', variables.expectedUser] });
      void client.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

// Only the top bar polls. Panels share its cache and hidden tabs pause automatically.
export const useOverview = (refresh = false, enabled = true) =>
  useQuery({
    queryKey: ['overview'],
    queryFn: () => dataSource.overview(),
    enabled,
    refetchInterval: refresh && enabled ? STALE_TIME_MS : false,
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

export const useTrackingSearch = (q: string, enabled = true) =>
  useQuery({
    queryKey: ['tracking', 'search', q.trim()],
    queryFn: () => dataSource.trackingSearch(q.trim()),
    enabled: enabled && q.trim() !== '',
  });

export const useTrackingRequests = (enabled = true) =>
  useQuery({
    queryKey: ['tracking', 'requests'],
    queryFn: () => dataSource.trackingRequests(),
    enabled,
  });

export function useRequestTracking() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (symbol: string) => dataSource.requestTracking(symbol),
    onSuccess: (saved) => {
      client.setQueryData<TrackingRequest[]>(['tracking', 'requests'], (prev) => {
        if (!prev) return [saved];
        const key = saved.symbol.toUpperCase();
        const exists = prev.some((item) => item.symbol.toUpperCase() === key);
        if (exists) return prev.map((item) => (item.symbol.toUpperCase() === key ? saved : item));
        return [saved, ...prev];
      });
      void client.invalidateQueries({ queryKey: ['tracking', 'requests'] });
    },
  });
}
