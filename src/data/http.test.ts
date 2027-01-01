import { describe, expect, it, vi } from 'vitest';
import { fetchUiSignupEnabled } from '../app/auth/uiAuth';
import { urlOf } from '../test/urlOf';
import { AccountChangedError, ActionError, AuthError, DataLoadingError, NotFoundError, UnavailableError } from './errors';
import {
  createHttpSource,
  EXPECTED_ACCOUNT_HEADER,
  EXPECTED_USER_HEADER,
  parseRetryAfterMs,
  UI_SESSION_SCOPE_HEADER,
  UPDATE_DATA_MESSAGE,
} from './http';
import { normaliseMe, resolveWorkspaceLinks } from './session';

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
      ['/api/stocks/RELIANCE/scores', (s) => s.stockScores('RELIANCE')],
      ['/api/index/nifty50/history?from=2026-01-01&to=2026-02-01', (s) => s.indexHistory({ from: '2026-01-01', to: '2026-02-01' })],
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

  it('calls stockScores with market=us for US and maps missing-stock 404 vs older-server 404', async () => {
    const body = {
      symbol: 'AAPL',
      source: 'gold_piotroski_scores,gold_magic_formula_ranks',
      piotroski: [],
      magic: { reason: 'no_data', points: [] },
    };
    const usFn = stub(json(body));
    await expect(createHttpSource(BASE, usFn, 'us').stockScores('AAPL')).resolves.toEqual(body);
    expect(calledUrl(usFn)).toBe(`${BASE}/api/stocks/AAPL/scores?market=us`);

    const notTracked = await createHttpSource(BASE, stub(json({ detail: "FinAiMine doesn't track NOPE." }, 404)))
      .stockScores('NOPE')
      .catch((e: unknown) => e);
    expect(notTracked).toBeInstanceOf(NotFoundError);

    const oldServer = await createHttpSource(BASE, stub(json({ detail: 'Not Found' }, 404)))
      .stockScores('AAPL')
      .catch((e: unknown) => e);
    expect(oldServer).toBeInstanceOf(UnavailableError);
    expect((oldServer as UnavailableError).status).toBe(404);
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
    await expect(createHttpSource(BASE, searchFn).trackingSearch(' tata power ', 'alice', 'acc-1')).resolves.toEqual([candidate]);
    expect(calledUrl(searchFn)).toBe(`${BASE}/api/tracking/search?q=tata%20power`);
    expect(searchFn.mock.calls[0][1]?.credentials).toBe('include');
    const searchHeaders = new Headers(searchFn.mock.calls[0][1]?.headers);
    expect(searchHeaders.get(EXPECTED_USER_HEADER)).toBe('alice');
    expect(searchHeaders.get(EXPECTED_ACCOUNT_HEADER)).toBe('acc-1');

    const listFn = stub(json([reqObj]));
    await expect(createHttpSource(BASE, listFn).trackingRequests('alice', 'acc-1')).resolves.toEqual([reqObj]);
    expect(calledUrl(listFn)).toBe(`${BASE}/api/tracking/requests`);
    expect(listFn.mock.calls[0][1]?.credentials).toBe('include');
    const listHeaders = new Headers(listFn.mock.calls[0][1]?.headers);
    expect(listHeaders.get(EXPECTED_USER_HEADER)).toBe('alice');
    expect(listHeaders.get(EXPECTED_ACCOUNT_HEADER)).toBe('acc-1');

    const postFn = stub(json(reqObj, 201));
    await expect(createHttpSource(BASE, postFn).requestTracking('TATAPOWER', 'alice', 'acc-1')).resolves.toEqual(reqObj);
    expect(calledUrl(postFn)).toBe(`${BASE}/api/tracking/requests`);
    const init = postFn.mock.calls[0][1];
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('include');
    expect(init?.body).toBe(JSON.stringify({ symbol: 'TATAPOWER' }));
    const headers = init?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['X-Requested-With']).toBe('FinAiMine');
    expect(headers[EXPECTED_USER_HEADER]).toBe('alice');
    expect(headers[EXPECTED_ACCOUNT_HEADER]).toBe('acc-1');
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

  it('preserves workspace_url across repeated normaliseMe calls and fails closed on invalid values', () => {
    const cases: { input: Parameters<typeof normaliseMe>[0]; expectedUrl: string | null | undefined }[] = [
      { input: { username: 'a', role: 'reader', predictions: true }, expectedUrl: undefined },
      { input: { username: 'a', role: 'reader', predictions: true, workspace_url: null }, expectedUrl: null },
      { input: { username: 'a', role: 'reader', predictions: true, workspace_url: '/workspace/' }, expectedUrl: '/workspace/' },
      { input: { username: 'a', role: 'reader', predictions: true, workspace_url: '/' }, expectedUrl: '/' },
      {
        input: { username: 'a', role: 'contributor', predictions: true, workspace_url: 'https://data.example.com/' },
        expectedUrl: 'https://data.example.com/',
      },
      { input: { username: 'a', role: 'contributor', predictions: true, workspace_url: 'http://data.example.com/' }, expectedUrl: null },
      { input: { username: 'a', role: 'contributor', predictions: true, workspace_url: 'https://data.example.com' }, expectedUrl: null },
      { input: { username: 'a', role: 'contributor', predictions: true, workspace_url: 'https://data.example.com:443/' }, expectedUrl: null },
      { input: { username: 'a', role: 'contributor', predictions: true, workspace_url: 'https://data.example.com/extra' }, expectedUrl: null },
      { input: { username: 'a', role: 'contributor', predictions: true, workspace_url: 'https://user:pass@data.example.com/' }, expectedUrl: null },
      { input: { username: 'a', role: 'contributor', predictions: true, workspace_url: 'https://data.example.com/?x=1' }, expectedUrl: null },
      { input: { username: 'a', role: 'contributor', predictions: true, workspace_url: 'https://data.example.com/#top' }, expectedUrl: null },
      { input: { username: 'a', role: 'contributor', predictions: true, workspace_url: 'https://Data.Example.com/' }, expectedUrl: null },
      { input: { username: 'a', role: 'contributor', predictions: true, workspace_url: 'javascript:alert(1)' }, expectedUrl: null },
      { input: { username: 'a', role: 'contributor', predictions: true, workspace_url: '' }, expectedUrl: null },
      { input: { username: 'a', role: 'contributor', predictions: true, workspace_url: 42 }, expectedUrl: null },
    ];
    for (const { input, expectedUrl } of cases) {
      const once = normaliseMe(input);
      const twice = normaliseMe(once);
      expect(once.workspace_url).toBe(expectedUrl);
      expect(twice).toEqual(once);
      if (expectedUrl === undefined) {
        expect('workspace_url' in once).toBe(false);
        expect('workspace_url' in twice).toBe(false);
      }
    }
  });

  it('resolves workspace and wiki links through resolveWorkspaceLinks', () => {
    expect(resolveWorkspaceLinks(null, '')).toEqual({ homeUrl: null, wikiOrigin: null });
    expect(
      resolveWorkspaceLinks({ username: 'v', role: 'viewer', predictions: false, workspace_url: 'https://data.example.com/' }, ''),
    ).toEqual({ homeUrl: null, wikiOrigin: null });
    expect(
      resolveWorkspaceLinks({ username: 'r', role: 'reader', predictions: true, workspace_url: null }, 'http://localhost:8090'),
    ).toEqual({ homeUrl: null, wikiOrigin: null });
    expect(
      resolveWorkspaceLinks({ username: 'r', role: 'reader', predictions: true }, ''),
    ).toEqual({ homeUrl: '/workspace/', wikiOrigin: '' });
    expect(
      resolveWorkspaceLinks({ username: 'r', role: 'reader', predictions: true }, 'http://localhost:8090'),
    ).toEqual({ homeUrl: 'http://localhost:8090/', wikiOrigin: 'http://localhost:8090' });
    expect(
      resolveWorkspaceLinks({ username: 'r', role: 'reader', predictions: true, workspace_url: '/workspace/' }, ''),
    ).toEqual({ homeUrl: '/workspace/', wikiOrigin: '' });
    expect(
      resolveWorkspaceLinks({ username: 'r', role: 'reader', predictions: true, workspace_url: '/' }, 'http://localhost:8090'),
    ).toEqual({ homeUrl: 'http://localhost:8090/', wikiOrigin: 'http://localhost:8090' });
    expect(
      resolveWorkspaceLinks(
        { username: 'c', role: 'contributor', predictions: true, workspace_url: 'https://data.example.com/' },
        '',
      ),
    ).toEqual({ homeUrl: 'https://data.example.com/', wikiOrigin: 'https://data.example.com' });
    expect(
      resolveWorkspaceLinks(
        { username: 'c', role: 'contributor', predictions: true, workspace_url: 'http://evil.example/' },
        'http://localhost:8090',
      ),
    ).toEqual({ homeUrl: null, wikiOrigin: null });
  });

  it('calls profile and account write endpoints with required UI scope, expected user, Requested-With, and JSON', async () => {
    const profileBody = {
      username: 'alice',
      role: 'viewer',
      email: 'alice@example.com',
      access_request: {
        id: '7',
        requested_role: 'reader',
        reason: 'Need SQL',
        status: 'pending',
        created_at: '2026-12-24T10:00:00Z',
      },
    };
    const profileFn = stub(json(profileBody));
    await expect(createHttpSource(BASE, profileFn).profile('alice')).resolves.toEqual(profileBody);
    expect(calledUrl(profileFn)).toBe(`${BASE}/api/me/profile`);
    const profileHeaders = new Headers(profileFn.mock.calls[0][1]?.headers);
    expect(profileFn.mock.calls[0][1]?.credentials).toBe('include');
    expect(profileFn.mock.calls[0][1]?.cache).toBe('no-store');
    expect(profileHeaders.get(UI_SESSION_SCOPE_HEADER)).toBe('ui');
    expect(profileHeaders.get(EXPECTED_USER_HEADER)).toBe('alice');

    const emailFn = stub(json({ ok: true }));
    await expect(createHttpSource(BASE, emailFn).updateEmail({ email: 'a@example.com' }, 'alice')).resolves.toEqual({
      ok: true,
    });
    expect(calledUrl(emailFn)).toBe(`${BASE}/api/me/email`);
    expect(emailFn.mock.calls[0][1]?.method).toBe('PUT');
    expect(emailFn.mock.calls[0][1]?.body).toBe(JSON.stringify({ email: 'a@example.com' }));
    const emailHeaders = new Headers(emailFn.mock.calls[0][1]?.headers);
    expect(emailHeaders.get('Content-Type')).toBe('application/json');
    expect(emailHeaders.get('X-Requested-With')).toBe('FinAiMine');
    expect(emailHeaders.get(UI_SESSION_SCOPE_HEADER)).toBe('ui');
    expect(emailHeaders.get(EXPECTED_USER_HEADER)).toBe('alice');

    const pwFn = stub(json({ ok: true }));
    await expect(
      createHttpSource(BASE, pwFn).changePassword(
        { current: ' old pass 123 ', new: ' new pass 1234 ', confirm: ' new pass 1234 ' },
        'alice',
      ),
    ).resolves.toEqual({ ok: true });
    expect(calledUrl(pwFn)).toBe(`${BASE}/api/me/password`);
    expect(pwFn.mock.calls[0][1]?.method).toBe('POST');
    expect(pwFn.mock.calls[0][1]?.body).toBe(
      JSON.stringify({ current: ' old pass 123 ', new: ' new pass 1234 ', confirm: ' new pass 1234 ' }),
    );

    const reqFn = stub(json({ ok: true }));
    await expect(
      createHttpSource(BASE, reqFn).createAccessRequest({ requested_role: 'reader', reason: 'Research' }, 'alice'),
    ).resolves.toEqual({ ok: true });
    expect(calledUrl(reqFn)).toBe(`${BASE}/api/me/access-requests`);
    expect(reqFn.mock.calls[0][1]?.method).toBe('POST');

    const withdrawFn = stub(json({ ok: true }));
    await expect(createHttpSource(BASE, withdrawFn).withdrawAccessRequest('7', 'alice')).resolves.toEqual({ ok: true });
    expect(calledUrl(withdrawFn)).toBe(`${BASE}/api/me/access-requests/7/withdraw`);
    expect(withdrawFn.mock.calls[0][1]?.method).toBe('POST');
    expect(withdrawFn.mock.calls[0][1]?.body).toBe('{}');
  });

  it('maps account errors cleanly including 401, 412, readDetail domain errors, and malformed responses', async () => {
    await expect(createHttpSource(BASE, stub(json({ detail: 'login required' }, 401))).profile('alice')).rejects.toBeInstanceOf(
      AuthError,
    );
    await expect(
      createHttpSource(BASE, stub(json({ detail: 'Account changed in another tab.' }, 412))).profile('alice'),
    ).rejects.toBeInstanceOf(AccountChangedError);
    await expect(
      createHttpSource(BASE, stub(json({ detail: 'Account changed in another tab.' }, 412))).updateEmail(
        { email: '' },
        'alice',
      ),
    ).rejects.toBeInstanceOf(AccountChangedError);

    const domainCases: [number, string][] = [
      [400, 'Enter a valid email address.'],
      [403, 'The admin account is managed outside the dashboard.'],
      [409, 'Withdraw your request before changing email.'],
      [413, 'Request too large.'],
      [415, 'Send JSON.'],
      [422, 'Invalid request.'],
      [429, 'Too many attempts. Try again in a few minutes.'],
    ];
    for (const [status, detail] of domainCases) {
      const error = await createHttpSource(BASE, stub(json({ detail }, status)))
        .updateEmail({ email: 'bad' }, 'alice')
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ActionError);
      expect((error as ActionError).status).toBe(status);
      expect((error as ActionError).message).toBe(detail);
    }

    await expect(createHttpSource(BASE, stub(json({ ok: false }, 200))).updateEmail({ email: '' }, 'alice')).rejects.toBeInstanceOf(
      UnavailableError,
    );
    await expect(createHttpSource(BASE, stub(json({ username: 'alice' }, 200))).profile('alice')).rejects.toBeInstanceOf(
      UnavailableError,
    );
  });

  it('fetchUiSignupEnabled fetches anonymously and fails hidden on error or malformed payloads', async () => {
    const enabledFn = stub(json({ enabled: true }));
    await expect(fetchUiSignupEnabled(BASE, enabledFn)).resolves.toBe(true);
    expect(calledUrl(enabledFn)).toBe(`${BASE}/ui/signup-enabled`);
    expect(enabledFn.mock.calls[0][1]?.credentials).toBe('omit');
    expect(enabledFn.mock.calls[0][1]?.cache).toBe('no-store');

    await expect(fetchUiSignupEnabled(BASE, stub(json({ enabled: false })))).resolves.toBe(false);
    await expect(fetchUiSignupEnabled(BASE, stub(json({ enabled: 'yes' })))).resolves.toBe(false);
    await expect(fetchUiSignupEnabled(BASE, stub(json({ detail: 'Not Found' }, 404)))).resolves.toBe(false);
    await expect(fetchUiSignupEnabled(BASE, stub(json({}, 500)))).resolves.toBe(false);
    await expect(
      fetchUiSignupEnabled(
        BASE,
        stub(async () => {
          throw new TypeError('offline');
        }),
      ),
    ).resolves.toBe(false);
  });

  it('calls the portfolio endpoints with the UI scope, expected user, expected account, and writes as marked JSON', async () => {
    const saved = json({ id: 'a1', name: 'Kite', version: 1, holdings: 1, updated_at: '2026-12-09T10:00:00Z' });
    const rows = [{ row: 1, symbol: 'TCS' }];
    const holdings = [{ key: 'EQ:TCS', quantity: '4', cost: null }];
    const cases: Array<[Response, (s: ReturnType<typeof createHttpSource>) => Promise<unknown>, string, unknown]> = [
      [json({ portfolios: [], max_portfolios: 10 }), (s) => s.portfolios('alice', 'acc-1'), '/api/me/portfolios', undefined],
      [json({ holdings: [] }), (s) => s.portfolio('all', 'alice', 'acc-1'), '/api/me/portfolios/all', undefined],
      [json({ rows: [] }), (s) => s.matchHoldings(rows as never, 'alice', 'acc-1'), '/api/me/holdings/match', { rows }],
      [json({ results: [] }), (s) => s.trackHoldings(['EQ:TCS'], 'alice', 'acc-1'), '/api/me/holdings/track', { keys: ['EQ:TCS'] }],
      [saved.clone(), (s) => s.createPortfolio('Kite', holdings as never, 'alice', 'acc-1'), '/api/me/portfolios', { name: 'Kite', holdings }],
      [saved.clone(), (s) => s.replaceHoldings('a1', 1, holdings as never, 'alice', 'acc-1'), '/api/me/portfolios/a1/holdings', { version: 1, holdings }],
      [json({ ok: true }), (s) => s.renamePortfolio('a1', 1, 'Main', 'alice', 'acc-1'), '/api/me/portfolios/a1/rename', { version: 1, name: 'Main' }],
      [json({ ok: true }), (s) => s.deletePortfolio('a1', 2, 'alice', 'acc-1'), '/api/me/portfolios/a1/delete', { version: 2 }],
    ];
    for (const [answer, call, path, body] of cases) {
      const fn = stub(answer);
      await call(createHttpSource(BASE, fn));
      expect(calledUrl(fn)).toBe(`${BASE}${path}`);
      const init = fn.mock.calls[0][1] as RequestInit;
      const headers = new Headers(init.headers);
      expect(init.method).toBe(body === undefined ? 'GET' : 'POST');
      expect(init.cache).toBe('no-store');
      expect(headers.get(UI_SESSION_SCOPE_HEADER)).toBe('ui');
      expect(headers.get('X-Requested-With')).toBe(body === undefined ? null : 'FinAiMine');
      expect(headers.get(EXPECTED_USER_HEADER)).toBe('alice');
      expect(headers.get(EXPECTED_ACCOUNT_HEADER)).toBe('acc-1');
      expect(init.body === undefined ? undefined : JSON.parse(init.body as string)).toEqual(body);
    }

    const unused = stub(json({}));
    await expect(createHttpSource(BASE, unused).createPortfolio('Kite', [], '', 'acc-1')).rejects.toBeInstanceOf(AccountChangedError);
    await expect(createHttpSource(BASE, unused).portfolios('alice', undefined)).rejects.toMatchObject({ message: UPDATE_DATA_MESSAGE });
    expect(unused).not.toHaveBeenCalled();
  });

  it("shows Data's own sentence when a portfolio is refused, and tells a missing one from a Data without portfolios", async () => {
    const refused = (status: number, detail: string) =>
      createHttpSource(BASE, stub(json({ detail }, status)))
        .portfolio('a1', 'alice', 'acc-1')
        .catch((e: unknown) => e);
    const conflict = await refused(409, 'This portfolio changed in another tab. Open it again.');
    expect(conflict).toBeInstanceOf(ActionError);
    expect((conflict as ActionError).status).toBe(409);
    expect((conflict as ActionError).message).toBe('This portfolio changed in another tab. Open it again.');
    expect(await refused(404, "This portfolio doesn't exist.")).toBeInstanceOf(NotFoundError);
    expect(await refused(404, 'Not Found')).toBeInstanceOf(UnavailableError);
    expect(await refused(401, 'login required')).toBeInstanceOf(AuthError);
  });

  it('calls shareholding and financial-performance endpoints with no scope parameter', async () => {
    const sh = stub(json({ symbol: 'SWIGGY', source: 'silver_shareholding', quarters: [] }));
    await createHttpSource(BASE, sh).stockShareholding('SWIGGY', 12);
    expect(calledUrl(sh)).toBe(`${BASE}/api/stocks/SWIGGY/shareholding?limit=12`);

    const fp = stub(json({ symbol: 'SWIGGY', source: 'silver_financial_results', scope: 'consolidated', quarters: [], years: [] }));
    await createHttpSource(BASE, fp).stockFinancialPerformance('SWIGGY');
    expect(calledUrl(fp)).toBe(`${BASE}/api/stocks/SWIGGY/financial-performance`);
    expect(calledUrl(fp)).not.toContain('scope=');
  });

  it('registers calculator HTTP methods on DataSource', async () => {
    const s = stub(json({ schemes: [] }));
    await createHttpSource(BASE, s).calculatorSearch('Axis', 10);
    expect(calledUrl(s)).toBe(`${BASE}/api/funds/calculator/search?q=Axis&limit=10`);

    const n = stub(json({ schemes: [] }));
    await createHttpSource(BASE, n).calculatorNav({ codes: ['120503'], start: '2025-01-01', end: '2025-12-31' });
    expect(calledUrl(n)).toBe(`${BASE}/api/funds/calculator/nav`);
    expect((n.mock.calls[0][1] as RequestInit).method).toBe('POST');
  });

  it('accepts reader_plus in profile role and pending access_request', async () => {
    const profileBody = {
      username: 'pat',
      role: 'reader_plus',
      email: 'pat@example.com',
      access_request: {
        id: '9',
        requested_role: 'reader_plus',
        reason: 'Want US stocks',
        status: 'pending',
        created_at: '2027-01-01T10:00:00Z',
      },
    };
    const profileFn = stub(json(profileBody));
    await expect(createHttpSource(BASE, profileFn).profile('pat')).resolves.toEqual(profileBody);
  });

  it('maps 503 with code data_loading to DataLoadingError with Retry-After and country, leaving other 503s unchanged', async () => {
    const loadingRes = (detail: string, retryAfter?: string) =>
      new Response(JSON.stringify({ detail, code: 'data_loading' }), {
        status: 503,
        headers: {
          'Content-Type': 'application/json',
          ...(retryAfter !== undefined ? { 'Retry-After': retryAfter } : {}),
        },
      });

    const usErr = await createHttpSource(BASE, stub(loadingRes('United States data is loading.', '5')), 'us')
      .overview()
      .catch((e: unknown) => e);
    expect(usErr).toBeInstanceOf(DataLoadingError);
    expect(usErr).not.toBeInstanceOf(UnavailableError);
    expect((usErr as DataLoadingError).retryAfterMs).toBe(5000);
    expect((usErr as DataLoadingError).country).toBe('us');
    expect((usErr as DataLoadingError).detail).toBe('United States data is loading.');

    const inErr = await createHttpSource(BASE, stub(loadingRes('India data is loading.', '7')), 'in')
      .funds()
      .catch((e: unknown) => e);
    expect(inErr).toBeInstanceOf(DataLoadingError);
    expect((inErr as DataLoadingError).retryAfterMs).toBe(7000);
    expect((inErr as DataLoadingError).country).toBe('in');

    // Portfolio endpoints also surface DataLoadingError instead of ActionError.
    const portErr = await createHttpSource(BASE, stub(loadingRes('India data is loading.', '5')), 'in')
      .portfolios('alice', 'acc-1')
      .catch((e: unknown) => e);
    expect(portErr).toBeInstanceOf(DataLoadingError);

    // Other 503 on portfolio stays ActionError.
    const instErr = await createHttpSource(
      BASE,
      stub(json({ detail: "The instrument lists aren't loaded yet." }, 503)),
      'in',
    )
      .portfolios('alice', 'acc-1')
      .catch((e: unknown) => e);
    expect(instErr).toBeInstanceOf(ActionError);
    expect((instErr as ActionError).status).toBe(503);

    // Other 503 on regular endpoints stays UnavailableError.
    const other503 = await createHttpSource(BASE, stub(json({ detail: 'maint', code: 'other' }, 503)), 'us')
      .stocks()
      .catch((e: unknown) => e);
    expect(other503).toBeInstanceOf(UnavailableError);
    expect((other503 as UnavailableError).status).toBe(503);

    const html503 = await createHttpSource(BASE, stub(new Response('<html>503</html>', { status: 503 })), 'us')
      .search('AA')
      .catch((e: unknown) => e);
    expect(html503).toBeInstanceOf(UnavailableError);
  });

  it('parses Retry-After header seconds with safe bounds and fallback', () => {
    expect(parseRetryAfterMs('5')).toBe(5000);
    expect(parseRetryAfterMs('12')).toBe(12_000);
    expect(parseRetryAfterMs('0')).toBe(0);
    expect(parseRetryAfterMs('999')).toBe(60_000);
    expect(parseRetryAfterMs(null)).toBe(5000);
    expect(parseRetryAfterMs('not-a-number')).toBe(5000);
    expect(parseRetryAfterMs('-3')).toBe(5000);
  });
});
