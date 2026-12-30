import * as Tooltip from '@radix-ui/react-tooltip';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Profiler, useState } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from '../../app/auth/AuthGate';
import { CountryProvider } from '../../app/country/CountryContext';
import { CountryMenu } from '../../app/country/CountryMenu';
import { AppToaster } from '../../app/layout/AppToaster';
import { BottomBar } from '../../app/layout/BottomBar';
import { Sidebar } from '../../app/layout/Sidebar';
import { ServiceStatusContext, type ServiceStatusValue } from '../../app/services/serviceStatus';
import { ChatSourceProvider } from '../../data/chat/ChatSourceContext';
import type { ChatSource } from '../../data/chat/types';
import type { ChatEvent, ChatSession, ChatSessionDetail, Me } from '../../data/contract';
import { AuthError, NotFoundError, UnavailableError, UsAccessDeniedError } from '../../data/errors';
import { createQueryClient, useMe } from '../../data/queries';
import { clearUsCaches, US_ACCESS_DENIED_MESSAGE } from '../../data/session';
import { dataSourceFor } from '../../data/source';
import { PrefsContext } from '../../lib/prefs/usePref';
import Assistant from '../../pages/Assistant';
import { createTestClient, renderApp } from '../../test/harness';
import { SavedAssistantTurn } from './AssistantTurn';
import { dayGroup, dayKeyInZone } from './chatDays';
import { ChatRunProvider, resetChatRuns, useChatRunApi } from './ChatRunProvider';
import { ChatsPanel } from './ChatsPanel';
import {
  CHAT_DELETE,
  CHAT_DELETE_CONFIRM_ACTION,
  CHAT_RENAME,
  CHAT_TITLE_LABEL,
  COMPOSER_LABEL,
  COMPOSER_PLACEHOLDER,
  COMPOSER_PLACEHOLDER_US,
  CROSS_COUNTRY_DISCLAIMER,
  DAY_EARLIER,
  DAY_TODAY,
  DAY_YESTERDAY,
  SEND_FAILED,
  STARTING_PROMPTS_US,
} from './copy';
import { PENDING_DRAFT_KEY, savePendingDraft, takePendingDraft } from './pendingDraft';
import { message, spySource } from './assistantTestKit';

const WRITER: Me = { username: 'alice', account_id: 'acc-1', role: 'writer', predictions: true, us_access: true };
const READER: Me = { username: 'sam', account_id: 'acc-2', role: 'reader', predictions: true, us_access: false };

const SERVICES: ServiceStatusValue = {
  data: 'reachable',
  ai: 'reachable',
  dataUnavailable: false,
  aiUnavailable: false,
  checking: false,
  retry: () => undefined,
  recheckData: () => undefined,
  recheckAi: () => undefined,
};

function makeSession(over: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 'chat-1',
    title: 'Sample chat',
    context: null,
    created_at: '2026-12-21T10:00:00Z',
    updated_at: '2026-12-21T10:00:00Z',
    message_count: 2,
    ...over,
  };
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

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="path">{`${loc.pathname}${loc.search}`}</div>;
}

function mountWithRoutes(
  path: string,
  chatSource: ChatSource,
  options: { me?: Me; client?: ReturnType<typeof createQueryClient> } = {},
) {
  const client = options.client ?? createQueryClient();
  client.setQueryData(['me'], options.me ?? WRITER);

  function NavHelper() {
    const navigate = useNavigate();
    return (
      <>
        <button type="button" onClick={() => void navigate('/')}>
          Go India Home
        </button>
        <button type="button" onClick={() => void navigate('/us')}>
          Go US Home
        </button>
        <button type="button" onClick={() => void navigate('/assistant')}>
          Go India Assistant
        </button>
        <button type="button" onClick={() => void navigate('/us/assistant')}>
          Go US Assistant
        </button>
      </>
    );
  }

  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <ServiceStatusContext.Provider value={SERVICES}>
          <PrefsContext.Provider value={null}>
            <Tooltip.Provider delayDuration={0}>
              <MemoryRouter initialEntries={[path]}>
                <CountryProvider>
                  <ChatSourceProvider source={chatSource}>
                    <ChatRunProvider>
                      <AppToaster />
                      <LocationProbe />
                      <NavHelper />
                      <CountryMenu />
                      <Sidebar state="expanded" onToggle={() => undefined} />
                      <BottomBar />
                      <Routes>
                        <Route path="/" element={<p>India Home</p>} />
                        <Route path="/assistant" element={<Assistant />} />
                        <Route path="/assistant/:sessionId" element={<Assistant />} />
                        <Route path="/us" element={<p>US Home</p>} />
                        <Route path="/us/assistant" element={<Assistant />} />
                        <Route path="/us/assistant/:sessionId" element={<Assistant />} />
                      </Routes>
                    </ChatRunProvider>
                  </ChatSourceProvider>
                </CountryProvider>
              </MemoryRouter>
            </Tooltip.Provider>
          </PrefsContext.Provider>
        </ServiceStatusContext.Provider>
      </QueryClientProvider>,
    ),
  };
}

function makeControlledSend() {
  const gate = deferred<void>();
  const aborted: AbortSignal[] = [];
  const send: ChatSource['send'] = (sessionId, text, _context, signal) => {
    aborted.push(signal);
    return (async function* (): AsyncGenerator<ChatEvent> {
      yield {
        event: 'accepted',
        data: {
          user_message: message({ id: `u-${sessionId}`, text }),
          assistant_message_id: `a-${sessionId}`,
        },
      };
      yield { event: 'status', data: { phase: 'thinking' } };
      await new Promise<void>((resolve) => {
        const onAbort = () => resolve();
        signal.addEventListener('abort', onAbort, { once: true });
        void gate.promise.then(() => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        });
      });
      if (signal.aborted) return;
      yield { event: 'token', data: { text: 'Finished answer.' } };
      yield {
        event: 'done',
        data: {
          message: message({
            id: `a-${sessionId}`,
            role: 'assistant',
            text: 'Finished answer.',
            elapsed_ms: 1000,
          }),
        },
      };
    })();
  };
  return { gate, aborted, send };
}

beforeEach(() => {
  resetChatRuns();
  window.sessionStorage.clear();
  toast.dismiss();
});

