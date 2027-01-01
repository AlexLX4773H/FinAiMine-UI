import type { CountryId } from '../app/country/country';
import { createCalculatorHttpSource } from '../features/fundsCalculator/api';
import type {
  AccessRequest,
  AccessRequestRole,
  AccessRequestStatus,
  DateRange,
  MatchResponse,
  NewsQuery,
  OkResponse,
  PortfolioItem,
  PortfoliosResponse,
  Profile,
  Role,
  TrackingCandidate,
  TrackingRequest,
  TrackResult,
} from './contract';
import {
  AccountChangedError,
  ActionError,
  AuthError,
  BusyError,
  DataLoadingError,
  NotFoundError,
  UnavailableError,
  UsAccessDeniedError,
} from './errors';
import { getActiveUiAccountId, getActiveUiUser, normaliseMe, US_ACCESS_DENIED_MESSAGE, type RawMe } from './session';
import type { DataSource } from './types';

export { US_ACCESS_DENIED_MESSAGE };

/** How the API's own 404 for an unknown symbol or code begins (contract, "404s"). */
const NOT_TRACKED = "FinAiMine doesn't track";
const X_REQUESTED_WITH_HEADER = 'FinAiMine';
export const UI_SESSION_SCOPE_HEADER = 'X-FinAiMine-Session-Scope';
export const EXPECTED_USER_HEADER = 'X-FinAiMine-Expected-User';
export const EXPECTED_ACCOUNT_HEADER = 'X-FinAiMine-Expected-Account';
export const UPDATE_DATA_MESSAGE = 'Update FinAiMine-Data to use portfolios.';

