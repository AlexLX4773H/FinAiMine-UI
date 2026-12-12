import type { DateRange, NewsQuery } from './contract';
import { AuthError, NotFoundError, UnavailableError } from './errors';
import type { DataSource } from './types';

/** How the API's own 404 for an unknown symbol or code begins (contract, "404s"). */
const NOT_TRACKED = "FinAiMine doesn't track";

type Param = string | number | string[] | undefined;

/**
 * Builds `?a=1&b=2` in the order given. Undefined, empty and empty-list params are omitted.
 * A list joins its individually encoded items with a literal comma, as the news `symbols` param expects.
 */
function query(params: [string, Param][]): string {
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
async function readDetail(res: Response): Promise<string | null> {
  try {
    const body: unknown = await res.json();
    const detail = (body as { detail?: unknown } | null)?.detail;
    return typeof detail === 'string' ? detail : null;
  } catch {
    return null;
  }
}

export function createHttpSource(baseUrl: string, fetchFn: typeof fetch = fetch): DataSource {
  const root = baseUrl.replace(/\/+$/, '');

  async function get<T>(path: string): Promise<T> {
    let res: Response;
    try {
      res = await fetchFn(`${root}${path}`, { credentials: 'include', headers: { Accept: 'application/json' } });
    } catch (cause) {
      throw new UnavailableError(undefined, null, cause);
    }
    if (res.status === 401) throw new AuthError();
    if (res.status === 404) {
      // Only the API's own "not tracked" 404 means NotFound. FastAPI's unmatched-route 404 is {"detail":"Not Found"}
      // and a proxy or a wrong base URL has no detail at all: those are routing problems, not an unknown symbol.
      const detail = await readDetail(res);
      if (detail !== null && detail.startsWith(NOT_TRACKED)) throw new NotFoundError(detail);
      throw new UnavailableError(undefined, 404);
    }
    if (!res.ok) throw new UnavailableError(undefined, res.status);
    try {
      return (await res.json()) as T;
    } catch (cause) {
      throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status, cause);
    }
  }

  const id = encodeURIComponent;

  return {
    me: () => get('/api/me'),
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
  };
}
