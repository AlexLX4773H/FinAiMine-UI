import { describe, expect, it, vi } from 'vitest';
import { ActionError, AuthError, NotFoundError, UnavailableError } from './errors';
import { urlOf } from '../test/urlOf';
import { createHttpSource } from './http';

const BASE = 'http://api.test';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function stub(response: Response | (() => Promise<Response>)) {
  return vi.fn<typeof fetch>(async () => (typeof response === 'function' ? response() : response));
}

function calledUrl(fn: ReturnType<typeof stub>): string {
  return urlOf(fn.mock.calls[0][0]);
}

describe('createHttpSource', () => {
  it('maps 401 to AuthError', async () => {
    const source = createHttpSource(BASE, stub(json({ detail: 'login required' }, 401)));
    await expect(source.overview()).rejects.toBeInstanceOf(AuthError);
  });

  it('maps 404 to NotFoundError with detail', async () => {
    const detail = "FinAiMine doesn't track FOO.";
    const source = createHttpSource(BASE, stub(json({ detail }, 404)));
    const error = await source.stock('FOO').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as NotFoundError).detail).toBe(detail);
  });

  it("maps FastAPI's unmatched-route 404 ({\"detail\":\"Not Found\"}) to UnavailableError, not NotFoundError", async () => {
    const source = createHttpSource(BASE, stub(json({ detail: 'Not Found' }, 404)));
    const error = await source.stock('FOO').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnavailableError);
    expect(error).not.toBeInstanceOf(NotFoundError);
    expect((error as UnavailableError).status).toBe(404);
  });

  it('maps a 404 without an API detail to UnavailableError', async () => {
    const bodies = [json({}, 404), json({ detail: ['x'] }, 404), new Response('<html>Not Found</html>', { status: 404 })];
    for (const body of bodies) {
      const source = createHttpSource(BASE, stub(body));
      const error = await source.stock('FOO').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(UnavailableError);
      expect((error as UnavailableError).status).toBe(404);
    }
  });

  it('maps network failure to UnavailableError', async () => {
    const source = createHttpSource(
      BASE,
      stub(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(source.stocks()).rejects.toBeInstanceOf(UnavailableError);
  });

  it('maps 5xx and other failures to UnavailableError carrying the status', async () => {
    for (const status of [500, 503, 429]) {
      const source = createHttpSource(BASE, stub(json({ detail: 'nope' }, status)));
      const error = await source.funds().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(UnavailableError);
      expect((error as UnavailableError).status).toBe(status);
    }
  });

  it('does not swallow an unreadable body', async () => {
    const source = createHttpSource(BASE, stub(new Response('<html>', { status: 200 })));
    await expect(source.overview()).rejects.toBeInstanceOf(UnavailableError);
  });

  it('sends credentials include', async () => {
    const fetchFn = stub(json({ username: 'a', role: 'reader', predictions: true }));
    await expect(createHttpSource(BASE, fetchFn).me()).resolves.toEqual({ username: 'a', role: 'reader', predictions: true });
    expect(calledUrl(fetchFn)).toBe(`${BASE}/api/me`);
    expect(fetchFn.mock.calls[0][1]?.credentials).toBe('include');
  });

  it('normalises Me.predictions from older Data bodies or non-bool values using role !== viewer', async () => {
    await expect(createHttpSource(BASE, stub(json({ username: 'r', role: 'reader' }))).me()).resolves.toEqual({
      username: 'r',
      role: 'reader',
      predictions: true,
    });
    await expect(createHttpSource(BASE, stub(json({ username: 'v', role: 'viewer' }))).me()).resolves.toEqual({
      username: 'v',
      role: 'viewer',
      predictions: false,
    });
    await expect(
      createHttpSource(BASE, stub(json({ username: 'v', role: 'viewer', predictions: 'yes' }))).me(),
    ).resolves.toEqual({
      username: 'v',
      role: 'viewer',
      predictions: false,
    });
    await expect(
      createHttpSource(BASE, stub(json({ username: 'r', role: 'reader', predictions: null }))).me(),
    ).resolves.toEqual({
      username: 'r',
      role: 'reader',
      predictions: true,
    });
    await expect(
      createHttpSource(BASE, stub(json({ username: 'r', role: 'reader', predictions: false }))).me(),
    ).resolves.toEqual({
      username: 'r',
      role: 'reader',
      predictions: false,
    });
    await expect(
      createHttpSource(BASE, stub(json({ username: 'v', role: 'viewer', predictions: true }))).me(),
    ).resolves.toEqual({
      username: 'v',
      role: 'viewer',
      predictions: true,
    });
  });

  it('encodes news query params', async () => {
    const fetchFn = stub(json({ items: [] }));
    await createHttpSource(BASE, fetchFn).news({ symbols: ['RELIANCE', 'INFY'], sentiment: 'bullish', limit: 30 });
    expect(calledUrl(fetchFn)).toBe(`${BASE}/api/news?symbols=RELIANCE,INFY&sentiment=bullish&limit=30`);
  });

  it('orders every news param as the contract does and omits empty ones', async () => {
    const fetchFn = stub(json({ items: [] }));
    await createHttpSource(BASE, fetchFn).news({
      symbols: ['M&M', 'BAJAJ-AUTO'],
      source: 'Sample Wire',
      from: '2026-12-01',
      to: '2026-12-09',
      cursor: 'abc=',
      limit: 10,
    });
    expect(calledUrl(fetchFn)).toBe(
      `${BASE}/api/news?symbols=M%26M,BAJAJ-AUTO&source=Sample%20Wire&from=2026-12-01&to=2026-12-09&cursor=abc%3D&limit=10`,
    );

    const bare = stub(json({ items: [] }));
    await createHttpSource(BASE, bare).news({ symbols: [], sentiment: undefined });
    expect(calledUrl(bare)).toBe(`${BASE}/api/news`);
  });

  it('encodes path params and date ranges', async () => {
    const fetchFn = stub(json({ bars: [] }));
    await createHttpSource(`${BASE}/`, fetchFn).stockHistory('M&M', { from: '2026-01-01' });
    expect(calledUrl(fetchFn)).toBe(`${BASE}/api/stocks/M%26M/history?from=2026-01-01`);
  });

  it('omits a blank search query', async () => {
    const fetchFn = stub(json({ results: [] }));
    await createHttpSource(BASE, fetchFn).search('   ');
    expect(calledUrl(fetchFn)).toBe(`${BASE}/api/search`);
  });

  it('builds the remaining endpoint paths', async () => {
    const calls: [string, (s: ReturnType<typeof createHttpSource>) => Promise<unknown>][] = [
      ['/api/market/overview', (s) => s.overview()],
      ['/api/stocks', (s) => s.stocks()],
      ['/api/stocks/RELIANCE', (s) => s.stock('RELIANCE')],
      ['/api/index/nifty50/history?from=2026-01-01&to=2026-02-01', (s) => s.niftyHistory({ from: '2026-01-01', to: '2026-02-01' })],
      ['/api/funds', (s) => s.funds()],
      ['/api/funds/120503', (s) => s.fund('120503')],
      ['/api/funds/120503/nav', (s) => s.fundNav('120503')],
      ['/api/search?q=m%26m', (s) => s.search('m&m')],
    ];
    for (const [path, call] of calls) {
      const fetchFn = stub(json({}));
      await call(createHttpSource(BASE, fetchFn));
      expect(calledUrl(fetchFn)).toBe(`${BASE}${path}`);
    }
  });

  it('calls tracking search and requests with credentials and exact query/header contract', async () => {
    const candidate = { symbol: 'TATAPOWER', name: 'Tata Power', exchange: 'NSE', type: 'EQUITY' };
    const reqObj = {
      ...candidate,
      requested_at: '2026-12-23T10:00:00+05:30',
      configured: false,
      configured_at: null,
    };

    const searchFn = stub(json([candidate]));
    await expect(createHttpSource(BASE, searchFn).trackingSearch(' tata power ')).resolves.toEqual([candidate]);
    expect(calledUrl(searchFn)).toBe(`${BASE}/api/tracking/search?q=tata%20power`);
    expect(searchFn.mock.calls[0][1]?.credentials).toBe('include');

    const listFn = stub(json([reqObj]));
    await expect(createHttpSource(BASE, listFn).trackingRequests()).resolves.toEqual([reqObj]);
    expect(calledUrl(listFn)).toBe(`${BASE}/api/tracking/requests`);
    expect(listFn.mock.calls[0][1]?.credentials).toBe('include');

    const postFn = stub(json(reqObj, 201));
    await expect(createHttpSource(BASE, postFn).requestTracking('TATAPOWER')).resolves.toEqual(reqObj);
    expect(calledUrl(postFn)).toBe(`${BASE}/api/tracking/requests`);
    const init = postFn.mock.calls[0][1];
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('include');
    expect(init?.body).toBe(JSON.stringify({ symbol: 'TATAPOWER' }));
    const headers = init?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['X-Requested-With']).toBe('FinAiMine');
  });

  it('maps tracking auth, validation, and malformed payload errors cleanly', async () => {
    await expect(
      createHttpSource(BASE, stub(json({ detail: 'login required' }, 401))).trackingRequests(),
    ).rejects.toBeInstanceOf(AuthError);
    await expect(
      createHttpSource(BASE, stub(json({ detail: 'login required' }, 401))).requestTracking('TRENT'),
    ).rejects.toBeInstanceOf(AuthError);
    await expect(
      createHttpSource(BASE, stub(json({ detail: 'forbidden' }, 403))).requestTracking('TRENT'),
    ).rejects.toBeInstanceOf(ActionError);
    await expect(
      createHttpSource(BASE, stub(json({ detail: 'bad symbol' }, 422))).requestTracking('???'),
    ).rejects.toBeInstanceOf(ActionError);
    await expect(
      createHttpSource(BASE, stub(json({ not: 'an array' }, 200))).trackingSearch('tcs'),
    ).rejects.toBeInstanceOf(UnavailableError);
    await expect(
      createHttpSource(BASE, stub(json({ not: 'an array' }, 200))).trackingRequests(),
    ).rejects.toBeInstanceOf(UnavailableError);
    await expect(
      createHttpSource(BASE, stub(json(['bad'], 200))).requestTracking('TCS'),
    ).rejects.toBeInstanceOf(UnavailableError);
  });
});
