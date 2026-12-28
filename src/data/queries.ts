import { MutationCache, QueryCache, QueryClient, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AccessRequestBody,
  EmailUpdateBody,
  HoldingInput,
  MatchQuery,
  Me,
  NewsQuery,
  PredictionHorizonId,
  TrackingRequest,
} from './contract';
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

export const useStockShareholding = (symbol: string, limit = 20, enabled = true) =>
  useQuery({
    queryKey: ['stock', symbol.toUpperCase(), 'shareholding', limit],
    queryFn: () => dataSource.stockShareholding(symbol, limit),
    enabled: enabled && Boolean(symbol),
  });

export const useStockFinancialPerformance = (symbol: string, enabled = true) =>
  useQuery({
    queryKey: ['stock', symbol.toUpperCase(), 'financial-performance'],
    queryFn: () => dataSource.stockFinancialPerformance(symbol),
    enabled: enabled && Boolean(symbol),
  });

export const usePredictionsBoard = (enabled = true) =>
  useQuery({
    queryKey: ['predictions', 'board'],
    queryFn: () => dataSource.predictionsBoard(),
    enabled,
  });

export const usePredictionsLatest = (model: string | undefined, horizon: PredictionHorizonId, enabled = true) =>
  useQuery({
    queryKey: ['predictions', 'latest', model ?? '', horizon],
    queryFn: () => dataSource.predictionsLatest({ model, horizon }),
    enabled: enabled && Boolean(model),
  });

export const usePredictionsStock = (
  symbol: string | undefined,
  model: string | undefined,
  horizon: PredictionHorizonId,
  enabled = true,
) =>
  useQuery({
    queryKey: ['predictions', 'stock', (symbol ?? '').toUpperCase(), model ?? '', horizon],
    queryFn: () => dataSource.predictionsStock(symbol ?? '', { model, horizon }),
    enabled: enabled && Boolean(symbol) && Boolean(model),
  });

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

export const useTrackingSearch = (q: string, enabled = true) => {
  const me = useMe().data;
  return useQuery({
    queryKey: ['tracking', 'search', me?.account_id ?? me?.username ?? '', q.trim()],
    queryFn: () => dataSource.trackingSearch(q.trim(), me?.username, me?.account_id),
    enabled: enabled && q.trim() !== '',
  });
};

export const useTrackingRequests = (enabled = true) => {
  const me = useMe().data;
  return useQuery({
    queryKey: ['tracking', 'requests', me?.account_id ?? me?.username ?? ''],
    queryFn: () => dataSource.trackingRequests(me?.username, me?.account_id),
    enabled,
  });
};

export function useRequestTracking() {
  const client = useQueryClient();
  const me = useMe().data;
  return useMutation({
    mutationFn: (symbol: string) => dataSource.requestTracking(symbol, me?.username, me?.account_id),
    onSuccess: (saved) => {
      const current = client.getQueryData<Me>(['me']);
      const scope = me?.account_id ?? me?.username ?? '';
      if (current && me && (current.username !== me.username || (current.account_id ?? '') !== (me.account_id ?? ''))) return;
      client.setQueryData<TrackingRequest[]>(['tracking', 'requests', scope], (prev) => {
        if (!prev) return [saved];
        const key = saved.symbol.toUpperCase();
        const exists = prev.some((item) => item.symbol.toUpperCase() === key);
        if (exists) return prev.map((item) => (item.symbol.toUpperCase() === key ? saved : item));
        return [saved, ...prev];
      });
      void client.invalidateQueries({ queryKey: ['tracking', 'requests', scope] });
    },
  });
}

/** The id that adds every portfolio up. */
export const ALL_PORTFOLIOS = 'all';

/** One person's own data: the permanent account_id is in the key and both identity headers are in the request. */
export function usePortfolios() {
  const me = useMe().data;
  const username = me?.username;
  const accountId = me?.account_id;
  return useQuery({
    queryKey: ['portfolios', accountId],
    queryFn: () => dataSource.portfolios(username ?? '', accountId),
    enabled: Boolean(username) && Boolean(accountId),
  });
}

