import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from '../app/auth/AuthGate';
import { CountryProvider } from '../app/country/CountryContext';
import { AppToaster } from '../app/layout/AppToaster';
import { ServiceStatusContext, type ServiceStatusValue } from '../app/services/serviceStatus';
import { useCompareData } from '../features/chart/useCompareData';
import { useIntraday } from '../features/chart/useIntraday';
import { useChatSessions, useCreateSession } from '../features/assistant/queries';
import { ChatSourceProvider } from './chat/ChatSourceContext';
import { createHttpChatSource } from './chat/http';
import { createSampleChatSource } from './chat/sample';
import { urlOf } from '../test/urlOf';
import type { Me, StockIntraday, TrackingRequest } from './contract';
import { AuthError, ActionError, UsAccessDeniedError } from './errors';
import { createHttpSource, US_ACCESS_DENIED_MESSAGE } from './http';
import {
  createQueryClient,
  useIndexHistory,
  useMe,
  useNewsInfinite,
  useOverview,
  usePredictionsBoard,
  usePredictionsLatest,
  usePredictionsStock,
  useRequestTracking,
  useSearch,
  useStock,
  useStockFinancialPerformance,
  useStockHistory,
  useStocks,
  useStockShareholding,
  useTrackingRequests,
  useTrackingSearch,
} from './queries';
import { createSampleSource } from './sample/generate';
import { dataSourceFor } from './source';
import { clearUsCaches, setActiveUiAccountId, setActiveUiUser } from './session';