afterEach(() => {
  act(() => {
    resetChatRuns();
    toast.dismiss();
  });
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('Trap 1: a chat’s own country decides run routing and working marks', () => {
  it('Answer ready opens a US chat at /us/assistant/:id even when viewed from India', async () => {
    const usSession = makeSession({ id: 'us-1', title: 'AAPL check', market: 'us', message_count: 0 });
    const controlled = makeControlledSend();
    const source = spySource({
      createSession: async () => usSession,
      getSession: async () => ({ session: usSession, messages: [] }),
      send: controlled.send,
    });

    const user = userEvent.setup();
    mountWithRoutes('/us/assistant', source);

    await user.type(screen.getByLabelText(COMPOSER_LABEL), 'How is AAPL?{Enter}');
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/us/assistant/us-1'));

    // Move to India while the US chat is still answering.
    await user.click(screen.getByRole('button', { name: 'Go India Home' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/');

    // Sidebar and BottomBar on India must NOT show WORKING or link to the US chat.
    const navs = screen.getAllByRole('navigation', { name: 'Main' });
    for (const nav of navs) {
      expect(within(nav).queryByText('WORKING')).toBeNull();
      expect(within(nav).queryByTestId('assistant-working-mark')).toBeNull();
      const link = within(nav).getByRole('link', { name: /^Assistant/ });
      expect(link).toHaveAttribute('href', '/assistant');
    }

    // Moving to /us shows WORKING and links to /us/assistant/us-1.
    await user.click(screen.getByRole('button', { name: 'Go US Home' }));
    const usNavs = screen.getAllByRole('navigation', { name: 'Main' });
    expect(within(usNavs[0]).getByText('WORKING')).toBeInTheDocument();
    expect(within(usNavs[0]).getByRole('link', { name: /^Assistant/ })).toHaveAttribute('href', '/us/assistant/us-1');
    expect(within(usNavs[1]).getByTestId('assistant-working-mark')).toBeInTheDocument();
    expect(within(usNavs[1]).getByRole('link', { name: 'Assistant · working' })).toHaveAttribute('href', '/us/assistant/us-1');

    // Return to India and let the US chat finish.
    await user.click(screen.getByRole('button', { name: 'Go India Home' }));
    await act(async () => {
      controlled.gate.resolve();
      await Promise.resolve();
    });

    const openBtn = await screen.findByRole('button', { name: 'Open' });
    fireEvent.click(openBtn);
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(/^\/us\/assistant\/us-1$/));
  });

  it('Answer ready opens an Indian chat at /assistant/:id even when viewed from US, and US nav ignores Indian runs', async () => {
    const inSession = makeSession({ id: 'in-1', title: 'RELIANCE check', market: 'in', message_count: 0 });
    const controlled = makeControlledSend();
    const source = spySource({
      createSession: async () => inSession,
      getSession: async () => ({ session: inSession, messages: [] }),
      send: controlled.send,
    });

    const user = userEvent.setup();
    mountWithRoutes('/assistant', source);

    await user.type(screen.getByLabelText(COMPOSER_LABEL), 'How is RELIANCE?{Enter}');
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/assistant/in-1'));

    // Move to US while the Indian chat is still answering.
    await user.click(screen.getByRole('button', { name: 'Go US Home' }));
    const navs = screen.getAllByRole('navigation', { name: 'Main' });
    for (const nav of navs) {
      expect(within(nav).queryByText('WORKING')).toBeNull();
      expect(within(nav).queryByTestId('assistant-working-mark')).toBeNull();
      expect(within(nav).getByRole('link', { name: /^Assistant/ })).toHaveAttribute('href', '/us/assistant');
    }

    await act(async () => {
      controlled.gate.resolve();
      await Promise.resolve();
    });

    const openBtn = await screen.findByRole('button', { name: 'Open' });
    fireEvent.click(openBtn);
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(/^\/assistant\/in-1$/));
  });
});

describe('Trap 2: opening a chat at the other country’s address', () => {
  it('replaces /us/assistant/:id with /assistant/:id for an Indian chat without double-fetching or flashing US text', async () => {
    const inSession = makeSession({ id: 'in-42', title: 'India chat', market: 'in', message_count: 2 });
    const getSession = vi.fn<ChatSource['getSession']>(async () => ({
      session: inSession,
      messages: [message({ id: 'u1', text: 'India Q' }), message({ id: 'a1', role: 'assistant', text: 'India A' })],
    }));
    const source = spySource({ getSession });

    mountWithRoutes('/us/assistant/in-42', source);

    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(/^\/assistant\/in-42$/));
    expect(await screen.findByText('India A')).toBeInTheDocument();
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(COMPOSER_LABEL)).toHaveAttribute('placeholder', COMPOSER_PLACEHOLDER);
    expect(screen.queryByText(STARTING_PROMPTS_US[0].prompt)).toBeNull();
  });

  it('replaces /assistant/:id with /us/assistant/:id for a US chat without double-fetching or flashing funds chip', async () => {
    const usSession = makeSession({ id: 'us-42', title: 'US chat', market: 'us', message_count: 2 });
    const getSession = vi.fn<ChatSource['getSession']>(async () => ({
      session: usSession,
      messages: [message({ id: 'u1', text: 'US Q' }), message({ id: 'a1', role: 'assistant', text: 'US A' })],
    }));
    const source = spySource({ getSession });

    mountWithRoutes('/assistant/us-42', source);

    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(/^\/us\/assistant\/us-42$/));
    expect(await screen.findByText('US A')).toBeInTheDocument();
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(COMPOSER_LABEL)).toHaveAttribute('placeholder', COMPOSER_PLACEHOLDER_US);
    expect(screen.queryByRole('button', { name: 'About: funds' })).toBeNull();
  });

  it('keeps a running US answer alive when opened at the Indian URL and replaced to /us/assistant/:id', async () => {
    const usSession = makeSession({ id: 'us-run', title: 'Running US', market: 'us', message_count: 0 });
    const controlled = makeControlledSend();
    const source = spySource({
      createSession: async () => usSession,
      getSession: async () => ({ session: usSession, messages: [] }),
      send: controlled.send,
    });

    function TriggerWrongCountry() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => void navigate('/assistant/us-run')}>
          Open wrong URL
        </button>
      );
    }

    const client = createQueryClient();
    client.setQueryData(['me'], WRITER);
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={client}>
        <ServiceStatusContext.Provider value={SERVICES}>
          <PrefsContext.Provider value={null}>
            <MemoryRouter initialEntries={['/us/assistant/us-run']}>
              <CountryProvider>
                <ChatSourceProvider source={source}>
                  <ChatRunProvider>
                    <LocationProbe />
                    <TriggerWrongCountry />
                    <Routes>
                      <Route path="/assistant/:sessionId" element={<Assistant />} />
                      <Route path="/us/assistant/:sessionId" element={<Assistant />} />
                    </Routes>
                  </ChatRunProvider>
                </ChatSourceProvider>
              </CountryProvider>
            </MemoryRouter>
          </PrefsContext.Provider>
        </ServiceStatusContext.Provider>
      </QueryClientProvider>,
    );

    await user.type(await screen.findByLabelText(COMPOSER_LABEL), 'How is AAPL?{Enter}');
    await waitFor(() => expect(controlled.aborted).toHaveLength(1));

    await user.click(screen.getByRole('button', { name: 'Open wrong URL' }));
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/us/assistant/us-run'));
    expect(controlled.aborted[0].aborted).toBe(false);

    await act(async () => {
      controlled.gate.resolve();
      await Promise.resolve();
    });
    expect(await screen.findByText('Finished answer.')).toBeInTheDocument();
  });

  it('does not loop when a user without us_access hits a US chat session', async () => {
    const usSession = makeSession({ id: 'us-denied', title: 'Hidden', market: 'us', message_count: 0 });
    const source = spySource({
      getSession: async () => ({ session: usSession, messages: [] }),
    });

    mountWithRoutes('/assistant/us-denied', source, { me: READER });
    await waitFor(() => expect(screen.getByText("There's no chat at this address.")).toBeInTheDocument());
    expect(screen.getByTestId('path')).toHaveTextContent('/assistant/us-denied');
  });
});

