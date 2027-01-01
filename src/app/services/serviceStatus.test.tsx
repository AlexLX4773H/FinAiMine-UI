import * as Tooltip from '@radix-ui/react-tooltip';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from '../auth/AuthGate';
import { AppShell } from '../layout/AppShell';
import { ServiceBanner } from '../layout/ServiceBanner';
import { PaletteProvider } from '../palette/PaletteContext';
import { ChatSourceProvider } from '../../data/chat/ChatSourceContext';
import { createSampleChatSource } from '../../data/chat/sample';
import type { ChatSource } from '../../data/chat/types';
import { AuthError, UnavailableError } from '../../data/errors';
import { ChatRunProvider, resetChatRuns } from '../../features/assistant/ChatRunProvider';
import { AI_UNREACHABLE, AI_UNREACHABLE_SHORT, COMPOSER_LABEL, DATA_REQUIRED_FOR_CHAT } from '../../features/assistant/copy';
import { spySource } from '../../features/assistant/assistantTestKit';
import { DetailsTab } from '../../features/stock/DetailsTab';
import { PrefsContext } from '../../lib/prefs/usePref';
import Assistant from '../../pages/Assistant';
import { createTestClient, Harness, renderApp, setWidth } from '../../test/harness';
import { detail } from '../../test/stockFixtures';
import { urlOf } from '../../test/urlOf';
import { probeServiceHealth, ServiceStatusProvider } from './serviceStatus';

const source = vi.hoisted(() => ({
  me: vi.fn(),
  overview: vi.fn(),
  stocks: vi.fn(),
  funds: vi.fn(),
  search: vi.fn(),
  trackingRequests: vi.fn(),
  trackingSearch: vi.fn(),
}));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const ME = { username: 'alex', role: 'admin', predictions: true };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function flush() {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

const CONFIRM_MS = 10;

/** Lets a failed check be followed by its second one, and both settle. */
async function pastConfirmDelay() {
  await flush();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_MS * 3));
  });
  await flush();
}

beforeEach(() => {
  setWidth(1440);
  resetChatRuns();
  source.me.mockReset();
  source.overview.mockReset().mockResolvedValue({ as_of: '2026-12-09' });
  source.stocks.mockReset().mockResolvedValue({ as_of: '2026-12-09', source: 'gold', nifty_spark_30: [], stocks: [] });
  source.funds.mockReset().mockResolvedValue({ as_of: '2026-12-09', source: 'gold', funds: [] });
  source.search.mockReset().mockResolvedValue({ results: [] });
  source.trackingRequests.mockReset().mockResolvedValue([]);
  source.trackingSearch.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
  act(() => resetChatRuns());
});

describe('probeServiceHealth', () => {
  it('accepts Data {ok: true} and AI {status: "healthy"} and rejects HTML or non-2xx', async () => {
    expect(await probeServiceHealth('/health/data', vi.fn(async () => json({ ok: true })))).toBe(true);
    expect(await probeServiceHealth('/health/ai', vi.fn(async () => json({ status: 'healthy' })))).toBe(true);
    expect(await probeServiceHealth('/health/data', vi.fn(async () => json({ ok: true }, 502)))).toBe(false);
    expect(await probeServiceHealth('/health/ai', vi.fn(async () => new Response('<html></html>', { status: 200 })))).toBe(false);
    expect(await probeServiceHealth('/health/data', vi.fn(async () => { throw new TypeError('Failed to fetch'); }))).toBe(false);
  });
});