export function usePortfolio(id: string | null) {
  const me = useMe().data;
  const username = me?.username;
  const accountId = me?.account_id;
  return useQuery({
    queryKey: ['portfolio', id, accountId],
    queryFn: () => dataSource.portfolio(id ?? ALL_PORTFOLIOS, username ?? '', accountId),
    enabled: id !== null && Boolean(username) && Boolean(accountId),
  });
}

/** Portfolios changed, or what they show did: both reads are asked again, scoped to the account_id that started the write. */
function usePortfoliosChanged() {
  const client = useQueryClient();
  return async (expectedAccountId: string, deletedId?: string) => {
    const active = client.getQueryData<Me>(['me'])?.account_id;
    if (active && active !== expectedAccountId) return;
    await client.invalidateQueries({ queryKey: ['portfolios', expectedAccountId] });
    void client.invalidateQueries({ queryKey: ['portfolio'], predicate: (q) => q.queryKey[2] === expectedAccountId && q.queryKey[1] !== deletedId });
  };
}

export interface ExpectedIdentity {
  expectedUser: string;
  expectedAccountId: string;
}

export const useMatchHoldings = () =>
  useMutation({
    retry: false,
    mutationFn: ({ rows, expectedUser, expectedAccountId }: { rows: MatchQuery[] } & ExpectedIdentity) =>
      dataSource.matchHoldings(rows, expectedUser, expectedAccountId),
  });

export function useTrackHoldings() {
  const client = useQueryClient();
  const changed = usePortfoliosChanged();
  return useMutation({
    retry: false,
    mutationFn: ({ keys, expectedUser, expectedAccountId }: { keys: string[] } & ExpectedIdentity) =>
      dataSource.trackHoldings(keys, expectedUser, expectedAccountId),
    onSuccess: (_results, { expectedAccountId }) => {
      const active = client.getQueryData<Me>(['me'])?.account_id;
      if (active && active !== expectedAccountId) return;
      void client.invalidateQueries({ queryKey: ['tracking', 'requests'] });
      void changed(expectedAccountId);
    },
  });
}

export interface SavePortfolio extends ExpectedIdentity {
  /** The portfolio to replace, or null for a new one. */
  replace: { id: string; version: number } | null;
  name: string;
  holdings: HoldingInput[];
}

export function useSavePortfolio() {
  const changed = usePortfoliosChanged();
  return useMutation({
    retry: false,
    mutationFn: ({ replace, name, holdings, expectedUser, expectedAccountId }: SavePortfolio) =>
      replace
        ? dataSource.replaceHoldings(replace.id, replace.version, holdings, expectedUser, expectedAccountId)
        : dataSource.createPortfolio(name, holdings, expectedUser, expectedAccountId),
    onSuccess: (_saved, { expectedAccountId }) => changed(expectedAccountId),
  });
}

export function useRenamePortfolio() {
  const changed = usePortfoliosChanged();
  return useMutation({
    retry: false,
    mutationFn: ({ id, version, name, expectedUser, expectedAccountId }: { id: string; version: number; name: string } & ExpectedIdentity) =>
      dataSource.renamePortfolio(id, version, name, expectedUser, expectedAccountId),
    onSuccess: (_data, { expectedAccountId }) => changed(expectedAccountId),
  });
}

export function useDeletePortfolio() {
  const changed = usePortfoliosChanged();
  return useMutation({
    retry: false,
    mutationFn: ({ id, version, expectedUser, expectedAccountId }: { id: string; version: number } & ExpectedIdentity) =>
      dataSource.deletePortfolio(id, version, expectedUser, expectedAccountId),
    // The page can still have the deleted one open at this point, and asking for it again would only fail.
    onSuccess: (_data, { id, expectedAccountId }) => changed(expectedAccountId, id),
  });
}
