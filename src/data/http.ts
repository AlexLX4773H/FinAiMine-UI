import type {
  AccessRequest,
  AccessRequestRole,
  AccessRequestStatus,
  DateRange,
  NewsQuery,
  OkResponse,
  Profile,
  Role,
  TrackingCandidate,
  TrackingRequest,
} from './contract';
import { AccountChangedError, ActionError, AuthError, BusyError, NotFoundError, UnavailableError } from './errors';
import { getActiveUiUser, normaliseMe, type RawMe } from './session';
import type { DataSource } from './types';

/** How the API's own 404 for an unknown symbol or code begins (contract, "404s"). */
const NOT_TRACKED = "FinAiMine doesn't track";
const X_REQUESTED_WITH_HEADER = 'FinAiMine';
export const UI_SESSION_SCOPE_HEADER = 'X-FinAiMine-Session-Scope';
export const EXPECTED_USER_HEADER = 'X-FinAiMine-Expected-User';

const ROLES: readonly Role[] = ['viewer', 'reader', 'writer', 'contributor', 'admin'];
const ACCESS_REQUEST_ROLES: readonly AccessRequestRole[] = ['reader', 'writer', 'contributor'];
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
