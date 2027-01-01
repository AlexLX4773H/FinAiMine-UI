import { MutationCache, QueryCache, QueryClient, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCountry } from '../app/country/CountryContext';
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
import { getDataLoadingTracker } from './dataLoading';
import {
  AccountChangedError,
  ActionError,
  AuthError,
  DataLoadingError,
  NotFoundError,
  UsAccessDeniedError,
} from './errors';
import { canSeeUs, captureSession, normaliseMe, reportAccountChanged, reportSessionExpired, reportUsAccessDenied } from './session';
import { dataSource, useDataSource } from './source';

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

export function retryDelay(failureCount: number, error: unknown): number {
  if (error instanceof DataLoadingError) return error.retryAfterMs;
  return Math.min(1000 * 2 ** failureCount, 30_000);
}

export const queryDefaults = {
  queries: { staleTime: STALE_TIME_MS, retry: shouldRetry, retryDelay },
};

/**
 * Any query or mutation refused with 401 means the session has ended, wherever it was asked. (The user's own query is
 * the gate's to read.)
 */
export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    defaultOptions: {
      queries: {
        ...queryDefaults.queries,
        retry: (failureCount, error) => {
          if (error instanceof DataLoadingError) {
            return getDataLoadingTracker(client).shouldRetry(error);
          }
          return shouldRetry(failureCount, error);
        },
        retryDelay,
      },
    },
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (error instanceof AuthError && query.queryKey[0] !== 'me') reportSessionExpired(client);
        else if (error instanceof AccountChangedError) reportAccountChanged(client);
        else if (error instanceof UsAccessDeniedError) reportUsAccessDenied(client);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        if (error instanceof AuthError) reportSessionExpired(client);
        else if (error instanceof AccountChangedError) reportAccountChanged(client);
        else if (error instanceof UsAccessDeniedError) reportUsAccessDenied(client);
      },
    }),
  });
  getDataLoadingTracker(client);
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

function useMarketQueryScope() {
  const country = useCountry();
  const source = useDataSource();
  const me = useMe().data;
  const allowed = country.id !== 'us' || canSeeUs(me);
  return { country, source, me, allowed };
}

// Only the top bar polls. Panels share its cache and hidden tabs pause automatically.
export function useOverview(refresh = false, enabled = true) {
  const { country, source, allowed } = useMarketQueryScope();
  const active = enabled && allowed;
  return useQuery({
    queryKey: [country.id, 'overview'],
    queryFn: () => source.overview(),
    enabled: active,
    refetchInterval: refresh && active ? STALE_TIME_MS : false,
  });
}

export function useStocks() {
  const { country, source, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'stocks'],
    queryFn: () => source.stocks(),
    enabled: allowed,
  });
}

export function useStock(symbol: string) {
  const { country, source, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'stock', symbol.toUpperCase()],
    queryFn: () => source.stock(symbol),
    enabled: allowed,
  });
}

export function useStockHistory(symbol: string) {
  const { country, source, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'stock', symbol.toUpperCase(), 'history'],
    queryFn: () => source.stockHistory(symbol),
    enabled: allowed,
  });
}

export function useStockShareholding(symbol: string, limit = 20, enabled = true) {
  const { country, source, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'stock', symbol.toUpperCase(), 'shareholding', limit],
    queryFn: () => source.stockShareholding(symbol, limit),
    enabled: allowed && enabled && Boolean(symbol),
  });
}

export function useStockFinancialPerformance(symbol: string, enabled = true) {
  const { country, source, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'stock', symbol.toUpperCase(), 'financial-performance'],
    queryFn: () => source.stockFinancialPerformance(symbol),
    enabled: allowed && enabled && Boolean(symbol),
  });
}

export function useStockScores(symbol: string, enabled = true) {
  const { country, source, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'stock', symbol.toUpperCase(), 'scores'],
    queryFn: () => source.stockScores(symbol),
    enabled: allowed && enabled && Boolean(symbol),
  });
}

export function usePredictionsBoard(enabled = true) {
  const { country, source, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'predictions', 'board'],
    queryFn: () => source.predictionsBoard(),
    enabled: allowed && enabled,
  });
}