const BASE = 'http://api.test';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function stub(response: Response | ((url: string, init?: RequestInit) => Response | Promise<Response>)) {
  return vi.fn<typeof fetch>(async (input, init) => {
    if (typeof response === 'function') return response(urlOf(input), init);
    return response;
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const DEFAULT_SERVICES: ServiceStatusValue = {
  data: 'reachable',
  ai: 'reachable',
  dataUnavailable: false,
  aiUnavailable: false,
  checking: false,
  retry: () => undefined,
  recheckData: () => undefined,
  recheckAi: () => undefined,
};

function makeWrapper(path: string, client: QueryClient, chat?: ReturnType<typeof createSampleChatSource>) {
  const chatSource = chat ?? createSampleChatSource();
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <ServiceStatusContext.Provider value={DEFAULT_SERVICES}>
          <MemoryRouter initialEntries={[path]}>
            <CountryProvider>
              <ChatSourceProvider source={chatSource}>
                <AppToaster />
                {children}
              </ChatSourceProvider>
            </CountryProvider>
          </MemoryRouter>
        </ServiceStatusContext.Provider>
      </QueryClientProvider>
    );
  };
}

const WRITER: Me = { username: 'alice', account_id: 'acc-1', role: 'writer', predictions: true, us_access: true };
const READER: Me = { username: 'sam', account_id: 'acc-2', role: 'reader', predictions: true, us_access: false };

describe('HTTP source per country', () => {
  it('sends no market param for India and keeps URLs byte-for-byte identical', async () => {
    const cases: Array<[string, (s: ReturnType<typeof createHttpSource>) => Promise<unknown>, unknown]> = [
      ['/api/me', (s) => s.me(), { username: 'a', role: 'writer', predictions: true, us_access: true }],
      ['/api/me/profile', (s) => s.profile('a'), { username: 'a', role: 'writer', email: null, access_request: null }],
      ['/api/market/overview', (s) => s.overview(), {}],
      ['/api/stocks', (s) => s.stocks(), {}],
      ['/api/stocks/RELIANCE', (s) => s.stock('RELIANCE'), {}],
      ['/api/stocks/RELIANCE/history?from=2026-01-01&to=2026-02-01', (s) => s.stockHistory('RELIANCE', { from: '2026-01-01', to: '2026-02-01' }), {}],
      ['/api/stocks/RELIANCE/intraday?sessions=1', (s) => s.stockIntraday('RELIANCE', 1), {}],
      ['/api/stocks/RELIANCE/shareholding?limit=20', (s) => s.stockShareholding('RELIANCE', 20), {}],
      ['/api/stocks/RELIANCE/financial-performance', (s) => s.stockFinancialPerformance('RELIANCE'), {}],
      ['/api/predictions/board', (s) => s.predictionsBoard(), {}],
      ['/api/predictions/latest?model=pooled-gb&horizon=1D', (s) => s.predictionsLatest({ model: 'pooled-gb', horizon: '1D' }), {}],
      ['/api/predictions/stocks/RELIANCE?model=pooled-gb&horizon=1D', (s) => s.predictionsStock('RELIANCE', { model: 'pooled-gb', horizon: '1D' }), {}],
      ['/api/index/nifty50/history?from=2026-01-01', (s) => s.indexHistory({ from: '2026-01-01' }), {}],
      ['/api/funds', (s) => s.funds(), {}],
      ['/api/funds/120503', (s) => s.fund('120503'), {}],
      ['/api/funds/120503/nav?from=2026-01-01', (s) => s.fundNav('120503', { from: '2026-01-01' }), {}],
      ['/api/news?symbols=RELIANCE,INFY&sentiment=bullish&limit=10', (s) => s.news({ symbols: ['RELIANCE', 'INFY'], sentiment: 'bullish', limit: 10 }), {}],
      ['/api/search?q=rel', (s) => s.search('rel'), {}],
      ['/api/tracking/search?q=tata', (s) => s.trackingSearch('tata', 'a', 'acc-1'), []],
      ['/api/tracking/requests', (s) => s.trackingRequests('a', 'acc-1'), []],
      ['/api/tracking/requests', (s) => s.requestTracking('TCS', 'a', 'acc-1'), { symbol: 'TCS' }],
      ['/api/me/portfolios', (s) => s.portfolios('a', 'acc-1'), { portfolios: [] }],
      ['/api/me/portfolios/all', (s) => s.portfolio('all', 'a', 'acc-1'), {}],
    ];

    for (const [expectedPath, call, body] of cases) {
      const fetchFn = stub(json(body));
      const source = createHttpSource(BASE, fetchFn, 'in');
      await call(source);
      const url = urlOf(fetchFn.mock.calls[0][0]);
      expect(url).toBe(`${BASE}${expectedPath}`);
      expect(url).not.toContain('market=');
    }
  });

  it('sends market=us on US market routes, uses sp500 without market, and never sends market on shared/India-only routes', async () => {
    const cases: Array<[string, (s: ReturnType<typeof createHttpSource>) => Promise<unknown>, unknown]> = [
      ['/api/market/overview?market=us', (s) => s.overview(), {}],
      ['/api/stocks?market=us', (s) => s.stocks(), {}],
      ['/api/stocks/AAPL?market=us', (s) => s.stock('AAPL'), {}],
      ['/api/stocks/BRK-B/history?from=2026-01-01&market=us', (s) => s.stockHistory('BRK-B', { from: '2026-01-01' }), {}],
      ['/api/stocks/AAPL/history?market=us', (s) => s.stockHistory('AAPL'), {}],
      ['/api/stocks/AAPL/intraday?sessions=2&market=us', (s) => s.stockIntraday('AAPL', 2), {}],
      ['/api/stocks/AAPL/shareholding?limit=5&market=us', (s) => s.stockShareholding('AAPL', 5), {}],
      ['/api/stocks/AAPL/shareholding?market=us', (s) => s.stockShareholding('AAPL'), {}],
      ['/api/stocks/AAPL/financial-performance?market=us', (s) => s.stockFinancialPerformance('AAPL'), {}],
      ['/api/predictions/board?market=us', (s) => s.predictionsBoard(), {}],
      ['/api/predictions/latest?model=pooled-gb&horizon=1W&market=us', (s) => s.predictionsLatest({ model: 'pooled-gb', horizon: '1W' }), {}],
      ['/api/predictions/stocks/AAPL?horizon=1M&market=us', (s) => s.predictionsStock('AAPL', { horizon: '1M' }), {}],
      ['/api/index/sp500/history', (s) => s.indexHistory(), {}],
      ['/api/index/sp500/history?from=2026-01-01&to=2026-02-01', (s) => s.indexHistory({ from: '2026-01-01', to: '2026-02-01' }), {}],
      ['/api/news?symbols=AAPL,MSFT&limit=20&market=us', (s) => s.news({ symbols: ['AAPL', 'MSFT'], limit: 20 }), {}],
      ['/api/news?market=us', (s) => s.news({}), {}],
      ['/api/search?q=apple&market=us', (s) => s.search('apple'), {}],
      ['/api/search?market=us', (s) => s.search('  '), {}],
      ['/api/tracking/search?q=nvidia&market=us', (s) => s.trackingSearch('nvidia', 'a', 'acc-1'), []],
      ['/api/tracking/requests?market=us', (s) => s.trackingRequests('a', 'acc-1'), []],
      ['/api/tracking/requests?market=us', (s) => s.requestTracking('NVDA', 'a', 'acc-1'), { symbol: 'NVDA' }],
      // Never send market on account, profile, funds or portfolio.
      ['/api/me', (s) => s.me(), { username: 'a', role: 'writer', predictions: true, us_access: true }],
      ['/api/me/profile', (s) => s.profile('a'), { username: 'a', role: 'writer', email: null, access_request: null }],
      ['/api/funds', (s) => s.funds(), {}],
      ['/api/funds/120503', (s) => s.fund('120503'), {}],
      ['/api/funds/120503/nav', (s) => s.fundNav('120503'), {}],
      ['/api/me/portfolios', (s) => s.portfolios('a', 'acc-1'), { portfolios: [] }],
      ['/api/me/portfolios/all', (s) => s.portfolio('all', 'a', 'acc-1'), {}],
    ];

    for (const [expectedPath, call, body] of cases) {
      const fetchFn = stub(json(body));
      const source = createHttpSource(BASE, fetchFn, 'us');
      await call(source);
      expect(urlOf(fetchFn.mock.calls[0][0])).toBe(`${BASE}${expectedPath}`);
    }
  });

  it('maps 403 on US requests to UsAccessDeniedError and preserves India 403 behavior', async () => {
    const denied = () => json({ detail: US_ACCESS_DENIED_MESSAGE }, 403);
    const us = createHttpSource(BASE, stub(denied), 'us');
    await expect(us.overview()).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(us.stocks()).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(us.stockIntraday('AAPL', 1)).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(us.indexHistory()).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(us.predictionsBoard()).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(us.trackingRequests('a', 'acc-1')).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(us.requestTracking('AAPL', 'a', 'acc-1')).rejects.toBeInstanceOf(UsAccessDeniedError);

    // Predictions permission error (not US access denied) stays a regular ActionError.
    const predDenied = createHttpSource(BASE, stub(json({ detail: 'Predictions disabled' }, 403)), 'us');
    const predErr = await predDenied.predictionsBoard().catch((e: unknown) => e);
    expect(predErr).toBeInstanceOf(ActionError);
    expect(predErr).not.toBeInstanceOf(UsAccessDeniedError);

    // India 403 never throws UsAccessDeniedError.
    const indiaPred = createHttpSource(BASE, stub(json({ detail: 'forbidden' }, 403)), 'in');
    const inPredErr = await indiaPred.predictionsBoard().catch((e: unknown) => e);
    expect(inPredErr).toBeInstanceOf(ActionError);
    expect(inPredErr).not.toBeInstanceOf(UsAccessDeniedError);
    const indiaOverview = createHttpSource(BASE, stub(json({ detail: 'forbidden' }, 403)), 'in');
    const inOvErr = await indiaOverview.overview().catch((e: unknown) => e);
    expect(inOvErr).not.toBeInstanceOf(UsAccessDeniedError);
  });

  it('sends market=us on chat list/create for US and nothing for India', async () => {
    const fetchFn = stub((url, init) => {
      if (init?.method === 'POST' && url.includes('/api/chat/sessions')) {
        return json({ id: 'c-us', title: 'New chat', market: 'us', context: null, created_at: '', updated_at: '', message_count: 0 }, 201);
      }
      return json({ sessions: [], next_cursor: null });
    });
    const chat = createHttpChatSource(BASE, fetchFn);

    await chat.listSessions();
    expect(urlOf(fetchFn.mock.calls[0][0])).toBe(`${BASE}/api/chat/sessions`);
    await chat.listSessions('cur1', 'us');
    expect(urlOf(fetchFn.mock.calls[1][0])).toBe(`${BASE}/api/chat/sessions?cursor=cur1&market=us`);

    await chat.createSession(null);
    expect(JSON.parse(fetchFn.mock.calls[2][1]?.body as string)).toEqual({ context: null });
    await chat.createSession({ kind: 'stock', symbol: 'AAPL' }, 'us');
    expect(JSON.parse(fetchFn.mock.calls[3][1]?.body as string)).toEqual({
      context: { kind: 'stock', symbol: 'AAPL' },
      market: 'us',
    });
  });

  it('dataSourceFor returns distinct sources for in and us', () => {
    expect(dataSourceFor('in')).not.toBe(dataSourceFor('us'));
    expect(dataSourceFor('in')).toBe(dataSourceFor('in'));
    expect(dataSourceFor('us')).toBe(dataSourceFor('us'));
  });
});

describe('Sample mode US world', () => {
  it('provides 20 US stocks, S&P 500, NY session times, US news, SEC derived Q4, one ownership snapshot, and no delivery', async () => {
    const us = createSampleSource(20261209, 'us');
    const stocks = await us.stocks();
    expect(stocks.stocks).toHaveLength(20);
    const symbols = stocks.stocks.map((s) => s.symbol);
    expect(symbols).toContain('AAPL');
    expect(symbols).toContain('MSFT');
    expect(symbols).toContain('BRK-B');
    for (const row of stocks.stocks) {
      expect(row.ticker).toBe(row.symbol);
      expect(row.delivery_pct).toBeNull();
      expect(row.delivery_avg_20_pct).toBeNull();
      expect(row.delivery_spike).toBe(false);
    }

    const overview = await us.overview();
    expect(overview.breadth.delivery_spikes).toBe(0);
    expect(overview.movers.delivery_spikes).toEqual([]);
    expect(overview.nifty.close).toBeGreaterThan(1000);
    expect(overview.nifty.close).toBeLessThan(15000);

    const index = await us.indexHistory();
    expect(index.bars.length).toBeGreaterThan(200);

    const intraday: StockIntraday = await us.stockIntraday('AAPL', 1);
    expect(intraday.bars.length).toBe(78); // 09:30–15:55 ET in 5-min bars
    expect(intraday.updated_at).toMatch(/-0[45]:00$/);

    const news = await us.news({});
    expect(news.items.length).toBeGreaterThan(0);
    expect(news.items[0].published_at_ist).toMatch(/-0[45]:00$/);

    const ownership = await us.stockShareholding('AAPL');
    expect('snapshots' in ownership).toBe(true);
    if ('snapshots' in ownership) {
      expect(ownership.snapshots).toHaveLength(1);
    }

    const results = await us.stockFinancialPerformance('AAPL');
    expect(results.quarters.length).toBeGreaterThan(0);
    expect(results.quarters.every((q) => q.source === 'SEC')).toBe(true);
    expect(results.quarters.some((q) => q.derived === true)).toBe(true);

    const search = await us.search('fund');
    expect(search.results.some((r) => r.kind === 'fund')).toBe(false);
    const sp = await us.search('s&p');
    expect(sp.results[0]).toMatchObject({ kind: 'index', id: 'sp500' });
  });

  it('denies US sample data to a Reader account', async () => {
    const readerUs = createSampleSource(20261209, 'us', { me: READER });
    await expect(readerUs.stocks()).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(readerUs.overview()).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(readerUs.stock('AAPL')).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(readerUs.indexHistory()).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(readerUs.search('a')).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(readerUs.trackingRequests()).rejects.toBeInstanceOf(UsAccessDeniedError);
  });

  it('keeps India sample data unchanged for the same seed', async () => {
    const inSource = createSampleSource(20261209, 'in');
    const stocks = await inSource.stocks();
    expect(stocks.stocks).toHaveLength(50);
    expect(stocks.stocks[0].ticker).toBe(`${stocks.stocks[0].symbol}.NS`);
    const sh = await inSource.stockShareholding('RELIANCE');
    expect('quarters' in sh).toBe(true);
    const index = await inSource.indexHistory();
    expect(index.bars[0].close).toBeGreaterThan(15000);
  });
});

describe('Country isolation in queries, caching and access loss', () => {
  beforeEach(() => {
    setActiveUiUser(null);
    setActiveUiAccountId(null);
    toast.dismiss();
    vi.restoreAllMocks();
  });

  it('ignores a late US answer arriving after switching to India', async () => {
    const lateUs = deferred<{ as_of: string; source: string; nifty_spark_30: []; stocks: { symbol: string }[] }>();
    const usSource = dataSourceFor('us');
    const inSource = dataSourceFor('in');
    vi.spyOn(usSource, 'stocks').mockReturnValue(lateUs.promise as never);
    vi.spyOn(inSource, 'stocks').mockResolvedValue({ as_of: '2026-12-09', source: 'in', nifty_spark_30: [], stocks: [{ symbol: 'RELIANCE' } as never] });

    const client = createQueryClient();
    client.setQueryData(['me'], WRITER);

    function Viewer() {
      const stocks = useStocks();
      const navigate = useNavigate();
      const { pathname } = useLocation();
      return (
        <div>
          <span data-testid="path">{pathname}</span>
          <span data-testid="symbols">{(stocks.data?.stocks ?? []).map((s) => s.symbol).join(',') || 'empty'}</span>
          <button type="button" onClick={() => void navigate('/stocks')}>
            Go India
          </button>
        </div>
      );
    }

    render(<Viewer />, { wrapper: makeWrapper('/us/stocks', client) });
    expect(screen.getByTestId('symbols')).toHaveTextContent('empty');

    // Switch to India before US resolves.
    await act(async () => {
      screen.getByRole('button', { name: 'Go India' }).click();
    });
    await waitFor(() => expect(screen.getByTestId('symbols')).toHaveTextContent('RELIANCE'));

    // Now the late US response resolves. It must NOT appear on the India screen.
    await act(async () => {
      lateUs.resolve({ as_of: '2026-12-09', source: 'us', nifty_spark_30: [], stocks: [{ symbol: 'AAPL' }] });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getByTestId('path')).toHaveTextContent('/stocks');
    expect(screen.getByTestId('symbols')).toHaveTextContent('RELIANCE');
    expect(screen.getByTestId('symbols')).not.toHaveTextContent('AAPL');
  });

  it('keeps US tracking requests out of India list and never sends market=us without us_access', async () => {
    const usSource = dataSourceFor('us');
    const inSource = dataSourceFor('in');
    const usReq: TrackingRequest = {
      symbol: 'NVDA',
      name: 'NVIDIA',
      exchange: 'NASDAQ',
      type: 'EQUITY',
      requested_at: '2026-12-09T10:00:00-05:00',
      configured: false,
      configured_at: null,
    };
    const inReq: TrackingRequest = {
      symbol: 'TRENT',
      name: 'Trent',
      exchange: 'NSE',
      type: 'EQUITY',
      requested_at: '2026-12-09T10:00:00+05:30',
      configured: false,
      configured_at: null,
    };
    vi.spyOn(usSource, 'trackingRequests').mockResolvedValue([usReq]);
    vi.spyOn(usSource, 'requestTracking').mockResolvedValue(usReq);
    vi.spyOn(inSource, 'trackingRequests').mockResolvedValue([inReq]);

    const client = createQueryClient();
    client.setQueryData(['me'], WRITER);

    const usHook = renderHook(() => ({ list: useTrackingRequests(), req: useRequestTracking() }), {
      wrapper: makeWrapper('/us/tracking', client),
    });
    await waitFor(() => expect(usHook.result.current.list.data).toEqual([usReq]));
    await act(async () => {
      await usHook.result.current.req.mutateAsync('NVDA');
    });

    const inHook = renderHook(() => useTrackingRequests(), { wrapper: makeWrapper('/tracking', client) });
    await waitFor(() => expect(inHook.result.current.data).toEqual([inReq]));
    expect(client.getQueryData(['in', 'tracking', 'requests', 'acc-1'])).toEqual([inReq]);
    expect(client.getQueryData(['us', 'tracking', 'requests', 'acc-1'])).toEqual([usReq]);

    // Reader gets zero US requests across all hooks.
    const readerClient = createQueryClient();
    readerClient.setQueryData(['me'], READER);
    const spyOverview = vi.spyOn(usSource, 'overview').mockClear();
    const spyStocks = vi.spyOn(usSource, 'stocks').mockClear();
    const spyStock = vi.spyOn(usSource, 'stock').mockClear();
    const spyHist = vi.spyOn(usSource, 'stockHistory').mockClear();
    const spySh = vi.spyOn(usSource, 'stockShareholding').mockClear();
    const spyFin = vi.spyOn(usSource, 'stockFinancialPerformance').mockClear();
    const spyIdx = vi.spyOn(usSource, 'indexHistory').mockClear();
    const spyPred = vi.spyOn(usSource, 'predictionsBoard').mockClear();
    const spyPredL = vi.spyOn(usSource, 'predictionsLatest').mockClear();
    const spyPredS = vi.spyOn(usSource, 'predictionsStock').mockClear();
    const spyNews = vi.spyOn(usSource, 'news').mockClear();
    const spySearch = vi.spyOn(usSource, 'search').mockClear();
    const spyTrackS = vi.spyOn(usSource, 'trackingSearch').mockClear();
    const spyTrackR = vi.spyOn(usSource, 'trackingRequests').mockClear();
    const spyIntra = vi.spyOn(usSource, 'stockIntraday').mockClear();

    const chat = createSampleChatSource();
    const spyChatList = vi.spyOn(chat, 'listSessions');

    renderHook(
      () => {
        useOverview();
        useStocks();
        useStock('AAPL');
        useStockHistory('AAPL');
        useStockShareholding('AAPL');
        useStockFinancialPerformance('AAPL');
        useIndexHistory();
        usePredictionsBoard();
        usePredictionsLatest('pooled-gb', '1D');
        usePredictionsStock('AAPL', 'pooled-gb', '1D');
        useNewsInfinite({});
        useSearch('apple');
        useTrackingSearch('apple');
        useTrackingRequests();
        useIntraday('AAPL', 1, true);
        useCompareData(['nifty', 'stock:AAPL']);
        useChatSessions();
      },
      { wrapper: makeWrapper('/us', readerClient, chat) },
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    for (const spy of [
      spyOverview,
      spyStocks,
      spyStock,
      spyHist,
      spySh,
      spyFin,
      spyIdx,
      spyPred,
      spyPredL,
      spyPredS,
      spyNews,
      spySearch,
      spyTrackS,
      spyTrackR,
      spyIntra,
      spyChatList,
    ]) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('drops a US tracking request that is answered after US access is gone', async () => {
    const saved: TrackingRequest = {
      symbol: 'NVDA',
      name: 'NVIDIA',
      exchange: 'NASDAQ',
      type: 'EQUITY',
      requested_at: '2026-12-09T10:00:00-05:00',
      configured: false,
      configured_at: null,
    };
    const slow = deferred<TrackingRequest>();
    vi.spyOn(dataSourceFor('us'), 'requestTracking').mockReturnValue(slow.promise);
    const client = createQueryClient();
    client.setQueryData(['me'], WRITER);
    const hook = renderHook(() => useRequestTracking(), { wrapper: makeWrapper('/us/tracking', client) });
    act(() => hook.result.current.mutate('NVDA'));
    await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(1));

    act(() => {
      client.setQueryData(['me'], { ...WRITER, role: 'reader', us_access: false });
      clearUsCaches(client);
    });
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    await act(async () => {
      slow.resolve(saved);
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(client.getQueryData(['us', 'tracking', 'requests', 'acc-1'])).toBeUndefined();
  });

  it('on 403 from multiple concurrent US queries: reloads /api/me once, clears US caches, redirects to /, and shows one toast', async () => {
    const inSource = dataSourceFor('in');
    const usSource = dataSourceFor('us');
    const meSpy = vi
      .spyOn(inSource, 'me')
      .mockResolvedValueOnce(WRITER)
      .mockResolvedValue({ ...WRITER, role: 'reader', us_access: false });
    vi.spyOn(usSource, 'overview').mockRejectedValue(new UsAccessDeniedError());
    vi.spyOn(usSource, 'stocks').mockRejectedValue(new UsAccessDeniedError());
    vi.spyOn(usSource, 'news').mockRejectedValue(new UsAccessDeniedError());
    vi.spyOn(inSource, 'overview').mockResolvedValue({ as_of: '2026-12-09' } as never);
    const toastSpy = vi.spyOn(toast, 'error');

    const client = createQueryClient();

    function UsPage() {
      useOverview();
      useStocks();
      useNewsInfinite({});
      return <h1>US Page</h1>;
    }
    function InPage() {
      const { pathname } = useLocation();
      return (
        <div>
          <h1>India Page</h1>
          <span data-testid="landed">{pathname}</span>
        </div>
      );
    }
    function Gate({ children }: { children: ReactNode }) {
      const { pathname } = useLocation();
      const me = useMe();
      if (pathname.startsWith('/us') && me.data && !me.data.us_access) {
        return <Navigate to="/" replace />;
      }
      return <>{children}</>;
    }

    render(
      <AuthGate>
        <Routes>
          <Route
            path="/us"
            element={
              <Gate>
                <UsPage />
              </Gate>
            }
          />
          <Route path="/" element={<InPage />} />
        </Routes>
      </AuthGate>,
      { wrapper: makeWrapper('/us', client) },
    );

    await waitFor(() => expect(screen.getByRole('heading', { name: 'India Page' })).toBeInTheDocument());
    expect(screen.getByTestId('landed')).toHaveTextContent('/');
    // Initial load + ONE reload from the three concurrent 403s.
    expect(meSpy).toHaveBeenCalledTimes(2);
    expect(client.getQueryCache().findAll({ predicate: (q) => q.queryKey[0] === 'us' })).toHaveLength(0);
    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(US_ACCESS_DENIED_MESSAGE, expect.anything());
  });

  it('on 403 when /api/me still grants us_access: shows error without clearing, redirecting, toasting or looping', async () => {
    const inSource = dataSourceFor('in');
    const usSource = dataSourceFor('us');
    const meSpy = vi.spyOn(inSource, 'me').mockResolvedValue(WRITER);
    const ovSpy = vi.spyOn(usSource, 'overview').mockRejectedValue(new UsAccessDeniedError());
    const toastSpy = vi.spyOn(toast, 'error');

    const client = createQueryClient();

    function UsPage() {
      const ov = useOverview();
      return <div>{ov.isError ? 'US error shown' : 'loading'}</div>;
    }

    render(
      <AuthGate>
        <UsPage />
      </AuthGate>,
      { wrapper: makeWrapper('/us', client) },
    );

    await waitFor(() => expect(screen.getByText('US error shown')).toBeInTheDocument());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(ovSpy).toHaveBeenCalledTimes(1);
    expect(meSpy).toHaveBeenCalledTimes(2);
    expect(toastSpy).not.toHaveBeenCalled();
  });

  it('clears all US data when signing in as another user on the same browser', async () => {
    const inSource = dataSourceFor('in');
    const bob: Me = { username: 'bob', account_id: 'acc-bob', role: 'writer', predictions: true, us_access: true };
    vi.spyOn(inSource, 'me').mockResolvedValueOnce(WRITER).mockResolvedValue(bob);

    const client = createQueryClient();
    client.setQueryData(['us', 'stocks'], { stocks: [{ symbol: 'AAPL' }] });
    client.setQueryData(['us', 'tracking', 'requests', 'acc-1'], [{ symbol: 'NVDA' }]);
    client.setQueryData(['us', 'chat', 'sessions'], { pages: [{ sessions: [{ id: 'u1' }], next_cursor: null }], pageParams: [undefined] });

    render(
      <AuthGate>
        <div>Shell</div>
      </AuthGate>,
      { wrapper: makeWrapper('/us', client) },
    );
    await waitFor(() => expect(screen.getByText('Shell')).toBeInTheDocument());

    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
    });

    await waitFor(() => {
      expect(client.getQueryData(['us', 'stocks'])).toBeUndefined();
      expect(client.getQueryData(['us', 'tracking', 'requests', 'acc-1'])).toBeUndefined();
      expect(client.getQueryData(['us', 'chat', 'sessions'])).toBeUndefined();
    });
  });

  it('creates US chat sessions with market=us when on /us/assistant', async () => {
    const chat = createSampleChatSource();
    const createSpy = vi.spyOn(chat, 'createSession');
    const client = createQueryClient();
    client.setQueryData(['me'], WRITER);

    const hook = renderHook(() => useCreateSession(), { wrapper: makeWrapper('/us/assistant', client, chat) });
    await act(async () => {
      const created = await hook.result.current.mutateAsync({ kind: 'stock', symbol: 'AAPL' });
      expect(created.market).toBe('us');
    });
    expect(createSpy).toHaveBeenCalledWith({ kind: 'stock', symbol: 'AAPL' }, 'us');
  });
});

it('R6 ignores a tracking result after a 401 retained the last me data', async () => {
  const slow = deferred<TrackingRequest>();
  const send = vi.spyOn(dataSourceFor('us'), 'requestTracking').mockReturnValue(slow.promise);
  const client = createQueryClient();
  client.setQueryData(['me'], WRITER);
  const hook = renderHook(() => useRequestTracking(), { wrapper: makeWrapper('/us/tracking', client) });
  act(() => hook.result.current.mutate('AAPL'));
  await waitFor(() => expect(send).toHaveBeenCalled());
  await act(async () => {
    await client.fetchQuery({ queryKey: ['me'], staleTime: 0, queryFn: () => Promise.reject(new AuthError()) }).catch(() => undefined);
    slow.resolve({ symbol: 'AAPL' } as TrackingRequest);
    await new Promise((r) => setTimeout(r, 10));
  });
  expect(client.getQueryState(['me'])?.error).toBeInstanceOf(AuthError);
  expect(client.getQueryData(['us', 'tracking', 'requests', 'acc-1'])).toBeUndefined();
});