describe('ServiceStatusProvider and ServiceBanner', () => {
  it('probes Data and AI independently, shows status banner, retries manually, and recovers automatically', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let dataUp = false;
    let aiUp = true;
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      const url = urlOf(input);
      if (url === '/health/data') return dataUp ? json({ ok: true }) : json({ detail: 'down' }, 502);
      if (url === '/health/ai') return aiUp ? json({ status: 'healthy' }) : json({ detail: 'down' }, 503);
      throw new Error(`Unexpected ${url}`);
    });
    source.me.mockImplementation(async () => {
      if (!dataUp) throw new UnavailableError(undefined, 502);
      return ME;
    });

    const client = createTestClient();
    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <ServiceStatusProvider
            enabled
            dataHealthUrl="/health/data"
            aiHealthUrl="/health/ai"
            fetchFn={fetchFn}
            pollOfflineMs={500}
            pollOnlineMs={5_000}
            confirmDelayMs={CONFIRM_MS}
          >
            <Tooltip.Provider>
              <PrefsContext.Provider value={null}>
                <MemoryRouter initialEntries={['/']}>
                  <ChatSourceProvider source={createSampleChatSource()}>
                    <ChatRunProvider>
                      <PaletteProvider>
                        <AuthGate>
                          <Routes>
                            <Route element={<AppShell />}>
                              <Route index element={<h1>Markets private content</h1>} />
                            </Route>
                          </Routes>
                        </AuthGate>
                      </PaletteProvider>
                    </ChatRunProvider>
                  </ChatSourceProvider>
                </MemoryRouter>
              </PrefsContext.Provider>
            </Tooltip.Provider>
          </ServiceStatusProvider>
        </QueryClientProvider>,
      );
    });
    await flush();

    const banner = await screen.findByLabelText('Service status');
    expect(banner).toHaveAttribute('role', 'alert');
    expect(banner).toHaveAttribute('data-degraded', 'true');
    expect(banner).toHaveTextContent(/Data\s*Unreachable/);
    expect(banner).toHaveTextContent(/AI\s*Reachable/);
    expect(banner).toHaveTextContent('Retrying automatically.');

    // Shell renders, but unverified private route content is withheld and dependent controls are greyed out.
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Markets private content' })).toBeNull();
    expect(screen.getByText(/Can't reach FinAiMine Data right now/)).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    for (const label of ['Markets', 'My Portfolio', 'Stocks', 'Funds', 'News', 'Tracking', 'Assistant']) {
      expect(within(nav).getByRole('link', { name: label })).toHaveAttribute('aria-disabled', 'true');
    }
    expect(screen.getByRole('button', { name: /^Search stocks & funds/ })).toBeDisabled();

    // Data recovers on the automatic poll and unlocks the signed-in app.
    dataUp = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    await flush();
    expect(await screen.findByRole('heading', { name: 'Markets private content' })).toBeInTheDocument();
    expect(banner).toHaveAttribute('role', 'status');
    expect(banner).toHaveAttribute('data-degraded', 'false');
    expect(banner).toHaveTextContent(/Data\s*Reachable/);
    expect(banner).toHaveTextContent(/AI\s*Reachable/);
    expect(within(nav).getByRole('link', { name: 'Markets' })).not.toHaveAttribute('aria-disabled');

    // Manual Retry refreshes both endpoints independently.
    aiUp = false;
    await act(async () => {
      screen.getByRole('button', { name: 'Retry' }).click();
    });
    await pastConfirmDelay();
    expect(banner).toHaveAttribute('data-degraded', 'true');
    expect(banner).toHaveTextContent(/Data\s*Reachable/);
    expect(banner).toHaveTextContent(/AI\s*Unreachable/);
  });

  it("Retry refreshes both countries' market data and chat lists, and leaves the other service's data alone", async () => {
    source.me.mockResolvedValue(ME);
    let aiUp = false;
    const fetchFn = vi.fn<typeof fetch>(async (input) =>
      urlOf(input) === '/health/data' ? json({ ok: true }) : json({ status: 'healthy' }, aiUp ? 200 : 502),
    );
    const client = createTestClient();
    const dataKeys = [['in', 'overview'], ['in', 'stock', 'TCS', 'history'], ['us', 'stocks'], ['us', 'predictions', 'board'], ['funds']];
    const chatKeys = [['in', 'chat', 'sessions'], ['us', 'chat', 'sessions'], ['chat', 'session', 'a']];
    for (const key of [...dataKeys, ...chatKeys]) client.setQueryData(key, {});
    const stale = (keys: string[][]) => keys.map((key) => client.getQueryState(key)?.isInvalidated);
    render(
      <Tooltip.Provider>
        <QueryClientProvider client={client}>
          <ServiceStatusProvider
            enabled
            dataHealthUrl="/health/data"
            aiHealthUrl="/health/ai"
            fetchFn={fetchFn}
            confirmDelayMs={CONFIRM_MS}
          >
            <ServiceBanner />
          </ServiceStatusProvider>
        </QueryClientProvider>
      </Tooltip.Provider>,
    );
    await pastConfirmDelay();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    await act(async () => retry.click());
    await flush();
    expect(stale(dataKeys)).toEqual(dataKeys.map(() => true));
    expect(stale(chatKeys)).toEqual(chatKeys.map(() => false));

    aiUp = true;
    await act(async () => retry.click());
    await flush();
    expect(stale(chatKeys)).toEqual(chatKeys.map(() => true));
  });

  it('still shows SignIn with no shell when Data is reachable and /api/me answers 401', async () => {
    source.me.mockRejectedValue(new AuthError());
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      if (urlOf(input) === '/health/data') return json({ ok: true });
      return json({ status: 'healthy' });
    });
    const client = createTestClient();
    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <ServiceStatusProvider enabled dataHealthUrl="/health/data" aiHealthUrl="/health/ai" fetchFn={fetchFn}>
            <MemoryRouter>
              <AuthGate>
                <h1>Private app</h1>
              </AuthGate>
            </MemoryRouter>
          </ServiceStatusProvider>
        </QueryClientProvider>,
      );
      await Promise.resolve();
    });
    expect(await screen.findByRole('heading', { name: 'Sign in with your FinAiMine account' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Private app' })).toBeNull();
  });

  it('hides private content on a Data outage even with a cached identity', async () => {
    source.me.mockResolvedValue(ME);
    await renderApp(
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<h1>Private portfolio</h1>} />
        </Route>
      </Routes>,
      { services: { data: 'unreachable', ai: 'reachable', dataUnavailable: true, aiUnavailable: false } },
    );
    expect(screen.queryByText('Private portfolio')).toBeNull();
    expect(screen.getByText(/Can't reach FinAiMine Data right now/)).toBeInTheDocument();
  });

  it('asks a second time before calling a service unreachable, and only once when it is already down', async () => {
    vi.useFakeTimers();
    const answers: boolean[] = [];
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      if (urlOf(input) === '/health/ai') return json({ status: 'healthy' });
      return (answers.shift() ?? true) ? json({ ok: true }) : json({ detail: 'refused' }, 502);
    });
    const dataChecks = () => fetchFn.mock.calls.filter(([input]) => urlOf(input) === '/health/data').length;
    const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    source.me.mockResolvedValue(ME);
    render(
      <QueryClientProvider client={createTestClient()}>
        <ServiceStatusProvider
          enabled
          dataHealthUrl="/health/data"
          aiHealthUrl="/health/ai"
          fetchFn={fetchFn}
          pollOnlineMs={60_000}
          pollOfflineMs={10_000}
          confirmDelayMs={2_000}
        >
          <ServiceBanner />
        </ServiceStatusProvider>
      </QueryClientProvider>,
    );
    await advance(0);
    const banner = screen.getByLabelText('Service status');
    expect(banner).toHaveTextContent(/Data\s*Reachable/);

    // One refused check, then a good one: nobody is told about an outage.
    answers.push(false, true);
    await advance(60_000);
    expect(dataChecks()).toBe(2);
    expect(banner).toHaveAttribute('data-degraded', 'false');
    await advance(2_000);
    expect(dataChecks()).toBe(3);
    expect(banner).toHaveAttribute('data-degraded', 'false');

    // Two in a row is an outage.
    answers.push(false, false);
    await advance(58_000);
    expect(banner).toHaveAttribute('data-degraded', 'false');
    await advance(2_000);
    expect(banner).toHaveTextContent(/Data\s*Unreachable/);
    expect(dataChecks()).toBe(5);

    // Already down: one check per poll, and the first good one clears it.
    answers.push(false);
    await advance(10_000);
    expect(dataChecks()).toBe(6);
    await advance(10_000);
    expect(dataChecks()).toBe(7);
    expect(banner).toHaveTextContent(/Data\s*Reachable/);
  });

  describe('a page that has already loaded', () => {
    const DOWN = { data: 'unreachable', dataUnavailable: true } as const;
    const UP = { data: 'reachable', dataUnavailable: false } as const;
    const client = createTestClient();
    const app = (services: typeof DOWN | typeof UP) => (
      <Harness client={client} services={services}>
        <Routes>
          <Route element={<AppShell />}>
            <Route
              index
              element={
                <>
                  <h1>Loaded portfolio</h1>
                  <input aria-label="Note" />
                  <Link to="/other">Other page</Link>
                </>
              }
            />
            <Route path="other" element={<h1>Other page content</h1>} />
          </Route>
        </Routes>
      </Harness>
    );

    beforeEach(() => client.clear());

    it('stays on screen with what was typed in it when Data drops, and another page does not open', async () => {
      const user = userEvent.setup();
      source.me.mockResolvedValue(ME);
      const view = render(app(UP));
      await user.type(await screen.findByLabelText('Note'), 'half written');

      view.rerender(app(DOWN));
      expect(screen.getByRole('heading', { name: 'Loaded portfolio' })).toBeInTheDocument();
      expect(screen.getByLabelText('Note')).toHaveValue('half written');
      expect(screen.queryByText(/Can't reach FinAiMine Data right now/)).toBeNull();

      await user.click(screen.getByRole('link', { name: 'Other page' }));
      expect(screen.queryByRole('heading', { name: 'Other page content' })).toBeNull();
      expect(screen.getByText(/Can't reach FinAiMine Data right now/)).toBeInTheDocument();

      view.rerender(app(UP));
      expect(screen.getByRole('heading', { name: 'Other page content' })).toBeInTheDocument();
    });

    it('stays on screen when a later sign-in check cannot reach Data', async () => {
      source.me.mockResolvedValueOnce(ME);
      render(app(UP));
      await screen.findByRole('heading', { name: 'Loaded portfolio' });
      await flush();

      source.me.mockRejectedValueOnce(new UnavailableError(undefined, 502));
      await act(async () => {
        await client.refetchQueries({ queryKey: ['me'] });
      });
      // react-query tells React on a timer.
      await pastConfirmDelay();
      expect(client.getQueryState(['me'])?.status).toBe('error');
      expect(screen.getByRole('heading', { name: 'Loaded portfolio' })).toBeInTheDocument();
    });
  });

  it('greys out only assistant entry points and routes when AI is unreachable while Data stays usable', async () => {
    const user = userEvent.setup();
    source.me.mockResolvedValue(ME);
    const chatSource = spySource();
    await renderApp(
      <>
        <ServiceBanner />
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<h1>Markets usable</h1>} />
            <Route
              path="stocks/RELIANCE"
              element={<DetailsTab detail={detail()} bars={[]} nifty={{ status: 'success', bars: [] }} range={null} />}
            />
            <Route path="assistant" element={<Assistant />} />
          </Route>
        </Routes>
      </>,
      {
        path: '/stocks/RELIANCE',
        chatSource,
        services: { data: 'reachable', ai: 'unreachable', dataUnavailable: false, aiUnavailable: true },
      },
    );

    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Markets' })).not.toHaveAttribute('aria-disabled');
    expect(within(nav).getByRole('link', { name: 'Tracking' })).not.toHaveAttribute('aria-disabled');
    expect(within(nav).getByRole('link', { name: 'Assistant' })).toHaveAttribute('aria-disabled', 'true');

    // Stock detail's Ask link is greyed out and not a clickable link.
    expect(screen.queryByRole('link', { name: /Ask about RELIANCE/ })).toBeNull();
    expect(screen.getByText(/Ask about RELIANCE/)).toHaveAttribute('aria-disabled', 'true');

    // Command palette keeps Search working, disables Assistant page and Ask entry.
    await user.click(screen.getByRole('button', { name: /^Search stocks & funds/ }));
    expect(await screen.findByRole('option', { name: /Assistant/ })).toHaveAttribute('aria-disabled', 'true');
    await user.type(screen.getByRole('combobox'), 'hello');
    const askOption = await screen.findByRole('option', { name: /Ask the assistant: "hello"/ });
    expect(askOption).toHaveAttribute('aria-disabled', 'true');
    expect(within(askOption).getByText(AI_UNREACHABLE_SHORT)).toBeInTheDocument();
  });

  it('disables Assistant route controls and chat queries when AI or Data is unreachable', async () => {
    const statusSpy = vi.fn<ChatSource['status']>(async () => ({
      provider: 'ollama',
      model: 'qwen3.5:9b',
      available: true,
      loaded: true,
    }));
    const chatSource = spySource({ status: statusSpy });
    const first = await renderApp(<Assistant />, {
      path: '/assistant',
      chatSource,
      services: { data: 'reachable', ai: 'unreachable', dataUnavailable: false, aiUnavailable: true },
    });
    expect(screen.getByText(AI_UNREACHABLE)).toBeInTheDocument();
    expect(screen.getByLabelText(COMPOSER_LABEL)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'About: funds' })).toBeDisabled();
    expect(statusSpy).not.toHaveBeenCalled();
    first.unmount();

    await renderApp(<Assistant />, {
      path: '/assistant',
      chatSource,
      services: { data: 'unreachable', ai: 'reachable', dataUnavailable: true, aiUnavailable: false },
    });
    expect(screen.getByText(DATA_REQUIRED_FOR_CHAT)).toBeInTheDocument();
    expect(screen.getByLabelText(COMPOSER_LABEL)).toBeDisabled();
  });
});