describe('The question box while a chat loads', () => {
  it('keeps a half-typed question when another chat is opened', async () => {
    const slow = deferred<ChatSessionDetail>();
    const first = makeSession({ id: 'in-a', title: 'First', market: 'in' });
    const second = makeSession({ id: 'in-b', title: 'Second', market: 'in' });
    const source = spySource({
      getSession: async (id) => (id === 'in-b' ? slow.promise : { session: first, messages: [] }),
    });

    function OpenSecond() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => void navigate('/assistant/in-b')}>
          Open second
        </button>
      );
    }

    const user = userEvent.setup();
    const client = createTestClient();
    client.setQueryData(['me'], WRITER);
    await renderApp(
      <>
        <OpenSecond />
        <Routes>
          <Route path="/assistant/:sessionId" element={<Assistant />} />
        </Routes>
      </>,
      { path: '/assistant/in-a', chatSource: source, client },
    );

    await user.type(await screen.findByLabelText(COMPOSER_LABEL), 'Half a quest');
    await user.click(screen.getByRole('button', { name: 'Open second' }));
    expect(screen.getByLabelText(COMPOSER_LABEL)).toHaveValue('Half a quest');

    await act(async () => {
      slow.resolve({ session: second, messages: [message({ id: 'b1', role: 'assistant', text: 'Second answer' })] });
      await Promise.resolve();
    });
    expect(await screen.findByText('Second answer')).toBeInTheDocument();
    expect(screen.getByLabelText(COMPOSER_LABEL)).toHaveValue('Half a quest');
  });
});

describe('Trap 3: switching country in the dropdown while a chat is open', () => {
  it('navigates to the other country’s /assistant, not the same chat id', async () => {
    const inSession = makeSession({ id: 'c-in-1', title: 'India chat', market: 'in', message_count: 0 });
    const usSession = makeSession({ id: 'c-us-1', title: 'US chat', market: 'us', message_count: 0 });
    const source = spySource({
      getSession: async (id) => ({
        session: id === 'c-us-1' ? usSession : inSession,
        messages: [],
      }),
    });

    const user = userEvent.setup();
    mountWithRoutes('/assistant/c-in-1', source);
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/assistant/c-in-1'));

    await user.click(screen.getByRole('button', { name: 'Country, India' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'United States' }));
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/us\/assistant$/);

    // Switch back from an open US chat.
    await user.click(screen.getByRole('button', { name: 'Country, United States' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'India' }));
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/assistant$/);
  });
});

