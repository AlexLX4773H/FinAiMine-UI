import * as Tooltip from '@radix-ui/react-tooltip';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountryProvider } from '../app/country/CountryContext';
import { DataLoadingNotice } from '../app/layout/DataLoadingNotice';
import { ServiceStatusProvider } from '../app/services/serviceStatus';
import { DataLoadingError, UnavailableError } from './errors';
import { createQueryClient, useNewsInfinite, useOverview, useStocks } from './queries';
import { urlOf } from '../test/urlOf';

const mockSource = vi.hoisted(() => ({
  me: vi.fn(),
  overview: vi.fn(),
  stocks: vi.fn(),
  news: vi.fn(),
}));

vi.mock('./source', () => ({
  dataSource: mockSource,
  dataSourceFor: () => mockSource,
  useDataSource: () => mockSource,
}));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function Probe({ kind }: { kind: 'overview' | 'stocks' | 'news' }) {
  const overview = useOverview(false, kind === 'overview');
  const stocks = useStocks();
  const news = useNewsInfinite({}, { enabled: kind === 'news' });
  const active = kind === 'overview' ? overview : kind === 'stocks' ? stocks : news;
  if (active.isError) return <p role="alert">Failed</p>;
  if (active.isPending) return <p data-testid="placeholder">Loading placeholder</p>;
  return <p data-testid="loaded">Loaded data</p>;
}

function NavControls() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => void navigate('/away')}>
        Leave page
      </button>
      <button type="button" onClick={() => void navigate('/')}>
        Switch to India
      </button>
    </>
  );
}