describe("the assistant's model in the status banner", () => {
  const model = (available: boolean) => ({ provider: 'ollama', model: 'qwen3.5:9b', available, loaded: available });
  const shell = (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<h1>Markets</h1>} />
      </Route>
    </Routes>
  );
  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  beforeEach(() => source.me.mockResolvedValue(ME));

  it('says the model is unreachable on any page while AI itself is reachable', async () => {
    await renderApp(shell, { chatSource: spySource({ status: async () => model(false) }) });
    const banner = screen.getByLabelText('Service status');
    expect(banner).toHaveTextContent(/AI\s*Reachable/);
    expect(banner).toHaveTextContent(/Model\s*Unreachable/);
    expect(banner).toHaveAttribute('role', 'alert');
    expect(banner).toHaveAttribute('data-degraded', 'true');
    expect(banner).toHaveTextContent('Retrying automatically.');
  });

  it('leaves the model out while it is available', async () => {
    await renderApp(shell, { chatSource: spySource({ status: async () => model(true) }) });
    const banner = screen.getByLabelText('Service status');
    expect(banner).not.toHaveTextContent('Model');
    expect(banner).toHaveAttribute('data-degraded', 'false');
  });

  it.each([
    ['AI', { ai: 'unreachable', aiUnavailable: true }],
    ['Data', { data: 'unreachable', dataUnavailable: true }],
  ] as const)('does not repeat an old model state while %s is unreachable', async (_name, services) => {
    const client = createTestClient();
    client.setQueryData(['chat', 'status'], model(false));
    await renderApp(shell, { client, services });
    expect(screen.getByLabelText('Service status')).not.toHaveTextContent('Model');
  });

  it('notices the model stopping and coming back while a page stays open', async () => {
    vi.useFakeTimers();
    let up = true;
    const chatSource = spySource({ status: async () => model(up) });
    render(<Harness client={createTestClient()} chatSource={chatSource}>{shell}</Harness>);
    await advance(50);
    const banner = screen.getByLabelText('Service status');
    expect(banner).not.toHaveTextContent('Model');

    up = false;
    await advance(60_050);
    expect(banner).toHaveTextContent(/Model\s*Unreachable/);

    up = true;
    await advance(10_050);
    expect(banner).not.toHaveTextContent('Model');
  });

  it('stops asking after five offline answers, until Retry or the model is seen again', async () => {
    vi.useFakeTimers();
    let up = false;
    const status = vi.fn(async () => model(up));
    const client = createTestClient();
    const retry = () => void client.invalidateQueries({ queryKey: ['chat'] });
    render(<Harness client={client} chatSource={spySource({ status })} services={{ retry }}>{shell}</Harness>);
    await advance(50);
    const banner = screen.getByLabelText('Service status');
    expect(banner).toHaveTextContent('Retrying automatically.');

    await advance(40_050);
    expect(status).toHaveBeenCalledTimes(5);
    expect(banner).toHaveTextContent(/Model\s*Unreachable/);
    expect(banner).not.toHaveTextContent('Retrying automatically.');
    await advance(600_000);
    expect(status).toHaveBeenCalledTimes(5);

    // Retry asks once more, and finding the model starts the usual watch again.
    const press = async () => {
      act(() => within(banner).getByRole('button', { name: 'Retry' }).click());
      await advance(50);
    };
    await press();
    expect(status).toHaveBeenCalledTimes(6);
    await advance(60_000);
    expect(status).toHaveBeenCalledTimes(6);
    up = true;
    await press();
    expect(banner).not.toHaveTextContent('Model');

    // The next outage gets its own five tries.
    up = false;
    await advance(60_050);
    expect(banner).toHaveTextContent('Retrying automatically.');
    status.mockClear();
    await advance(600_000);
    expect(status).toHaveBeenCalledTimes(4);
  });
});

it('R14 probes immediately after a country-prefixed India stock query fails', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const client = createTestClient();
  const fetchFn = vi.fn<typeof fetch>(async () => json({ ok: true }));
  render(<QueryClientProvider client={client}>
    <ServiceStatusProvider enabled dataHealthUrl="/health/data" aiHealthUrl="/health/ai" fetchFn={fetchFn}>
      <span />
    </ServiceStatusProvider>
  </QueryClientProvider>);
  await flush();
  fetchFn.mockClear();
  vi.setSystemTime(Date.now() + 3000);
  await act(async () => {
    await client.fetchQuery({ queryKey: ['in', 'stocks'], queryFn: () => Promise.reject(new UnavailableError(undefined, 502)) }).catch(() => undefined);
  });
  expect(fetchFn.mock.calls.map(([input]) => urlOf(input))).toContain('/health/data');
});