describe('Trap 4: US access lost', () => {
  it('403 when creating a US chat follows the lost-access path, not "couldn’t start"', async () => {
    const inSource = dataSourceFor('in');
    vi.spyOn(inSource, 'me').mockResolvedValue({ ...WRITER, role: 'reader', us_access: false });
    const toastError = vi.spyOn(toast, 'error');
    const source = spySource({
      createSession: async () => {
        throw new UsAccessDeniedError();
      },
    });

    const user = userEvent.setup();
    const { client } = mountWithRoutes('/us/assistant', source);
    client.setQueryData(['us', 'stocks'], { stocks: [] });

    await user.type(screen.getByLabelText(COMPOSER_LABEL), 'How is AAPL?{Enter}');

    await waitFor(() => expect(toastError).toHaveBeenCalledWith(US_ACCESS_DENIED_MESSAGE, expect.anything()));
    expect(toastError).not.toHaveBeenCalledWith(SEND_FAILED);
    expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).toBeNull();
    expect(client.getQueryData(['us', 'stocks'])).toBeUndefined();
  });

  it('clearUsCaches stops US runs, removes US chat details, keeps Indian runs, and refetches Indian chats', async () => {
    const usSession = makeSession({ id: 'us-live', title: 'US run', market: 'us', message_count: 0 });
    const inSession = makeSession({ id: 'in-live', title: 'India run', market: 'in', message_count: 0 });
    const usCtrl = makeControlledSend();
    const inCtrl = makeControlledSend();
    const source = spySource({
      getSession: async (id) => ({
        session: id === 'us-live' ? usSession : inSession,
        messages: [],
      }),
      send: (id, text, ctx, signal) =>
        id === 'us-live' ? usCtrl.send(id, text, ctx, signal) : inCtrl.send(id, text, ctx, signal),
    });

    function Starter() {
      const api = useChatRunApi();
      return (
        <>
          <button type="button" onClick={() => void api.send('us-live', 'AAPL?', null)}>
            Start US
          </button>
          <button type="button" onClick={() => void api.send('in-live', 'RELIANCE?', null)}>
            Start IN
          </button>
        </>
      );
    }

    const client = createQueryClient();
    client.setQueryData(['me'], WRITER);
    client.setQueryData<ChatSessionDetail>(['chat', 'session', 'us-live'], { session: usSession, messages: [] });
    client.setQueryData<ChatSessionDetail>(['chat', 'session', 'in-live'], { session: inSession, messages: [] });
    client.setQueryData(['us', 'chat', 'sessions'], { pages: [{ sessions: [usSession], next_cursor: null }], pageParams: [undefined] });
    client.setQueryData(['in', 'chat', 'sessions'], { pages: [{ sessions: [inSession], next_cursor: null }], pageParams: [undefined] });

    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={client}>
        <ServiceStatusContext.Provider value={SERVICES}>
          <MemoryRouter initialEntries={['/us/assistant']}>
            <CountryProvider>
              <ChatSourceProvider source={source}>
                <ChatRunProvider>
                  <Starter />
                </ChatRunProvider>
              </ChatSourceProvider>
            </CountryProvider>
          </MemoryRouter>
        </ServiceStatusContext.Provider>
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Start US' }));
    await user.click(screen.getByRole('button', { name: 'Start IN' }));
    expect(usCtrl.aborted[0].aborted).toBe(false);
    expect(inCtrl.aborted[0].aborted).toBe(false);

    act(() => {
      clearUsCaches(client);
    });

    expect(usCtrl.aborted[0].aborted).toBe(true);
    expect(inCtrl.aborted[0].aborted).toBe(false);
    expect(client.getQueryData(['us', 'chat', 'sessions'])).toBeUndefined();
    expect(client.getQueryData(['chat', 'session', 'us-live'])).toBeUndefined();
    expect(invalidateSpy).toHaveBeenCalled();

    // Cleanup the Indian run.
    await act(async () => {
      inCtrl.gate.resolve();
      await Promise.resolve();
    });
  });

  it('AuthGate drops US chat details and refetches active Indian chats when us_access flips from true to false', async () => {
    const inSource = dataSourceFor('in');
    vi.spyOn(inSource, 'me').mockResolvedValueOnce(WRITER).mockResolvedValue({ ...WRITER, role: 'reader', us_access: false });
    const usSession = makeSession({ id: 'us-cached', title: 'US cached', market: 'us', message_count: 2 });
    const inSession = makeSession({ id: 'in-cached', title: 'IN cached', market: 'in', message_count: 2 });
    const getSession = vi.fn<ChatSource['getSession']>(async (id) => ({
      session: id === 'us-cached' ? usSession : inSession,
      messages: [message({ id: 'm-new', role: 'assistant', text: 'Refetched without US data' })],
    }));

    const client = createQueryClient();
    client.setQueryData<ChatSessionDetail>(['chat', 'session', 'us-cached'], { session: usSession, messages: [] });
    client.setQueryData<ChatSessionDetail>(['chat', 'session', 'in-cached'], {
      session: inSession,
      messages: [message({ id: 'm-old', role: 'assistant', text: 'Old answer with US data' })],
    });

    render(
      <QueryClientProvider client={client}>
        <ServiceStatusContext.Provider value={SERVICES}>
          <PrefsContext.Provider value={null}>
            <MemoryRouter initialEntries={['/assistant/in-cached']}>
              <CountryProvider>
                <ChatSourceProvider source={spySource({ getSession })}>
                  <ChatRunProvider>
                    <AuthGate>
                      <Routes>
                        <Route path="/assistant/:sessionId" element={<Assistant />} />
                      </Routes>
                    </AuthGate>
                  </ChatRunProvider>
                </ChatSourceProvider>
              </CountryProvider>
            </MemoryRouter>
          </PrefsContext.Provider>
        </ServiceStatusContext.Provider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Old answer with US data')).toBeInTheDocument();
    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
    });

    await waitFor(() => expect(client.getQueryData(['chat', 'session', 'us-cached'])).toBeUndefined());
    expect(await screen.findByText('Refetched without US data')).toBeInTheDocument();
    expect(getSession).toHaveBeenCalledWith('in-cached');
  });
});

describe('US access lost while an Indian chat shows an answer that used US data', () => {
  it('shows what the server now says, and forgets Indian chats that are not on screen', async () => {
    const inSession = makeSession({ id: 'in-cc', title: 'Apple', market: 'in', message_count: 0 });
    const other = makeSession({ id: 'in-other', title: 'Other', market: 'in' });
    let hidden = false;
    const question = message({ id: 'u-cc', text: 'How is Apple?' });
    const answer = message({ id: 'a-cc', role: 'assistant', text: 'Apple closed at $235.00', cross_country: true });
    const source = spySource({
      createSession: async () => inSession,
      getSession: async () => ({
        session: inSession,
        messages: [question, hidden ? { ...answer, text: 'Hidden by the server', cross_country: false } : answer],
      }),
      send: () =>
        (async function* (): AsyncGenerator<ChatEvent> {
          yield { event: 'accepted', data: { user_message: question, assistant_message_id: 'a-cc' } };
          yield { event: 'done', data: { message: answer } };
        })(),
    });

    const user = userEvent.setup();
    const { client } = mountWithRoutes('/assistant', source);
    client.setQueryData<ChatSessionDetail>(['chat', 'session', 'in-other'], { session: other, messages: [answer] });
    await user.type(screen.getByLabelText(COMPOSER_LABEL), 'How is Apple?{Enter}');
    expect(await screen.findByText('Apple closed at $235.00')).toBeInTheDocument();

    hidden = true;
    act(() => clearUsCaches(client));

    expect(await screen.findByText('Hidden by the server')).toBeInTheDocument();
    expect(screen.queryByText('Apple closed at $235.00')).toBeNull();
    expect(client.getQueryData(['chat', 'session', 'in-other'])).toBeUndefined();
  });
});

describe('Trap 5: pendingDraft remembers its country', () => {
  it('restores a new US draft only on /us/assistant and treats a draft without market as India', async () => {
    savePendingDraft({ sessionId: null, text: 'US draft', context: { kind: 'stock', symbol: 'AAPL' }, market: 'us' });
    expect(takePendingDraft(undefined, undefined, 'in')).toBeNull();
    expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).not.toBeNull();
    expect(takePendingDraft(undefined, undefined, 'us')).toEqual({
      sessionId: null,
      text: 'US draft',
      context: { kind: 'stock', symbol: 'AAPL' },
      market: 'us',
    });

    // Draft without market belongs to India.
    window.sessionStorage.setItem(
      PENDING_DRAFT_KEY,
      JSON.stringify({ sessionId: null, text: 'Legacy IN draft', context: null }),
    );
    expect(takePendingDraft(undefined, undefined, 'us')).toBeNull();
    expect(takePendingDraft(undefined, undefined, 'in')).toEqual({
      sessionId: null,
      text: 'Legacy IN draft',
      context: null,
    });
  });

  it('401 on creating a US chat saves market: "us" in pendingDraft', async () => {
    const source = spySource({
      createSession: async () => {
        throw new AuthError();
      },
    });
    const user = userEvent.setup();
    mountWithRoutes('/us/assistant', source);

    await user.type(screen.getByLabelText(COMPOSER_LABEL), 'Retry me on US{Enter}');
    await waitFor(() =>
      expect(JSON.parse(window.sessionStorage.getItem(PENDING_DRAFT_KEY) ?? 'null')).toEqual({
        sessionId: null,
        text: 'Retry me on US',
        context: null,
        market: 'us',
      }),
    );
  });
});

