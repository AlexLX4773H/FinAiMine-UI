import type { DateRange, NewsQuery, TrackingCandidate, TrackingRequest } from './contract';
import { AccountChangedError, ActionError, AuthError, BusyError, NotFoundError, UnavailableError } from './errors';
import { getActiveUiUser, normaliseMe, type RawMe } from './session';
import type { DataSource } from './types';

/** How the API's own 404 for an unknown symbol or code begins (contract, "404s"). */
const NOT_TRACKED = "FinAiMine doesn't track";
const X_REQUESTED_WITH_HEADER = 'FinAiMine';
export const UI_SESSION_SCOPE_HEADER = 'X-FinAiMine-Session-Scope';
export const EXPECTED_USER_HEADER = 'X-FinAiMine-Expected-User';

export function expectedUserHeaders(): Record<string, string> {
  const user = getActiveUiUser();
  return user ? { [EXPECTED_USER_HEADER]: user } : {};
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

/** The string `detail` of an error body, or null when the body has none (a proxy page, a wrong base URL). */
export async function readDetail(res: Response): Promise<string | null> {
  try {
    const body: unknown = await res.json();
    const detail = (body as { detail?: unknown } | null)?.detail;
    return typeof detail === 'string' ? detail : null;
  } catch {
    return null;
  }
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
  busy?: boolean;
}

export async function assertOk(res: Response, mapping: ErrorMapping = {}): Promise<void> {
  if (res.ok) return;
  if (res.status === 401) throw new AuthError();
  if (res.status === 412) throw new AccountChangedError();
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

export function createHttpSource(baseUrl: string, fetchFn: typeof fetch = fetch): DataSource {
  const root = baseUrl.replace(/\/+$/, '');

  async function get<T>(path: string): Promise<T> {
    const res = await sendRequest(fetchFn, `${root}${path}`, {
      headers: { Accept: 'application/json', [UI_SESSION_SCOPE_HEADER]: 'ui' },
    });
    await assertOk(res, {
      onNotFound: (detail) => (detail !== null && detail.startsWith(NOT_TRACKED) ? new NotFoundError(detail) : null),
    });
    return readJson<T>(res);
  }

  const id = encodeURIComponent;

  return {
    me: async () => normaliseMe(await get<RawMe>('/api/me')),
    overview: () => get('/api/market/overview'),
    stocks: () => get('/api/stocks'),
    stock: (symbol) => get(`/api/stocks/${id(symbol)}`),
    stockHistory: (symbol, range) => get(`/api/stocks/${id(symbol)}/history${rangeQuery(range)}`),
    niftyHistory: (range) => get(`/api/index/nifty50/history${rangeQuery(range)}`),
    funds: () => get('/api/funds'),
    fund: (code) => get(`/api/funds/${id(code)}`),
    fundNav: (code, range) => get(`/api/funds/${id(code)}/nav${rangeQuery(range)}`),
    news: (q: NewsQuery & { cursor?: string }) =>
      get(
        `/api/news${query([
          ['symbols', q.symbols],
          ['sentiment', q.sentiment],
          ['source', q.source],
          ['from', q.from],
          ['to', q.to],
          ['cursor', q.cursor],
          ['limit', q.limit],
        ])}`,
      ),
    search: (q) => get(`/api/search${query([['q', q.trim() === '' ? undefined : q]])}`),
    trackingSearch: async (q) => {
      const res = await sendRequest(fetchFn, `${root}/api/tracking/search${query([['q', q.trim()]])}`, {
        headers: { Accept: 'application/json', [UI_SESSION_SCOPE_HEADER]: 'ui' },
      });
      await assertOk(res);
      const body = await readJson<unknown>(res);
      if (!Array.isArray(body)) throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status);
      return body as TrackingCandidate[];
    },
    trackingRequests: async () => {
      const res = await sendRequest(fetchFn, `${root}/api/tracking/requests`, {
        headers: { Accept: 'application/json', [UI_SESSION_SCOPE_HEADER]: 'ui' },
      });
      await assertOk(res);
      const body = await readJson<unknown>(res);
      if (!Array.isArray(body)) throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status);
      return body as TrackingRequest[];
    },
    requestTracking: async (symbol) => {
      const res = await sendRequest(fetchFn, `${root}/api/tracking/requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': X_REQUESTED_WITH_HEADER,
          [UI_SESSION_SCOPE_HEADER]: 'ui',
          ...expectedUserHeaders(),
        },
        body: JSON.stringify({ symbol }),
      });
      if (res.status === 401) throw new AuthError();
      if (res.status === 412) throw new AccountChangedError();
      if (res.status === 403) throw new ActionError("You don't have permission to request tracking.", 403);
      if (res.status === 404) throw new ActionError("That symbol wasn't found.", 404);
      if (res.status === 409) throw new ActionError('That symbol has already been requested.', 409);
      if (res.status === 400 || res.status === 422) {
        throw new ActionError("Couldn't request that symbol. Check the ticker and try again.", res.status);
      }
      if (res.status === 429) throw new ActionError('Too many requests. Try again in a moment.', 429);
      await assertOk(res);
      const body = await readJson<unknown>(res);
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status);
      }
      return body as TrackingRequest;
    },
  };
}
