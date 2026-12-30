import * as Tooltip from '@radix-ui/react-tooltip';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatSourceProvider } from '../../data/chat/ChatSourceContext';
import { createSampleChatSource } from '../../data/chat/sample';
import type { ChatSource } from '../../data/chat/types';
import type { ChatEvent, ChatSession } from '../../data/contract';
import { AuthError } from '../../data/errors';
import { createQueryClient, useOverview } from '../../data/queries';
import { reportSessionExpired } from '../../data/session';
import { env } from '../../env';
import { ChatRunProvider, resetChatRuns } from '../../features/assistant/ChatRunProvider';
import { COMPOSER_LABEL } from '../../features/assistant/copy';
import { PENDING_DRAFT_KEY, PENDING_DRAFT_OWNER_KEY, takePendingDraft } from '../../features/assistant/pendingDraft';
import { message, spySource } from '../../features/assistant/assistantTestKit';
import { PrefsProvider } from '../../lib/prefs/PrefsProvider';
import { usePref } from '../../lib/prefs/usePref';
import Assistant from '../../pages/Assistant';
import { createFakeStateServer } from '../../test/fakeStateServer';
import { createTestClient, renderApp } from '../../test/harness';
import { AuthGate } from './AuthGate';

const source = vi.hoisted(() => ({ me: vi.fn(), overview: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const ME = { username: 'alex', role: 'admin', predictions: true };

function Page() {
  const overview = useOverview();
  return <h1>{overview.data ? 'Markets loaded' : 'Markets loading'}</h1>;
}

function Saver() {
  const [, update] = usePref('watchlist');
  return (
    <button type="button" onClick={() => update((prev) => ({ items: [...prev.items, { kind: 'stock', id: 'TCS' }] }))}>
      Star TCS
    </button>
  );
}

const SIGN_IN = { name: 'Sign in with your FinAiMine account' };

/** The app's own client and gate, with prefs on a fake server so a save can be refused. */
async function mount(child: 'page' | 'saver', server = createFakeStateServer()) {
  const client = createQueryClient();
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <PrefsProvider
          mode="server"
          apiUrl="http://api.test"
          fetchFn={server.fetchFn}
          storage={window.sessionStorage}
          onAuthError={() => reportSessionExpired(client)}
        >
          <Tooltip.Provider>
            <MemoryRouter>
              <AuthGate>{child === 'page' ? <Page /> : <Saver />}</AuthGate>
            </MemoryRouter>
          </Tooltip.Provider>
        </PrefsProvider>
      </QueryClientProvider>,
    );
  });
  return { client, server };
}

beforeEach(() => {
  resetChatRuns();
  source.me.mockReset();
  source.overview.mockReset();
  window.sessionStorage.clear();
});

afterEach(() => {
  act(() => {
    resetChatRuns();
  });
  vi.unstubAllGlobals();
});