describe('Trap 6: chat list days follow the screen timezone with DST via Intl', () => {
  it('uses New York winter (EST) and summer (EDT) days including DST transitions', () => {
    // Winter (EST, UTC-5): 2026-12-21T03:00:00Z is 2026-12-20 22:00 EST.
    expect(dayKeyInZone(Date.parse('2026-12-21T03:00:00Z'), 'America/New_York')).toBe('2026-12-20');
    expect(dayKeyInZone(Date.parse('2026-12-21T05:00:00Z'), 'America/New_York')).toBe('2026-12-21');
    expect(dayGroup('2026-12-21T03:00:00Z', Date.parse('2026-12-21T06:00:00Z'), 'America/New_York')).toBe(DAY_YESTERDAY);
    expect(dayGroup('2026-12-21T05:30:00Z', Date.parse('2026-12-21T06:00:00Z'), 'America/New_York')).toBe(DAY_TODAY);

    // Summer (EDT, UTC-4): 2026-07-15T03:30:00Z is 2026-07-14 23:30 EDT; 04:30Z is 2026-07-15 00:30 EDT.
    expect(dayKeyInZone(Date.parse('2026-07-15T03:30:00Z'), 'America/New_York')).toBe('2026-07-14');
    expect(dayKeyInZone(Date.parse('2026-07-15T04:30:00Z'), 'America/New_York')).toBe('2026-07-15');
    expect(dayGroup('2026-07-15T03:30:00Z', Date.parse('2026-07-15T04:30:00Z'), 'America/New_York')).toBe(DAY_YESTERDAY);

    // Spring forward (2026-03-08, 23-hour day in NY): 07:00Z jumps 01:59 EST -> 03:00 EDT.
    // 2026-03-09T03:30Z is 2026-03-08 23:30 EDT; 2026-03-09T04:00Z is 2026-03-09 00:00 EDT.
    expect(dayKeyInZone(Date.parse('2026-03-09T03:30:00Z'), 'America/New_York')).toBe('2026-03-08');
    expect(dayKeyInZone(Date.parse('2026-03-09T04:00:00Z'), 'America/New_York')).toBe('2026-03-09');
    expect(dayGroup('2026-03-08T08:00:00Z', Date.parse('2026-03-09T04:30:00Z'), 'America/New_York')).toBe(DAY_YESTERDAY);
    expect(dayGroup('2026-03-07T08:00:00Z', Date.parse('2026-03-09T04:30:00Z'), 'America/New_York')).toBe(DAY_EARLIER);

    // Fall back (2026-11-01, 25-hour day in NY): 2026-11-02T04:30Z is 2026-11-01 23:30 EST; 2026-11-02T05:00Z is 2026-11-02 00:00 EST.
    expect(dayKeyInZone(Date.parse('2026-11-02T04:30:00Z'), 'America/New_York')).toBe('2026-11-01');
    expect(dayKeyInZone(Date.parse('2026-11-02T05:00:00Z'), 'America/New_York')).toBe('2026-11-02');
    expect(dayGroup('2026-11-01T04:30:00Z', Date.parse('2026-11-02T05:30:00Z'), 'America/New_York')).toBe(DAY_YESTERDAY);
  });

  it('ChatsPanel groups US chats by New York days', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-21T06:00:00Z')); // 01:00 EST on Dec 21
    const lastNightNy = makeSession({ id: 'ny-1', title: 'Late NY chat', market: 'us', updated_at: '2026-12-21T03:00:00Z' });
    const afterMidnightNy = makeSession({ id: 'ny-2', title: 'Early NY chat', market: 'us', updated_at: '2026-12-21T05:30:00Z' });
    const source = spySource({
      listSessions: async () => ({ sessions: [afterMidnightNy, lastNightNy], next_cursor: null }),
    });

    const client = createTestClient();
    client.setQueryData(['me'], WRITER);
    await renderApp(<ChatsPanel />, { path: '/us/assistant', chatSource: source, client });

    const today = screen.getByRole('heading', { name: DAY_TODAY }).closest('section') as HTMLElement;
    const yesterday = screen.getByRole('heading', { name: DAY_YESTERDAY }).closest('section') as HTMLElement;
    expect(within(today).getByRole('link', { name: 'Early NY chat' })).toBeInTheDocument();
    expect(within(yesterday).getByRole('link', { name: 'Late NY chat' })).toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe('Trap 7: US wording, placeholder, chips and starting prompts', () => {
  it('shows US placeholder, hides About: funds chip, and shows the four exact US starting prompts', async () => {
    const source = spySource();
    mountWithRoutes('/us/assistant', source);

    expect(screen.getByLabelText(COMPOSER_LABEL)).toHaveAttribute('placeholder', 'Ask about a stock or the market…');
    expect(screen.queryByRole('button', { name: 'About: funds' })).toBeNull();
    expect(screen.getByRole('button', { name: 'About: my watchlist' })).toBeInTheDocument();

    const expected: ReadonlyArray<[string, string]> = [
      ['Stocks', 'How did AAPL do against the S&P 500 this year?'],
      ['Market', 'Which stocks gained most this month?'],
      ['Learning to invest', 'What does RSI tell me?'],
      ['What to watch out for', 'What are the risks of buying after a sharp rise?'],
    ];
    for (const [label, prompt] of expected) {
      expect(screen.getByRole('heading', { level: 2, name: label })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: prompt })).toBeEnabled();
    }
    expect(document.body.textContent).not.toMatch(/\bfunds?\b/i);
  });
});

describe('Trap 8 & Trap 9: cross-country disclaimer and verbatim amounts', () => {
  it('uses the exact disclaimer constant and renders it only under finished cross_country answers', async () => {
    expect(CROSS_COUNTRY_DISCLAIMER).toBe(
      'Comparing stocks between countries is experimental and can give mixed results.',
    );

    const amountText = 'Reliance Industries closed at ₹31,836.58 ($340.00).';
    const withFlag = message({
      id: 'm-cc',
      role: 'assistant',
      text: amountText,
      status: 'complete',
      cross_country: true,
      elapsed_ms: 1000,
    });
    const withoutFlag = message({
      id: 'm-normal',
      role: 'assistant',
      text: 'AAPL closed at $235.00.',
      status: 'complete',
      cross_country: false,
      elapsed_ms: 1000,
    });
    const alreadyEnded = message({
      id: 'm-dup',
      role: 'assistant',
      text: `Done. ${CROSS_COUNTRY_DISCLAIMER}`,
      status: 'complete',
      cross_country: true,
      elapsed_ms: 1000,
    });

    const first = await renderApp(<SavedAssistantTurn message={withFlag} />, { path: '/us/assistant' });
    expect(screen.getByText(amountText)).toBeInTheDocument();
    expect(screen.getByText(CROSS_COUNTRY_DISCLAIMER)).toBeInTheDocument();
    first.unmount();

    const second = await renderApp(<SavedAssistantTurn message={withoutFlag} />, { path: '/us/assistant' });
    expect(screen.queryByText(CROSS_COUNTRY_DISCLAIMER)).toBeNull();
    second.unmount();

    // Does not mutate the model's own text if it already ends with that sentence.
    await renderApp(<SavedAssistantTurn message={alreadyEnded} />, { path: '/' });
    expect(screen.getByText(`Done. ${CROSS_COUNTRY_DISCLAIMER}`)).toBeInTheDocument();
  });

  it('does not show the disclaimer while streaming/writing, and shows it once done', async () => {
    const gate = deferred<void>();
    const send: ChatSource['send'] = () =>
      (async function* () {
        yield {
          event: 'accepted',
          data: { user_message: message({ id: 'u1', text: 'Reliance?' }), assistant_message_id: 'a1' },
        };
        yield { event: 'status', data: { phase: 'writing' } };
        yield { event: 'token', data: { text: '₹31,836.58 ($340.00)' } };
        await gate.promise;
        yield {
          event: 'done',
          data: {
            message: message({
              id: 'a1',
              role: 'assistant',
              text: '₹31,836.58 ($340.00)',
              status: 'complete',
              cross_country: true,
              elapsed_ms: 1500,
            }),
          },
        };
      })();

    const usSession = makeSession({ id: 'us-cc', title: 'Cross', market: 'us', message_count: 0 });
    const source = spySource({
      createSession: async () => usSession,
      getSession: async () => ({ session: usSession, messages: [] }),
      send,
    });

    const user = userEvent.setup();
    mountWithRoutes('/us/assistant', source);

    await user.type(screen.getByLabelText(COMPOSER_LABEL), 'Reliance?{Enter}');
    expect(await screen.findByText('₹31,836.58 ($340.00)')).toBeInTheDocument();
    expect(screen.queryByText(CROSS_COUNTRY_DISCLAIMER)).toBeNull();

    await act(async () => {
      gate.resolve();
      await Promise.resolve();
    });
    expect(await screen.findByText(CROSS_COUNTRY_DISCLAIMER)).toBeInTheDocument();
    // Verbatim amount untouched.
    expect(screen.getByText('₹31,836.58 ($340.00)')).toBeInTheDocument();
  });
});

describe('A chat whose country is not known yet', () => {
  it('holds the question back until the chat has loaded, then asks it in the chat’s own country', async () => {
    const slow = deferred<ChatSessionDetail>();
    const usSession = makeSession({ id: 'us-slow', title: 'Slow', market: 'us', message_count: 0 });
    const source = spySource({ getSession: () => slow.promise, send: makeControlledSend().send });
    const user = userEvent.setup();
    mountWithRoutes('/assistant/us-slow', source);

    await user.type(screen.getByLabelText(COMPOSER_LABEL), 'How is AAPL?{Enter}');
    expect(source.send).not.toHaveBeenCalled();

    await act(async () => {
      slow.resolve({ session: usSession, messages: [] });
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(/^\/us\/assistant\/us-slow$/));
    const box = screen.getByLabelText(COMPOSER_LABEL);
    await user.clear(box);
    await user.type(box, 'How is AAPL?{Enter}');
    await waitFor(() => expect(source.send).toHaveBeenCalledTimes(1));
    // Filed as a US answer: the Indian pages don't show it as working.
    await user.click(screen.getByRole('button', { name: 'Go India Home' }));
    expect(screen.queryByText('WORKING')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Go US Home' }));
    expect(screen.getByText('WORKING')).toBeInTheDocument();
  });

  it('keeps holding it back when the chat could not be loaded', async () => {
    const source = spySource({
      getSession: async () => {
        throw new UnavailableError();
      },
    });
    const user = userEvent.setup();
    const client = createTestClient();
    mountWithRoutes('/assistant/us-down', source, { client });
    await user.type(screen.getByLabelText(COMPOSER_LABEL), 'How is AAPL?');
    await waitFor(() => expect(client.getQueryState(['chat', 'session', 'us-down'])?.status).toBe('error'), { timeout: 8000 });
    await user.type(screen.getByLabelText(COMPOSER_LABEL), '{Enter}');
    expect(source.send).not.toHaveBeenCalled();
    expect(screen.getByLabelText(COMPOSER_LABEL)).toHaveValue('How is AAPL?');
  }, 12_000);

  it('does not hold back an account that has only India', async () => {
    const source = spySource({ getSession: () => new Promise(() => undefined), send: makeControlledSend().send });
    const user = userEvent.setup();
    mountWithRoutes('/assistant/in-slow', source, { me: READER });
    await user.type(screen.getByLabelText(COMPOSER_LABEL), 'How is TCS?{Enter}');
    await waitFor(() => expect(source.send).toHaveBeenCalledTimes(1));
  });
});

describe('A US chat the server says does not exist', () => {
  const lost = { ...WRITER, role: 'reader' as const, us_access: false };

  it('says US stocks are gone when a question gets a 404 because access was taken away', async () => {
    vi.spyOn(dataSourceFor('in'), 'me').mockResolvedValue(lost);
    const toastError = vi.spyOn(toast, 'error');
    const usSession = makeSession({ id: 'us-gone', market: 'us', message_count: 0 });
    const source = spySource({
      getSession: async () => ({ session: usSession, messages: [] }),
      send: async function* () {
        yield* [] as ChatEvent[];
        throw new NotFoundError('No such chat.');
      },
    });
    const user = userEvent.setup();
    const { client } = mountWithRoutes('/us/assistant/us-gone', source);
    client.setQueryData(['us', 'stocks'], { stocks: [] });
    await waitFor(() => expect(client.getQueryData(['chat', 'session', 'us-gone'])).toBeDefined());
    await user.type(screen.getByLabelText(COMPOSER_LABEL), 'How is AAPL?{Enter}');

    await waitFor(() => expect(toastError).toHaveBeenCalledWith(US_ACCESS_DENIED_MESSAGE, expect.anything()));
    expect(client.getQueryData(['us', 'stocks'])).toBeUndefined();
  });

  it('checks access when opening one gets a 404, and says nothing about access when it is still there', async () => {
    const me = vi.spyOn(dataSourceFor('in'), 'me').mockResolvedValue(WRITER);
    const toastError = vi.spyOn(toast, 'error');
    const source = spySource({
      getSession: async () => {
        throw new NotFoundError('No such chat.');
      },
    });
    mountWithRoutes('/us/assistant/deleted', source);
    expect(await screen.findByText("There's no chat at this address.")).toBeInTheDocument();
    await waitFor(() => expect(me).toHaveBeenCalled());
    expect(toastError).not.toHaveBeenCalled();
  });

  it.each(['rename', 'delete'] as const)('a %s that gets a 404 checks access too', async (action) => {
    vi.spyOn(dataSourceFor('in'), 'me').mockResolvedValueOnce(WRITER).mockResolvedValue(lost);
    const toastError = vi.spyOn(toast, 'error');
    const gone = async () => {
      throw new NotFoundError('No such chat.');
    };
    const usSession = makeSession({ id: 'us-gone', title: 'Gone', market: 'us' });
    const source = spySource({
      listSessions: async () => ({ sessions: [usSession], next_cursor: null }),
      renameSession: gone,
      deleteSession: gone,
    });
    const client = createTestClient();
    client.setQueryData(['me'], WRITER);
    const user = userEvent.setup();
    await renderApp(<ChatsPanel />, { path: '/us/assistant', chatSource: source, client });
    await user.click(screen.getByRole('button', { name: /Gone/ }));
    if (action === 'rename') {
      await user.click(screen.getByRole('menuitem', { name: CHAT_RENAME }));
      await user.type(screen.getByLabelText(CHAT_TITLE_LABEL), ' now{Enter}');
    } else {
      await user.click(screen.getByRole('menuitem', { name: CHAT_DELETE }));
      await user.click(screen.getByRole('menuitem', { name: CHAT_DELETE_CONFIRM_ACTION }));
    }
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(US_ACCESS_DENIED_MESSAGE, expect.anything()));
  });
});

describe('Going to the other country while something is still under way', () => {
  it('a chat that is slow to start does not pull the reader back, and its notice goes with US access', async () => {
    const slow = deferred<ChatSession>();
    const usSession = makeSession({ id: 'us-late', title: 'Late', market: 'us', message_count: 0 });
    const controlled = makeControlledSend();
    const source = spySource({
      createSession: () => slow.promise,
      getSession: async () => ({ session: usSession, messages: [] }),
      send: controlled.send,
    });
    const user = userEvent.setup();
    const { client } = mountWithRoutes('/us/assistant', source);
    await user.type(screen.getByLabelText(COMPOSER_LABEL), 'How is AAPL?{Enter}');
    await user.click(screen.getByRole('button', { name: 'Go India Home' }));

    await act(async () => {
      slow.resolve(usSession);
      await Promise.resolve();
    });
    await waitFor(() => expect(controlled.aborted).toHaveLength(1));
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/);

    await act(async () => {
      controlled.gate.resolve();
      await Promise.resolve();
    });
    expect(await screen.findByRole('button', { name: 'Open' })).toBeInTheDocument();
    act(() => clearUsCaches(client));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Open' })).toBeNull());
  });

  it('a slow delete does not move a reader who has left the chat', async () => {
    const slow = deferred<void>();
    const usSession = makeSession({ id: 'us-del', title: 'Delete me', market: 'us' });
    const deleteSession = vi.fn(() => slow.promise);
    const source = spySource({ listSessions: async () => ({ sessions: [usSession], next_cursor: null }), deleteSession });
    function GoIndia() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => void navigate('/')}>
          Leave
        </button>
      );
    }
    const client = createTestClient();
    client.setQueryData(['me'], WRITER);
    const user = userEvent.setup();
    await renderApp(
      <>
        <LocationProbe />
        <GoIndia />
        <Routes>
          <Route path="/" element={<p>India Home</p>} />
          <Route path="/us/assistant/:sessionId" element={<ChatsPanel />} />
          <Route path="*" element={<p>Elsewhere</p>} />
        </Routes>
      </>,
      { path: '/us/assistant/us-del', chatSource: source, client },
    );
    await user.click(screen.getByRole('button', { name: /Delete me/ }));
    await user.click(screen.getByRole('menuitem', { name: CHAT_DELETE }));
    await user.click(screen.getByRole('menuitem', { name: CHAT_DELETE_CONFIRM_ACTION }));
    expect(deleteSession).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Leave' }));
    await act(async () => {
      slow.resolve();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/);
  });

  it.each([
    { base: '/assistant', works: true },
    { base: '/us/assistant', works: true },
    { base: '/assistant', works: false },
  ])('a slow delete at $base with the list closed: worked is $works, so the chat is left or the failure is told', async ({ base, works }) => {
    const toastError = vi.spyOn(toast, 'error');
    const slow = deferred<void>();
    const open = makeSession({ id: 'del', title: 'Delete me', market: base === '/assistant' ? 'in' : 'us' });
    const source = spySource({
      listSessions: async () => ({ sessions: [open], next_cursor: null }),
      deleteSession: () => slow.promise,
    });
    function ClosableList() {
      const [shown, setShown] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setShown(false)}>
            Close list
          </button>
          {shown && <ChatsPanel />}
        </>
      );
    }
    const client = createQueryClient();
    client.setQueryData(['me'], WRITER);
    const user = userEvent.setup();
    await renderApp(
      <>
        <LocationProbe />
        <ClosableList />
      </>,
      { path: `${base}/del`, chatSource: source, client },
    );
    await user.click(screen.getByRole('button', { name: /Delete me/ }));
    await user.click(screen.getByRole('menuitem', { name: CHAT_DELETE }));
    await user.click(screen.getByRole('menuitem', { name: CHAT_DELETE_CONFIRM_ACTION }));
    await user.click(screen.getByRole('button', { name: 'Close list' }));
    await act(async () => {
      if (works) slow.resolve();
      else slow.reject(new UnavailableError());
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(screen.getByTestId('path').textContent).toBe(works ? base : `${base}/del`);
    expect(toastError).toHaveBeenCalledTimes(works ? 0 : 1);
  });
});