const ROLES: readonly Role[] = ['viewer', 'reader', 'reader_plus', 'writer', 'contributor', 'admin'];
const ACCESS_REQUEST_ROLES: readonly AccessRequestRole[] = ['reader', 'reader_plus', 'writer', 'contributor'];
const ACCESS_REQUEST_STATUSES: readonly AccessRequestStatus[] = [
  'pending',
  'approved',
  'rejected',
  'withdrawn',
  'cancelled',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseAccessRequest(value: unknown, status: number): AccessRequest | null {
  if (value === null) return null;
  if (!isRecord(value)) throw new UnavailableError('FinAiMine sent an unreadable answer.', status);
  const { id, requested_role, reason, status: reqStatus, created_at } = value;
  if (
    typeof id !== 'string' ||
    id === '' ||
    typeof requested_role !== 'string' ||
    !(ACCESS_REQUEST_ROLES as readonly string[]).includes(requested_role) ||
    typeof reason !== 'string' ||
    typeof reqStatus !== 'string' ||
    !(ACCESS_REQUEST_STATUSES as readonly string[]).includes(reqStatus) ||
    typeof created_at !== 'string'
  ) {
    throw new UnavailableError('FinAiMine sent an unreadable answer.', status);
  }
  return {
    id,
    requested_role: requested_role as AccessRequestRole,
    reason,
    status: reqStatus as AccessRequestStatus,
    created_at,
  };
}

function parseProfile(value: unknown, status: number): Profile {
  if (!isRecord(value)) throw new UnavailableError('FinAiMine sent an unreadable answer.', status);
  const { username, role, email, access_request } = value;
  if (
    typeof username !== 'string' ||
    username === '' ||
    typeof role !== 'string' ||
    !(ROLES as readonly string[]).includes(role) ||
    (email !== null && typeof email !== 'string')
  ) {
    throw new UnavailableError('FinAiMine sent an unreadable answer.', status);
  }
  return {
    username,
    role: role as Role,
    email,
    access_request: parseAccessRequest(access_request, status),
  };
}

function accountErrorFallback(status: number): string {
  switch (status) {
    case 400:
      return 'Check your input and try again.';
    case 403:
      return "You don't have permission to make this change.";
    case 409:
      return 'Your account state changed. Refresh and try again.';
    case 413:
      return 'Request too large.';
    case 415:
      return 'Send JSON.';
    case 422:
      return 'Invalid request.';
    case 429:
      return 'Too many attempts. Try again in a few minutes.';
    default:
      return "Can't reach FinAiMine right now.";
  }
}

const ACCOUNT_ACTION_STATUSES = new Set([400, 403, 409, 413, 415, 422, 429]);

/** Refusals whose sentence is written for the person. 503 is one: the instrument lists aren't loaded yet. */
const PORTFOLIO_REFUSALS = new Set([400, 403, 404, 409, 413, 415, 422, 429, 503]);
const PORTFOLIO_GONE = "This portfolio doesn't exist.";

export function expectedUserHeaders(expectedUser?: string, expectedAccountId?: string): Record<string, string> {
  const user = expectedUser ?? getActiveUiUser();
  const accountId = expectedAccountId ?? getActiveUiAccountId();
  return {
    ...(user ? { [EXPECTED_USER_HEADER]: user } : {}),
    ...(accountId ? { [EXPECTED_ACCOUNT_HEADER]: accountId } : {}),
  };
}

export type QueryParam = string | number | string[] | undefined;

/**
 * Builds `?a=1&b=2` in the order given. Undefined, empty and empty-list params are omitted.
 * A list joins its individually encoded items with a literal comma, as the news `symbols` param expects.
 */
export function query(params: [string, QueryParam][]): string {
  const parts: string[] = [];
  for (const [key, value] of params) {
    if (value === undefined || value === '') continue;
    if (Array.isArray(value)) {
      const items = value.filter((v) => v !== '');
      if (items.length === 0) continue;
      parts.push(`${key}=${items.map(encodeURIComponent).join(',')}`);
    } else {
      parts.push(`${key}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.length === 0 ? '' : `?${parts.join('&')}`;
}

function rangeQuery(range?: DateRange): string {
  return query([
    ['from', range?.from],
    ['to', range?.to],
  ]);
}

const DEFAULT_RETRY_AFTER_MS = 5_000;
const MAX_RETRY_AFTER_MS = 60_000;
const DATA_LOADING_CODE = 'data_loading';

/** Parses a `Retry-After` header (seconds or HTTP-date) into ms, clamped safely to [0, 60_000] with a 5 s fallback. */
export function parseRetryAfterMs(header: string | null): number {
  if (!header) return DEFAULT_RETRY_AFTER_MS;
  const trimmed = header.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(MAX_RETRY_AFTER_MS, Math.round(seconds * 1000));
    }
  }
  if (/^-\d/.test(trimmed)) return DEFAULT_RETRY_AFTER_MS;
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    if (delta >= 0) return Math.min(MAX_RETRY_AFTER_MS, delta);
  }
  return DEFAULT_RETRY_AFTER_MS;
}

/** Reads an error JSON body once, returning its `detail` and `code` string fields when present. */
async function readErrorBody(res: Response): Promise<{ detail: string | null; code: string | null }> {
  try {
    const body: unknown = await res.json();
    if (!isRecord(body)) return { detail: null, code: null };
    return {
      detail: typeof body.detail === 'string' ? body.detail : null,
      code: typeof body.code === 'string' ? body.code : null,
    };
  } catch {
    return { detail: null, code: null };
  }
}

/** The string `detail` of an error body, or null when the body has none (a proxy page, a wrong base URL). */
export async function readDetail(res: Response): Promise<string | null> {
  return (await readErrorBody(res)).detail;
}

export async function sendRequest(fetchFn: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetchFn(url, { credentials: 'include', ...init });
  } catch (cause) {
    throw new UnavailableError(undefined, null, cause);
  }
}

export interface ErrorMapping {
  onNotFound?: (detail: string | null) => Error | null;
  onForbidden?: (detail: string | null) => Error | null;
  busy?: boolean;
  /** When set, HTTP 503 with `{ code: "data_loading" }` throws `DataLoadingError` tagged with this country. */
  dataLoadingCountry?: CountryId;
}

export async function assertOk(res: Response, mapping: ErrorMapping = {}): Promise<void> {
  if (res.ok) return;
  if (res.status === 401) throw new AuthError();
  if (res.status === 412) throw new AccountChangedError();
  if (res.status === 503 && mapping.dataLoadingCountry) {
    const { detail, code } = await readErrorBody(res);
    if (code === DATA_LOADING_CODE) {
      throw new DataLoadingError(detail, parseRetryAfterMs(res.headers.get('Retry-After')), mapping.dataLoadingCountry);
    }
    throw new UnavailableError(undefined, 503);
  }
  if (res.status === 403 && mapping.onForbidden) {
    const detail = await readDetail(res);
    const err = mapping.onForbidden(detail);
    if (err) throw err;
  }
  if (res.status === 404 && mapping.onNotFound) {
    const detail = await readDetail(res);
    const err = mapping.onNotFound(detail);
    if (err) throw err;
    throw new UnavailableError(undefined, 404);
  }
  if (mapping.busy && (res.status === 409 || res.status === 429)) {
    const detail = await readDetail(res);
    const fallback =
      res.status === 409 ? 'This chat is already answering.' : 'The assistant is busy. Try again in a minute.';
    throw new BusyError(detail ?? fallback, res.status);
  }
  throw new UnavailableError(undefined, res.status);
}

export async function readJson<T>(res: Response): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch (cause) {
    throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status, cause);
  }
}

export function createHttpSource(baseUrl: string, fetchFn: typeof fetch = fetch, country: CountryId = 'in'): DataSource {
  const root = baseUrl.replace(/\/+$/, '');
  const isUs = country === 'us';
  const marketParam: [string, QueryParam] = ['market', isUs ? 'us' : undefined];
  const indexSlug = isUs ? 'sp500' : 'nifty50';

  const onUsForbidden = isUs
    ? (detail: string | null) => new UsAccessDeniedError(detail ?? US_ACCESS_DENIED_MESSAGE)
    : undefined;

  const marketQuery = (params: [string, QueryParam][] = []): string => query([...params, marketParam]);
  const marketRangeQuery = (range?: DateRange): string =>
    marketQuery([
      ['from', range?.from],
      ['to', range?.to],
    ]);

  async function get<T>(path: string, allowUsForbidden = false): Promise<T> {
    const res = await sendRequest(fetchFn, `${root}${path}`, {
      headers: { Accept: 'application/json', [UI_SESSION_SCOPE_HEADER]: 'ui' },
    });
    await assertOk(res, {
      dataLoadingCountry: country,
      onForbidden: allowUsForbidden ? onUsForbidden : undefined,
      onNotFound: (detail) => (detail !== null && detail.startsWith(NOT_TRACKED) ? new NotFoundError(detail) : null),
    });
    return readJson<T>(res);
  }

  async function handlePredictionForbidden(res: Response): Promise<void> {
    if (res.status !== 403) return;
    if (isUs) {
      const detail = await readDetail(res);
      if (detail === US_ACCESS_DENIED_MESSAGE) throw new UsAccessDeniedError(detail);
    }
    throw new ActionError("You don't have permission to view predictions.", 403);
  }

  const id = encodeURIComponent;

  async function writeAccount(
    path: string,
    method: 'PUT' | 'POST',
    body: unknown,
    expectedUser: string,
  ): Promise<OkResponse> {
    const res = await sendRequest(fetchFn, `${root}${path}`, {
      method,
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Requested-With': X_REQUESTED_WITH_HEADER,
        [UI_SESSION_SCOPE_HEADER]: 'ui',
        [EXPECTED_USER_HEADER]: expectedUser,
      },
      body: JSON.stringify(body),
    });
    if (res.status === 401) throw new AuthError();
    if (res.status === 412) throw new AccountChangedError();
    if (ACCOUNT_ACTION_STATUSES.has(res.status)) {
      const detail = await readDetail(res);
      throw new ActionError(detail ?? accountErrorFallback(res.status), res.status);
    }
    await assertOk(res);
    const parsed = await readJson<unknown>(res);
    if (!isRecord(parsed) || parsed.ok !== true) {
      throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status);
    }
    return { ok: true };
  }

  /** A portfolio read or write. Both name the account they were started for, so a switched or recreated account never mixes holdings. */
  async function portfolioCall<T>(path: string, expectedUser: string, expectedAccountId: string | undefined, body?: unknown): Promise<T> {
    if (!expectedUser) throw new AccountChangedError();
    if (!expectedAccountId) throw new ActionError(UPDATE_DATA_MESSAGE, 503);
    const res = await sendRequest(fetchFn, `${root}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        [UI_SESSION_SCOPE_HEADER]: 'ui',
        [EXPECTED_USER_HEADER]: expectedUser,
        [EXPECTED_ACCOUNT_HEADER]: expectedAccountId,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'X-Requested-With': X_REQUESTED_WITH_HEADER }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 503) {
      const { detail, code } = await readErrorBody(res);
      if (code === DATA_LOADING_CODE) {
        throw new DataLoadingError(detail, parseRetryAfterMs(res.headers.get('Retry-After')), country);
      }
      if (detail !== null && detail !== 'Not Found') throw new ActionError(detail, 503);
      throw new UnavailableError(undefined, 503);
    }
    if (PORTFOLIO_REFUSALS.has(res.status)) {
      const detail = await readDetail(res);
      if (res.status === 404 && detail === PORTFOLIO_GONE) throw new NotFoundError(detail);
      // Without a sentence of its own the answer came from something else (a proxy, or a Data too old for portfolios).
      if (detail !== null && detail !== 'Not Found') throw new ActionError(detail, res.status);
    }
    await assertOk(res, { dataLoadingCountry: country });
    return readJson<T>(res);
  }

  return {
    me: async () => normaliseMe(await get<RawMe>('/api/me')),
    profile: async (expectedUser) => {
      const res = await sendRequest(fetchFn, `${root}/api/me/profile`, {
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          [UI_SESSION_SCOPE_HEADER]: 'ui',
          [EXPECTED_USER_HEADER]: expectedUser,
        },
      });
      await assertOk(res);
      return parseProfile(await readJson<unknown>(res), res.status);
    },
    updateEmail: (body, expectedUser) => writeAccount('/api/me/email', 'PUT', body, expectedUser),
    changePassword: (body, expectedUser) => writeAccount('/api/me/password', 'POST', body, expectedUser),
    createAccessRequest: (body, expectedUser) => writeAccount('/api/me/access-requests', 'POST', body, expectedUser),
    withdrawAccessRequest: (requestId, expectedUser) =>
      writeAccount(`/api/me/access-requests/${id(requestId)}/withdraw`, 'POST', {}, expectedUser),
    overview: () => get(`/api/market/overview${marketQuery()}`, true),
    stocks: () => get(`/api/stocks${marketQuery()}`, true),
    stock: (symbol) => get(`/api/stocks/${id(symbol)}${marketQuery()}`, true),
    stockHistory: (symbol, range) => get(`/api/stocks/${id(symbol)}/history${marketRangeQuery(range)}`, true),
    stockIntraday: async (symbol, sessions) => {
      const res = await sendRequest(
        fetchFn,
        `${root}/api/stocks/${id(symbol)}/intraday${marketQuery([['sessions', sessions]])}`,
        { headers: { Accept: 'application/json', [UI_SESSION_SCOPE_HEADER]: 'ui' } },
      );
      await assertOk(res, {
        dataLoadingCountry: country,
        onForbidden: onUsForbidden,
        onNotFound: (detail) => (detail !== null && detail.startsWith(NOT_TRACKED) ? new NotFoundError(detail) : null),
      });
      return readJson(res);
    },
    stockShareholding: (symbol, limit) =>
      get(`/api/stocks/${id(symbol)}/shareholding${marketQuery([['limit', limit]])}`, true),
    stockFinancialPerformance: (symbol) =>
      get(`/api/stocks/${id(symbol)}/financial-performance${marketQuery()}`, true),
    stockScores: (symbol) => get(`/api/stocks/${id(symbol)}/scores${marketQuery()}`, true),
    predictionsBoard: async () => {
      const res = await sendRequest(fetchFn, `${root}/api/predictions/board${marketQuery()}`, {
        headers: { Accept: 'application/json', [UI_SESSION_SCOPE_HEADER]: 'ui' },
      });
      await handlePredictionForbidden(res);
      await assertOk(res, { dataLoadingCountry: country });
      return readJson(res);
    },
    predictionsLatest: async ({ model, horizon }) => {
      const res = await sendRequest(
        fetchFn,
        `${root}/api/predictions/latest${marketQuery([['model', model], ['horizon', horizon]])}`,
        { headers: { Accept: 'application/json', [UI_SESSION_SCOPE_HEADER]: 'ui' } },
      );
      await handlePredictionForbidden(res);
      await assertOk(res, { dataLoadingCountry: country });
      return readJson(res);
    },
    predictionsStock: async (symbol, { model, horizon }) => {
      const res = await sendRequest(
        fetchFn,
        `${root}/api/predictions/stocks/${id(symbol)}${marketQuery([['model', model], ['horizon', horizon]])}`,
        { headers: { Accept: 'application/json', [UI_SESSION_SCOPE_HEADER]: 'ui' } },
      );
      await handlePredictionForbidden(res);
      await assertOk(res, {
        dataLoadingCountry: country,
        onNotFound: (detail) => (detail !== null && detail.startsWith(NOT_TRACKED) ? new NotFoundError(detail) : null),
      });
      return readJson(res);
    },
    indexHistory: (range) => get(`/api/index/${indexSlug}/history${rangeQuery(range)}`, true),
    funds: () => get('/api/funds'),
    fund: (code) => get(`/api/funds/${id(code)}`),
    fundNav: (code, range) => get(`/api/funds/${id(code)}/nav${rangeQuery(range)}`),
    news: (q: NewsQuery & { cursor?: string }) =>
      get(
        `/api/news${marketQuery([
          ['symbols', q.symbols],
          ['sentiment', q.sentiment],
          ['source', q.source],
          ['from', q.from],
          ['to', q.to],
          ['cursor', q.cursor],
          ['limit', q.limit],
        ])}`,
        true,
      ),
    search: (q) => get(`/api/search${marketQuery([['q', q.trim() === '' ? undefined : q]])}`, true),
    trackingSearch: async (q, expectedUser, expectedAccountId) => {
      const res = await sendRequest(fetchFn, `${root}/api/tracking/search${marketQuery([['q', q.trim()]])}`, {
        headers: { Accept: 'application/json', [UI_SESSION_SCOPE_HEADER]: 'ui', ...expectedUserHeaders(expectedUser, expectedAccountId) },
      });
      await assertOk(res, { dataLoadingCountry: country, onForbidden: onUsForbidden });
      const body = await readJson<unknown>(res);
      if (!Array.isArray(body)) throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status);
      return body as TrackingCandidate[];
    },
    trackingRequests: async (expectedUser, expectedAccountId) => {
      const res = await sendRequest(fetchFn, `${root}/api/tracking/requests${marketQuery()}`, {
        headers: { Accept: 'application/json', [UI_SESSION_SCOPE_HEADER]: 'ui', ...expectedUserHeaders(expectedUser, expectedAccountId) },
      });
      await assertOk(res, { dataLoadingCountry: country, onForbidden: onUsForbidden });
      const body = await readJson<unknown>(res);
      if (!Array.isArray(body)) throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status);
      return body as TrackingRequest[];
    },
    requestTracking: async (symbol, expectedUser, expectedAccountId) => {
      const res = await sendRequest(fetchFn, `${root}/api/tracking/requests${marketQuery()}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': X_REQUESTED_WITH_HEADER,
          [UI_SESSION_SCOPE_HEADER]: 'ui',
          ...expectedUserHeaders(expectedUser, expectedAccountId),
        },
        body: JSON.stringify({ symbol }),
      });
      if (res.status === 401) throw new AuthError();
      if (res.status === 412) throw new AccountChangedError();
      if (res.status === 403) {
        if (isUs) {
          const detail = await readDetail(res);
          if (detail === US_ACCESS_DENIED_MESSAGE) throw new UsAccessDeniedError(detail);
        }
        throw new ActionError("You don't have permission to request tracking.", 403);
      }
      if (res.status === 404) throw new ActionError("That symbol wasn't found.", 404);
      if (res.status === 409) throw new ActionError('That symbol has already been requested.', 409);
      if (res.status === 400 || res.status === 422) {
        throw new ActionError("Couldn't request that symbol. Check the ticker and try again.", res.status);
      }
      if (res.status === 429) throw new ActionError('Too many requests. Try again in a moment.', 429);
      await assertOk(res, { dataLoadingCountry: country });
      const body = await readJson<unknown>(res);
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status);
      }
      return body as TrackingRequest;
    },
    portfolios: async (expectedUser, expectedAccountId) => {
      const body = await portfolioCall<PortfoliosResponse>('/api/me/portfolios', expectedUser, expectedAccountId);
      if (!isRecord(body) || !Array.isArray(body.portfolios)) throw new UnavailableError('FinAiMine sent an unreadable answer.', 200);
      return body;
    },
    portfolio: (portfolioId, expectedUser, expectedAccountId) =>
      portfolioCall(`/api/me/portfolios/${id(portfolioId)}`, expectedUser, expectedAccountId),
    matchHoldings: (rows, expectedUser, expectedAccountId) =>
      portfolioCall<MatchResponse>('/api/me/holdings/match', expectedUser, expectedAccountId, { rows }),
    trackHoldings: async (keys, expectedUser, expectedAccountId) =>
      (await portfolioCall<{ results: TrackResult[] }>('/api/me/holdings/track', expectedUser, expectedAccountId, { keys })).results,
    createPortfolio: (name, holdings, expectedUser, expectedAccountId) =>
      portfolioCall<PortfolioItem>('/api/me/portfolios', expectedUser, expectedAccountId, { name, holdings }),
    replaceHoldings: (portfolioId, version, holdings, expectedUser, expectedAccountId) =>
      portfolioCall<PortfolioItem>(`/api/me/portfolios/${id(portfolioId)}/holdings`, expectedUser, expectedAccountId, { version, holdings }),
    renamePortfolio: async (portfolioId, version, name, expectedUser, expectedAccountId) => {
      await portfolioCall(`/api/me/portfolios/${id(portfolioId)}/rename`, expectedUser, expectedAccountId, { version, name });
    },
    deletePortfolio: async (portfolioId, version, expectedUser, expectedAccountId) => {
      await portfolioCall(`/api/me/portfolios/${id(portfolioId)}/delete`, expectedUser, expectedAccountId, { version });
    },
    ...createCalculatorHttpSource(baseUrl, fetchFn),
  };
}