export function usePredictionsLatest(model: string | undefined, horizon: PredictionHorizonId, enabled = true) {
  const { country, source, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'predictions', 'latest', model ?? '', horizon],
    queryFn: () => source.predictionsLatest({ model, horizon }),
    enabled: allowed && enabled && Boolean(model),
  });
}

export function usePredictionsStock(
  symbol: string | undefined,
  model: string | undefined,
  horizon: PredictionHorizonId,
  enabled = true,
) {
  const { country, source, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'predictions', 'stock', (symbol ?? '').toUpperCase(), model ?? '', horizon],
    queryFn: () => source.predictionsStock(symbol ?? '', { model, horizon }),
    enabled: allowed && enabled && Boolean(symbol) && Boolean(model),
  });
}

export function useIndexHistory() {
  const { country, source, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'index', country.indexId, 'history'],
    queryFn: () => source.indexHistory(),
    enabled: allowed,
  });
}

export const useFunds = (enabled = true) =>
  useQuery({ queryKey: ['funds'], queryFn: () => dataSource.funds(), enabled });

export const useFund = (code: string) =>
  useQuery({ queryKey: ['fund', code], queryFn: () => dataSource.fund(code) });

export const useFundNav = (code: string) =>
  useQuery({ queryKey: ['fund', code, 'nav'], queryFn: () => dataSource.fundNav(code) });

/** `enabled: false` holds the read back, for a page that cannot yet say what to ask for. */
export function useNewsInfinite(q: NewsQuery, options: { enabled?: boolean } = {}) {
  const { country, source, allowed } = useMarketQueryScope();
  return useInfiniteQuery({
    enabled: allowed && (options.enabled ?? true),
    queryKey: [country.id, 'news', q],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => source.news({ ...q, cursor: pageParam }),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

export function useSearch(q: string) {
  const { country, source, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'search', q.trim()],
    queryFn: () => source.search(q.trim()),
    enabled: allowed && q.trim() !== '',
  });
}

export function useTrackingSearch(q: string, enabled = true) {
  const { country, source, me, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'tracking', 'search', me?.account_id ?? me?.username ?? '', q.trim()],
    queryFn: () => source.trackingSearch(q.trim(), me?.username, me?.account_id),
    enabled: allowed && enabled && q.trim() !== '',
  });
}

export function useTrackingRequests(enabled = true) {
  const { country, source, me, allowed } = useMarketQueryScope();
  return useQuery({
    queryKey: [country.id, 'tracking', 'requests', me?.account_id ?? me?.username ?? ''],
    queryFn: () => source.trackingRequests(me?.username, me?.account_id),
    enabled: allowed && enabled,
  });
}

export function useRequestTracking() {
  const client = useQueryClient();
  const { country, source, me } = useMarketQueryScope();
  return useMutation({
    mutationKey: [country.id, 'tracking', 'request'],
    onMutate: () => captureSession(client, country.id),
    mutationFn: (symbol: string) => source.requestTracking(symbol, me?.username, me?.account_id),
    onSuccess: (saved, _, currentSession) => {
      if (!currentSession()) return;
      const current = client.getQueryData<Me>(['me']);
      const scope = me?.account_id ?? me?.username ?? '';
      if (country.id === 'us' && !canSeeUs(current)) return;
      if (current && me && (current.username !== me.username || (current.account_id ?? '') !== (me.account_id ?? ''))) return;
      client.setQueryData<TrackingRequest[]>([country.id, 'tracking', 'requests', scope], (prev) => {
        if (!prev) return [saved];
        const key = saved.symbol.toUpperCase();
        const exists = prev.some((item) => item.symbol.toUpperCase() === key);
        if (exists) return prev.map((item) => (item.symbol.toUpperCase() === key ? saved : item));
        return [saved, ...prev];
      });
      void client.invalidateQueries({ queryKey: [country.id, 'tracking', 'requests', scope] });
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
      void client.invalidateQueries({ queryKey: ['in', 'tracking', 'requests'] });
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