describe('US access granted', () => {
  it('leaves a running Indian answer alone', async () => {
    const inSource = dataSourceFor('in');
    let granted = false;
    vi.spyOn(inSource, 'me').mockImplementation(async () => ({ ...WRITER, role: granted ? 'writer' : 'reader', us_access: granted }));
    const controlled = makeControlledSend();
    const inSession = makeSession({ id: 'in-go', market: 'in', message_count: 0 });
    const source = spySource({ getSession: async () => ({ session: inSession, messages: [] }), send: controlled.send });
    const client = createTestClient();
    const user = userEvent.setup();
    await renderApp(
      <AuthGate>
        <Routes>
          <Route path="/assistant/:sessionId" element={<Assistant />} />
        </Routes>
      </AuthGate>,
      { path: '/assistant/in-go', chatSource: source, client },
    );
    await user.type(await screen.findByLabelText(COMPOSER_LABEL), 'How is TCS?{Enter}');
    await waitFor(() => expect(controlled.aborted).toHaveLength(1));
    expect(client.getQueryData<Me>(['me'])?.us_access).toBe(false);
    granted = true;
    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(client.getQueryData<Me>(['me'])?.us_access).toBe(true);
    expect(controlled.aborted[0].aborted).toBe(false);
    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    expect(controlled.aborted[0].aborted).toBe(false);
    controlled.gate.resolve();
    expect(await screen.findByText('Finished answer.')).toBeInTheDocument();
  });
});