async function flushMicrotasks(count = 8) {
  for (let i = 0; i < count; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date('2027-01-01T06:00:00Z'));
  mockSource.me.mockReset().mockResolvedValue({ username: 'alex', role: 'admin', predictions: true, us_access: true });
  mockSource.overview.mockReset();
  mockSource.stocks.mockReset();
  mockSource.news.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('central data_loading retry and calm notice', () => {
  it('keeps placeholders, shows the calm US line once, repeats after Retry-After, fills in when ready, and makes no console noise', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const healthFetch = vi.fn<typeof fetch>(async () => json({ ok: true }));

    mockSource.overview
      .mockRejectedValueOnce(new DataLoadingError('United States data is loading.', 5000, 'us'))
      .mockRejectedValueOnce(new DataLoadingError('United States data is loading.', 5000, 'us'))
      .mockResolvedValue({ as_of: '2026-12-31' });
    mockSource.stocks.mockResolvedValue({ as_of: '2026-12-31', source: 'gold', nifty_spark_30: [], stocks: [] });

    const client = createQueryClient();
    client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });

    render(
      <QueryClientProvider client={client}>
        <ServiceStatusProvider enabled dataHealthUrl="/health/data" aiHealthUrl="/health/ai" fetchFn={healthFetch}>
          <Tooltip.Provider>
            <MemoryRouter initialEntries={['/us']}>
              <CountryProvider>
                <DataLoadingNotice />
                <Routes>
                  <Route path="/us" element={<Probe kind="overview" />} />
                </Routes>
              </CountryProvider>
            </MemoryRouter>
          </Tooltip.Provider>
        </ServiceStatusProvider>
      </QueryClientProvider>,
    );

    await flushMicrotasks();
    // Initial health probe ran once; clear to verify DataLoadingError triggers NO extra /health/data probes.
    healthFetch.mockClear();

    expect(screen.getByTestId('placeholder')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('US data is loading. This page fills in by itself.');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(mockSource.overview).toHaveBeenCalledTimes(1);

    // Before Retry-After (5 s) elapses, no repeat is sent.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4900);
    });
    expect(mockSource.overview).toHaveBeenCalledTimes(1);

    // At 5 s, retries once; still loading. Notice stays mounted (same DOM node, announced once).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await flushMicrotasks();
    expect(mockSource.overview).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('placeholder')).toBeInTheDocument();
    expect(screen.getByRole('status')).toBe(status);

    // At 10 s, third attempt succeeds; page fills in and calm line disappears.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    await flushMicrotasks();
    expect(mockSource.overview).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId('loaded')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();

    // No health probes triggered by data_loading, and no console noise.
    expect(healthFetch.mock.calls.map(([u]) => urlOf(u))).not.toContain('/health/data');
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('shows India wording when India data is loading', async () => {
    mockSource.overview.mockRejectedValue(new DataLoadingError('India data is loading.', 5000, 'in'));
    mockSource.stocks.mockResolvedValue({ as_of: '2026-12-31', source: 'gold', nifty_spark_30: [], stocks: [] });

    const client = createQueryClient();
    client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <CountryProvider>
            <DataLoadingNotice />
            <Routes>
              <Route path="/" element={<Probe kind="overview" />} />
            </Routes>
          </CountryProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await flushMicrotasks();
    expect(screen.getByRole('status')).toHaveTextContent('India data is loading. This page fills in by itself.');
  });

  it('stops retrying after 3 minutes counted from the first data_loading answer and transitions to error', async () => {
    mockSource.overview.mockRejectedValue(new DataLoadingError('United States data is loading.', 5000, 'us'));
    mockSource.stocks.mockResolvedValue({ as_of: '2026-12-31', source: 'gold', nifty_spark_30: [], stocks: [] });

    const client = createQueryClient();
    client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/us']}>
          <CountryProvider>
            <DataLoadingNotice />
            <Routes>
              <Route path="/us" element={<Probe kind="overview" />} />
            </Routes>
          </CountryProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await flushMicrotasks();
    expect(screen.getByTestId('placeholder')).toBeInTheDocument();

    // Advance just short of 3 minutes: still loading.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(179_000);
    });
    await flushMicrotasks();
    expect(screen.queryByRole('alert')).toBeNull();

    // Pass 3 minutes: error shown, calm line gone, no more repeats.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6_000);
    });
    await flushMicrotasks();
    expect(screen.getByRole('alert')).toHaveTextContent('Failed');
    expect(screen.queryByRole('status')).toBeNull();
    const callsAtError = mockSource.overview.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(mockSource.overview).toHaveBeenCalledTimes(callsAtError);
  });

  it('stops repeats immediately when leaving the page or switching country', async () => {
    mockSource.news.mockRejectedValue(new DataLoadingError('United States data is loading.', 5000, 'us'));
    mockSource.stocks.mockResolvedValue({ as_of: '2026-12-31', source: 'gold', nifty_spark_30: [], stocks: [] });

    const client = createQueryClient();
    client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/us/news']}>
          <CountryProvider>
            <DataLoadingNotice />
            <NavControls />
            <Routes>
              <Route path="/us/news" element={<Probe kind="news" />} />
              <Route path="/away" element={<p>Elsewhere</p>} />
              <Route path="/" element={<p>India</p>} />
            </Routes>
          </CountryProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await flushMicrotasks();
    expect(screen.getByRole('status')).toHaveTextContent('US data is loading. This page fills in by itself.');
    const callsBeforeLeave = mockSource.news.mock.calls.length;

    await act(async () => {
      screen.getByRole('button', { name: 'Leave page' }).click();
    });
    await flushMicrotasks();
    expect(screen.queryByRole('status')).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(mockSource.news).toHaveBeenCalledTimes(callsBeforeLeave);
  });

  it('hides the US loading line and stops US retries when switching to India', async () => {
    mockSource.overview.mockImplementation(async () => {
      throw new DataLoadingError('United States data is loading.', 5000, 'us');
    });
    mockSource.stocks.mockResolvedValue({ as_of: '2026-12-31', source: 'gold', nifty_spark_30: [], stocks: [] });

    const client = createQueryClient();
    client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/us']}>
          <CountryProvider>
            <DataLoadingNotice />
            <NavControls />
            <Routes>
              <Route path="/us" element={<Probe kind="overview" />} />
              <Route path="/" element={<p>India ready</p>} />
            </Routes>
          </CountryProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await flushMicrotasks();
    expect(screen.getByRole('status')).toHaveTextContent('US data is loading. This page fills in by itself.');
    const callsBeforeSwitch = mockSource.overview.mock.calls.length;

    await act(async () => {
      screen.getByRole('button', { name: 'Switch to India' }).click();
    });
    await flushMicrotasks();
    expect(screen.queryByRole('status')).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(mockSource.overview).toHaveBeenCalledTimes(callsBeforeSwitch);
  });

  it('waits again after a later restart when the reader left before the first answer came', async () => {
    let refuse: (error: Error) => void = () => undefined;
    mockSource.news.mockImplementationOnce(() => new Promise((_resolve, reject) => (refuse = reject)));
    mockSource.news.mockRejectedValue(new DataLoadingError('United States data is loading.', 5000, 'us'));
    mockSource.stocks.mockResolvedValue({ as_of: '2026-12-31', source: 'gold', nifty_spark_30: [], stocks: [] });
    const client = createQueryClient();
    client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });
    const open = () =>
      render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={['/us/news']}>
            <CountryProvider>
              <DataLoadingNotice />
              <Routes>
                <Route path="/us/news" element={<Probe kind="news" />} />
              </Routes>
            </CountryProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

    const first = open();
    await flushMicrotasks();
    first.unmount();
    refuse(new DataLoadingError('United States data is loading.', 5000, 'us'));
    await flushMicrotasks();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4 * 60_000);
    });

    open();
    await flushMicrotasks();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('US data is loading. This page fills in by itself.');
  });

  it('keeps normal UnavailableError 503 out of the data_loading path', async () => {
    mockSource.overview.mockRejectedValue(new UnavailableError(undefined, 503));
    mockSource.stocks.mockResolvedValue({ as_of: '2026-12-31', source: 'gold', nifty_spark_30: [], stocks: [] });

    const client = createQueryClient();
    client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/us']}>
          <CountryProvider>
            <DataLoadingNotice />
            <Routes>
              <Route path="/us" element={<Probe kind="overview" />} />
            </Routes>
          </CountryProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await flushMicrotasks();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps the notice visible while a second query for the same country is still loading', async () => {
    mockSource.overview
      .mockRejectedValueOnce(new DataLoadingError('United States data is loading.', 5000, 'us'))
      .mockResolvedValue({ as_of: '2026-12-31' });
    mockSource.stocks
      .mockRejectedValueOnce(new DataLoadingError('United States data is loading.', 5000, 'us'))
      .mockRejectedValueOnce(new DataLoadingError('United States data is loading.', 5000, 'us'))
      .mockResolvedValue({ as_of: '2026-12-31', source: 'gold', nifty_spark_30: [], stocks: [] });

    const client = createQueryClient();
    client.setQueryData(['me'], { username: 'alex', role: 'admin', predictions: true, us_access: true });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/us']}>
          <CountryProvider>
            <DataLoadingNotice />
            <Routes>
              <Route path="/us" element={<Probe kind="overview" />} />
            </Routes>
          </CountryProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await flushMicrotasks();
    expect(screen.getByRole('status')).toHaveTextContent('US data is loading. This page fills in by itself.');

    // At 5 s, overview succeeds while stocks is still loading -> notice stays mounted.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    await flushMicrotasks();
    expect(screen.getByRole('status')).toHaveTextContent('US data is loading. This page fills in by itself.');

    // At 10 s, stocks succeeds too -> notice clears.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    await flushMicrotasks();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