describe('a session that ends while the app is open', () => {
  it('a data query answered 401 leads to sign-in, with next set to where the user was', async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    vi.stubGlobal('location', { href: 'http://localhost:5173/stocks/TCS?range=1Y', assign });
    source.me.mockResolvedValueOnce(ME).mockRejectedValue(new AuthError());
    source.overview.mockResolvedValueOnce({});
    const { client } = await mount('page');
    expect(await screen.findByRole('heading', { name: 'Markets loaded' })).toBeInTheDocument();

    source.overview.mockRejectedValue(new AuthError());
    await act(async () => {
      await client.refetchQueries({ queryKey: ['in', 'overview'] });
    });

    expect(await screen.findByRole('heading', SIGN_IN)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Markets loaded' })).toBeNull();
    // The unreachable page, whose Try again could never work, is not what shows.
    expect(screen.queryByText(/Can't reach FinAiMine/)).toBeNull();

    await user.click(screen.getByRole('link', { name: 'Sign in' }));
    expect(assign).toHaveBeenCalledWith(
      `${env.workspaceUrl}/ui/login?next=${encodeURIComponent('http://localhost:5173/stocks/TCS?range=1Y')}`,
    );
  });

  it('a saved-state put answered 401 leads to sign-in the same way', async () => {
    source.me.mockResolvedValueOnce(ME).mockRejectedValue(new AuthError());
    const server = createFakeStateServer();
    server.respondWith((request) =>
      request.method === 'PUT' ? new Response('{}', { status: 401, headers: { 'Content-Type': 'application/json' } }) : undefined,
    );
    await mount('saver', server);
    await userEvent.click(await screen.findByRole('button', { name: 'Star TCS' }));

    // The put goes out after the saving pause (500 ms).
    expect(await screen.findByRole('heading', SIGN_IN, { timeout: 3000 })).toBeInTheDocument();
    expect(server.puts()).toHaveLength(1);
  }, 10_000);

  it('does not ask for the user again when the user is already known to be signed out', async () => {
    source.me.mockRejectedValue(new AuthError());
    const { client } = await mount('page');
    expect(source.me).toHaveBeenCalledTimes(1);
    await act(async () => {
      reportSessionExpired(client);
    });
    expect(source.me).toHaveBeenCalledTimes(1);
  });

  it('stores typed assistant question and context on 401, carries the path in next, and restores after sign-in without duplicating under StrictMode', async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    vi.stubGlobal('location', { href: 'http://localhost:5173/assistant?about=RELIANCE', assign });
    source.me.mockResolvedValueOnce(ME).mockRejectedValueOnce(new AuthError()).mockResolvedValue(ME);

    const inner = createSampleChatSource();
    const chatSource = spySource({
      createSession: async () => {
        throw new AuthError();
      },
      listSessions: () => inner.listSessions(),
    });
    const server = createFakeStateServer();
    const client = createQueryClient();

    const mountAssistant = (strict = false) => {
      const tree = (
        <QueryClientProvider client={client}>
          <PrefsProvider
            mode="server"
            apiUrl="http://api.test"
            fetchFn={server.fetchFn}
            storage={window.sessionStorage}
            onAuthError={() => reportSessionExpired(client)}
          >
            <Tooltip.Provider>
              <MemoryRouter initialEntries={['/assistant?about=RELIANCE']}>
                <ChatSourceProvider source={chatSource}>
                  <ChatRunProvider>
                    <AuthGate>
                      <Routes>
                        <Route path="/assistant" element={<Assistant />} />
                        <Route path="/assistant/:sessionId" element={<Assistant />} />
                      </Routes>
                    </AuthGate>
                  </ChatRunProvider>
                </ChatSourceProvider>
              </MemoryRouter>
            </Tooltip.Provider>
          </PrefsProvider>
        </QueryClientProvider>
      );
      return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
    };

    const first = mountAssistant();
    const box = await screen.findByLabelText(COMPOSER_LABEL);
    await user.click(screen.getByRole('button', { name: 'About: funds' }));
    await user.type(box, 'Is RELIANCE above its 200-day average?{Enter}');

    await screen.findByRole('heading', SIGN_IN);
    expect(JSON.parse(window.sessionStorage.getItem(PENDING_DRAFT_KEY) ?? 'null')).toEqual({
      sessionId: null,
      text: 'Is RELIANCE above its 200-day average?',
      context: { kind: 'funds' },
    });
    expect(window.sessionStorage.getItem(PENDING_DRAFT_OWNER_KEY)).toBe('alex');

    await user.click(screen.getByRole('link', { name: 'Sign in' }));
    expect(assign).toHaveBeenCalledWith(
      `${env.workspaceUrl}/ui/login?next=${encodeURIComponent('http://localhost:5173/assistant?about=RELIANCE')}`,
    );
    first.unmount();

    // Fresh signed-in mount (simulating the browser return from workspace login), under StrictMode.
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['me'] });
    });
    mountAssistant(true);

    await waitFor(() => {
      const restoredBox = screen.getByLabelText(COMPOSER_LABEL) as HTMLTextAreaElement;
      expect(restoredBox.value).toBe('Is RELIANCE above its 200-day average?');
    });
    expect(screen.getByRole('button', { name: 'About: funds' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'About: RELIANCE' })).toHaveAttribute('aria-pressed', 'false');
    expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(PENDING_DRAFT_OWNER_KEY)).toBeNull();
    expect(chatSource.createSession).toHaveBeenCalledTimes(1);
    expect(chatSource.send).not.toHaveBeenCalled();
  });

  describe('when the gate hears of it before the question does', () => {
    const QUESTION = 'Is TCS above its 200-day average?';

    async function askWhileSessionEnds(path: string, over: Partial<ChatSource>, refuse: () => void) {
      source.me.mockResolvedValue({ ...ME, account_id: 'acc-1' });
      const chatSource = spySource({ getSession: async () => ({ session: CHAT, messages: [] }), ...over });
      const client = createTestClient();
      const user = userEvent.setup();
      await renderApp(
        <AuthGate>
          <Routes>
            <Route path="/assistant" element={<Assistant />} />
            <Route path="/assistant/:sessionId" element={<Assistant />} />
          </Routes>
        </AuthGate>,
        { path, chatSource, client },
      );
      await user.type(await screen.findByLabelText(COMPOSER_LABEL), `${QUESTION}{Enter}`);
      source.me.mockRejectedValue(new AuthError());
      await act(async () => {
        await client.refetchQueries({ queryKey: ['me'] });
      });
      expect(await screen.findByRole('heading', SIGN_IN)).toBeInTheDocument();
      await act(async () => {
        refuse();
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
      return chatSource;
    }

    const CHAT: ChatSession = {
      id: 'c-1',
      title: 'TCS',
      context: null,
      created_at: '2026-12-21T10:00:00Z',
      updated_at: '2026-12-21T10:00:00Z',
      message_count: 0,
    };

    function refusal() {
      let refuse!: () => void;
      const promise = new Promise<never>((_resolve, reject) => {
        refuse = () => reject(new AuthError());
      });
      promise.catch(() => undefined);
      return { promise, refuse };
    }

    it('keeps the question asked in a chat', async () => {
      const { promise, refuse } = refusal();
      const chatSource = await askWhileSessionEnds(
        '/assistant/c-1',
        {
          send: async function* () {
            yield* [] as ChatEvent[];
            await promise;
          },
        },
        refuse,
      );
      expect(chatSource.send).toHaveBeenCalledTimes(1);
      expect(takePendingDraft('c-1', 'alex', 'in', 'acc-1')?.text).toBe(QUESTION);
    });

    it('keeps the question that was to start a new chat', async () => {
      const { promise, refuse } = refusal();
      const chatSource = await askWhileSessionEnds('/assistant', { createSession: () => promise }, refuse);
      expect(chatSource.createSession).toHaveBeenCalledTimes(1);
      expect(takePendingDraft(undefined, 'alex', 'in', 'acc-1')?.text).toBe(QUESTION);
    });

    it('does not bring back a question the server already has', async () => {
      const { promise, refuse } = refusal();
      await askWhileSessionEnds(
        '/assistant/c-1',
        {
          send: async function* () {
            yield {
              event: 'accepted',
              data: { user_message: message({ id: 'u-1', text: QUESTION }), assistant_message_id: 'a-1' },
            };
            await promise;
          },
        },
        refuse,
      );
      expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).toBeNull();
    });
  });
});