describe('access taken away while an Indian answer is written', () => {
  it.each([
    ['predictions', { predictions: false }, true],
    ['the reader role', { role: 'viewer' as const, predictions: true }, true],
    ['the writer role', { role: 'reader' as const, us_access: false }, false],
  ])('losing %s', async (_name, change, stops) => {
    let lost = false;
    vi.spyOn(dataSourceFor('in'), 'me').mockImplementation(async () => ({ ...WRITER, predictions: true, ...(lost ? change : {}) }));
    const controlled = makeControlledSend();
    const session = makeSession({ id: 'in-lose', market: 'in', message_count: 0 });
    const source = spySource({ getSession: async () => ({ session, messages: [] }), send: controlled.send });
    const client = createTestClient();
    await renderApp(
      <AuthGate>
        <Routes>
          <Route path="/assistant/:sessionId" element={<Assistant />} />
        </Routes>
      </AuthGate>,
      { path: '/assistant/in-lose', chatSource: source, client },
    );
    await userEvent.type(await screen.findByLabelText(COMPOSER_LABEL), 'How is TCS?{Enter}');
    await waitFor(() => expect(controlled.aborted).toHaveLength(1));
    lost = true;
    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(controlled.aborted[0].aborted).toBe(stops);
    controlled.gate.resolve();
  });
});

it('R5 invalidates a creation across page exit and restore', async () => {
  const slow = deferred<ChatSession>();
  const source = spySource({ createSession: () => slow.promise });
  const { client } = mountWithRoutes('/us/assistant', source);
  await userEvent.type(screen.getByLabelText(COMPOSER_LABEL), 'AAPL?{Enter}');
  expect(source.createSession).toHaveBeenCalled();
  await act(async () => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    slow.resolve(makeSession({ id: 'old', market: 'us' }));
  });
  expect(source.send).not.toHaveBeenCalled();
  expect(client.getQueryData(['chat', 'session', 'old'])).toBeUndefined();
  expect(screen.getByTestId('path').textContent).toBe('/us/assistant');
});

it('R7 never commits the Reader identity alongside the previous US answer', async () => {
  const client = createQueryClient();
  client.setQueryData(['me'], WRITER);
  const session = makeSession();
  const answer = message({ role: 'assistant', text: 'Apple at $291', cross_country: true });
  const source = spySource({ getSession: async () => ({ session, messages: [answer] }) });
  function Identity() { return <span>{useMe().data?.role}</span>; }
  const leaks: string[] = [];
  await renderApp(
    <Profiler id="chat" onRender={() => {
      if (screen.queryByText('reader') && screen.queryByText(answer.text)) leaks.push(answer.text);
    }}>
      <AuthGate>
        <Identity />
        <Routes><Route path="/assistant/:sessionId" element={<Assistant />} /></Routes>
      </AuthGate>
    </Profiler>, { client, path: '/assistant/chat-1', chatSource: source },
  );
  await screen.findByText(answer.text);
  act(() => { client.setQueryData(['me'], { ...WRITER, role: 'reader', us_access: false }); });
  await screen.findByText('reader');
  expect(leaks).toEqual([]);
});

it('R8 removes US rename results from mutation memory on revocation', async () => {
  const client = createQueryClient();
  client.setQueryData(['me'], WRITER);
  const session = makeSession({ market: 'us' });
  const source = spySource({
    listSessions: async () => ({ sessions: [session], next_cursor: null }),
    renameSession: async (_, title) => ({ ...session, title }),
  });
  await renderApp(<AuthGate><ChatsPanel /></AuthGate>, { path: '/us/assistant', client, chatSource: source });
  await userEvent.click(await screen.findByRole('button', { name: /Sample chat/ }));
  await userEvent.click(screen.getByRole('menuitem', { name: CHAT_RENAME }));
  await userEvent.type(screen.getByLabelText(CHAT_TITLE_LABEL), 'AAPL $225{Enter}');
  const retained = () => JSON.stringify(client.getMutationCache().getAll().map((m) => m.state));
  await waitFor(() => expect(retained()).toContain('AAPL'));
  act(() => { client.setQueryData(['me'], { ...WRITER, role: 'reader', us_access: false }); });
  await waitFor(() => expect(retained()).not.toContain('AAPL'));
});

it('R11 finishes in the background after a round trip to the originating country', async () => {
  const slow = deferred<ChatSession>();
  const source = spySource({ createSession: () => slow.promise });
  mountWithRoutes('/us/assistant', source);
  await userEvent.type(screen.getByLabelText(COMPOSER_LABEL), 'AAPL?{Enter}');
  await userEvent.click(screen.getByText('Go India Home'));
  await userEvent.click(screen.getByText('Go US Home'));
  await act(async () => { slow.resolve(makeSession({ id: 'late', market: 'us' })); });
  expect(source.send).toHaveBeenCalled();
  expect(screen.getByTestId('path').textContent).toBe('/us');
});

it('R16 withholds an account-owned draft from a legacy same-name identity', async () => {
  savePendingDraft({ sessionId: null, text: 'private question', context: null }, 'alice', 'one');
  mountWithRoutes('/assistant', spySource({}), { me: { ...WRITER, account_id: undefined } });
  expect(screen.getByLabelText(COMPOSER_LABEL)).toHaveValue('');
});
