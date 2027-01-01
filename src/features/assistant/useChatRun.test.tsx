import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode, useState, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppToaster } from '../../app/layout/AppToaster';
import { ChatSourceProvider } from '../../data/chat/ChatSourceContext';
import { createHttpChatSource } from '../../data/chat/http';
import { createSampleChatSource } from '../../data/chat/sample';
import type { ChatSource } from '../../data/chat/types';
import type { ChatEvent, ChatMessage, ChatSession, ChatSessionDetail } from '../../data/contract';
import { AuthError, BusyError } from '../../data/errors';
import { dataSource } from '../../data/source';
import Assistant from '../../pages/Assistant';
import { urlOf } from '../../test/urlOf';
import { ChatRunProvider, resetChatRuns } from './ChatRunProvider';
import { ChatsPanel } from './ChatsPanel';
import { BUSY_FALLBACK, COMPOSER_LABEL, SEND_FAILED, STOPPED } from './copy';
import { PENDING_DRAFT_KEY } from './pendingDraft';
import { useChatRun } from './useChatRun';
import { useDeleteSession } from './queries';

const QUESTION = 'How did RELIANCE do against the Nifty this year?';

function throwingSend(error: Error): ChatSource['send'] {
  return () => ({
    [Symbol.asyncIterator]: () => ({
      next: async (): Promise<IteratorResult<ChatEvent>> => {
        throw error;
      },
    }),
  });
}

function createTestClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
}

function wrapSource(inner: ChatSource, signals: AbortSignal[]): ChatSource {
  return {
    status: () => inner.status(),
    listSessions: (cursor) => inner.listSessions(cursor),
    createSession: (context) => inner.createSession(context),
    getSession: (id) => inner.getSession(id),
    renameSession: (id, title) => inner.renameSession(id, title),
    deleteSession: (id) => inner.deleteSession(id),
    send(id, text, context, signal) {
      signals.push(signal);
      return inner.send(id, text, context, signal);
    },
    suggestions: (sessionId, messageId, signal) => inner.suggestions(sessionId, messageId, signal),
  };
}

function sourceWithCreateFailure(error: Error): ChatSource {
  const inner = createSampleChatSource();
  return {
    ...wrapSource(inner, []),
    createSession: async () => {
      throw error;
    },
  };
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="path">{location.pathname}</div>;
}

function NavButtons() {
  const navigate = useNavigate();
  return (
    <>
      <button
        type="button"
        onClick={() => {
          void navigate('/stocks/RELIANCE');
        }}
      >
        Go stock
      </button>
      <button
        type="button"
        onClick={() => {
          void navigate('/assistant/sample-chat-1');
        }}
      >
        Back to chat
      </button>
    </>
  );
}

function ChatProbe({ sessionId }: { sessionId?: string }) {
  const run = useChatRun(sessionId);
  const [outcome, setOutcome] = useState('pending');
  return (
    <div>
      <div data-testid="phase">{run.state.phase}</div>
      <div data-testid="outcome">{outcome}</div>
      <button
        type="button"
        onClick={() => {
          run.send(QUESTION, null).then(
            () => setOutcome('resolved'),
            () => setOutcome('rejected'),
          );
        }}
      >
        Send tracked
      </button>
      <div data-testid="steps">{run.state.steps.map((step) => `${step.label}:${step.state}`).join('|')}</div>
      <div data-testid="text">{run.state.text}</div>
      <button type="button" onClick={() => void run.send(QUESTION, null)}>
        Send
      </button>
      <button type="button" onClick={() => run.stop()}>
        Stop
      </button>
    </div>
  );
}

function SessionChatProbe() {
  const { sessionId } = useParams();
  return <ChatProbe sessionId={sessionId} />;
}

function DeleteButton({ id }: { id: string }) {
  const del = useDeleteSession();
  return (
    <button type="button" onClick={() => void del.mutateAsync(id)}>
      Delete
    </button>
  );
}

function AppTree({
  source,
  client,
  path,
  providerKey = 'run',
  children,
}: {
  source: ChatSource;
  client: QueryClient;
  path: string;
  providerKey?: string;
  children?: ReactNode;
}) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ChatSourceProvider source={source}>
          <ChatRunProvider key={providerKey}>
            <AppToaster />
            <LocationProbe />
            <NavButtons />
            {children ?? (
              <Routes>
                <Route path="/assistant" element={<ChatProbe />} />
                <Route path="/assistant/:sessionId" element={<SessionChatProbe />} />
                <Route path="/stocks/:symbol" element={<h1>Stock</h1>} />
              </Routes>
            )}
          </ChatRunProvider>
        </ChatSourceProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

async function renderChat(options: {
  source: ChatSource;
  path?: string;
  client?: QueryClient;
  strict?: boolean;
  providerKey?: string;
  children?: ReactNode;
}) {
  const client = options.client ?? createTestClient();
  const tree = (
    <AppTree
      source={options.source}
      client={client}
      path={options.path ?? '/assistant'}
      providerKey={options.providerKey}
    >
      {options.children}
    </AppTree>
  );
  const result = render(options.strict ? <StrictMode>{tree}</StrictMode> : tree);
  await act(async () => {
    await Promise.resolve();
  });
  return { ...result, client };
}

async function click(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await Promise.resolve();
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Advance sample-chat timers without running the 5 s toast dismiss or Query GC. */
async function flushTurn() {
  for (let i = 0; i < 240; i += 1) {
    await advance(50);
    const phase = screen.queryByTestId('phase')?.textContent;
    if (phase === 'done' || phase === 'stopped' || phase === 'failed') return;
    if (screen.queryByText(/^Answer ready(?::|$)/)) return;
  }
}

async function waitForText(text: string) {
  for (let i = 0; i < 40; i += 1) {
    if (screen.queryByText(text)) return;
    await advance(50);
  }
  expect(screen.getByText(text)).toBeInTheDocument();
}

describe('useChatRun', () => {
  beforeEach(() => {
    resetChatRuns();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(new Date('2026-12-09T12:30:00Z'));
    window.history.replaceState(null, '', '/assistant');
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
    window.history.replaceState(null, '', '/');
    vi.useRealTimers();
  });

  it('a new chat creates the session and navigates to it', async () => {
    const source = createSampleChatSource();
    await renderChat({ source, path: '/assistant' });

    await click('Send');
    await act(async () => {
      await Promise.resolve();
    });
    await flushTurn();

    expect(screen.getByTestId('path')).toHaveTextContent('/assistant/sample-chat-1');
    const listed = await source.listSessions();
    expect(listed.sessions).toHaveLength(1);
    expect(listed.sessions[0]?.id).toBe('sample-chat-1');
  });

  it('starts every case with an empty run store', async () => {
    // The previous case left a finished run for sample-chat-1 in the module-level store.
    // resetChatRuns() in beforeEach must have dropped it, or this chat would not be idle.
    const source = createSampleChatSource();
    const session = await source.createSession(null);
    await renderChat({ source, path: `/assistant/${session.id}` });

    expect(session.id).toBe('sample-chat-1');
    expect(screen.getByTestId('phase')).toHaveTextContent('idle');
    expect(screen.getByTestId('text').textContent).toBe('');
  });

  it('keeps running across route changes', async () => {
    const signals: AbortSignal[] = [];
    const inner = createSampleChatSource();
    const session = await inner.createSession(null);
    const source = wrapSource(inner, signals);
    await renderChat({ source, path: `/assistant/${session.id}` });

    await click('Send');
    await advance(400);
    expect(screen.getByTestId('phase').textContent).not.toBe('idle');
    expect(signals[0]?.aborted).toBe(false);

    await click('Go stock');
    expect(screen.getByTestId('path')).toHaveTextContent('/stocks/RELIANCE');
    expect(signals[0]?.aborted).toBe(false);

    await advance(500);
    expect(signals[0]?.aborted).toBe(false);

    await click('Back to chat');
    expect(screen.getByTestId('path')).toHaveTextContent(`/assistant/${session.id}`);
    expect(screen.getByTestId('steps').textContent).toMatch(/Reading RELIANCE/);

    await flushTurn();
    expect(screen.getByTestId('phase')).toHaveTextContent('done');
  });

  it('pagehide aborts', async () => {
    const signals: AbortSignal[] = [];
    const inner = createSampleChatSource();
    const session = await inner.createSession(null);
    const source = wrapSource(inner, signals);
    const { client } = await renderChat({ source, path: `/assistant/${session.id}` });
    client.setQueryData<ChatSessionDetail>(['chat', 'session', session.id], {
      session,
      messages: [],
    });

    await click('Send');
    await advance(400);
    expect(signals[0]?.aborted).toBe(false);

    await act(async () => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(signals[0]?.aborted).toBe(true);

    await advance(2_000);
    const cached = client.getQueryData<ChatSessionDetail>(['chat', 'session', session.id]);
    expect(cached?.messages).toEqual([]);
  });

  it('pageshow clears pageUnloading after a bfcache restore', async () => {
    const inner = createSampleChatSource();
    const session = await inner.createSession(null);
    const { client } = await renderChat({ source: inner, path: `/assistant/${session.id}` });
    client.setQueryData<ChatSessionDetail>(['chat', 'session', session.id], {
      session,
      messages: [],
    });

    await act(async () => {
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
    });

    // A non-persisted pageshow does not clear pageUnloading.
    await click('Send');
    await flushTurn();
    expect(client.getQueryData<ChatSessionDetail>(['chat', 'session', session.id])?.messages).toEqual([]);

    // A persisted bfcache restore re-enables cache sync for subsequent turns.
    await act(async () => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    });

    await click('Send');
    await flushTurn();
    expect(client.getQueryData<ChatSessionDetail>(['chat', 'session', session.id])?.messages).toHaveLength(2);
  });

  it('a StrictMode remount does not abort an in-flight run', async () => {
    window.history.replaceState(null, '', '/assistant?sampleChat=slow');
    const signals: AbortSignal[] = [];
    const inner = createSampleChatSource();
    const session = await inner.createSession(null);
    const source = wrapSource(inner, signals);
    const client = createTestClient();
    const path = `/assistant/${session.id}`;
    const view = await renderChat({ source, path, client, strict: true, providerKey: 'first' });

    await click('Send');
    await advance(400);
    expect(signals[0]?.aborted).toBe(false);
    expect(screen.getByTestId('phase').textContent).not.toBe('idle');
    expect(screen.getByTestId('phase').textContent).not.toBe('done');

    await act(async () => {
      view.rerender(
        <StrictMode>
          <AppTree source={source} client={client} path={path} providerKey="second" />
        </StrictMode>,
      );
    });

    expect(signals[0]?.aborted).toBe(false);
    expect(screen.getByTestId('phase').textContent).not.toBe('idle');
    expect(screen.getByTestId('phase').textContent).not.toBe('done');

    for (let i = 0; i < 200; i += 1) {
      await advance(250);
      if (screen.getByTestId('phase').textContent === 'done') break;
    }
    expect(signals[0]?.aborted).toBe(false);
    expect(screen.getByTestId('phase')).toHaveTextContent('done');
  });

  it('the answer-ready toast appears only when away from the chat', async () => {
    const inner = createSampleChatSource();
    const session = await inner.createSession(null);
    const { unmount } = await renderChat({ source: inner, path: `/assistant/${session.id}` });

    await click('Send');
    await flushTurn();
    expect(screen.queryByText('Answer ready')).toBeNull();
    unmount();

    const signals: AbortSignal[] = [];
    const innerAway = createSampleChatSource();
    const awaySession = await innerAway.createSession(null);
    await renderChat({ source: wrapSource(innerAway, signals), path: `/assistant/${awaySession.id}` });

    await click('Send');
    await advance(400);
    await click('Go stock');
    await flushTurn();

    expect(screen.getByText('Answer ready')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
  });

  it('the answer-ready toast includes the chat title from the session cache when available', async () => {
    const awaySession: ChatSession = {
      id: 'chat-titled',
      title: 'Delivery notes',
      context: null,
      created_at: '2026-12-09T18:00:00+05:30',
      updated_at: '2026-12-09T18:00:00+05:30',
      message_count: 2,
    };
    const delayedDone = (): ChatSource['send'] =>
      async function* () {
        yield { event: 'accepted', data: { user_message: makeMessage({ id: 'u1' }), assistant_message_id: 'a1' } };
        await new Promise((resolve) => setTimeout(resolve, 200));
        yield { event: 'done', data: { message: makeMessage({ id: 'a1', role: 'assistant', text: 'Done.' }) } };
      };
    const source: ChatSource = {
      status: async () => ({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: true }),
      listSessions: async () => ({ sessions: [awaySession], next_cursor: null }),
      createSession: async () => awaySession,
      getSession: async () => ({ session: awaySession, messages: [] }),
      renameSession: async () => awaySession,
      deleteSession: async () => undefined,
      send: delayedDone(),
      suggestions: async () => [],
    };
    const client = createTestClient();
    client.setQueryData<ChatSessionDetail>(['chat', 'session', awaySession.id], {
      session: awaySession,
      messages: [],
    });
    await renderChat({ source, path: `/assistant/${awaySession.id}`, client });

    await click('Send');
    await click('Go stock');
    await advance(250);

    expect(screen.getByText('Answer ready: Delivery notes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
  });

  it('the answer-ready toast falls back to the sessions list cache when the detail cache is absent', async () => {
    const awaySession: ChatSession = {
      id: 'chat-list-only',
      title: 'Funds check',
      context: null,
      created_at: '2026-12-09T18:00:00+05:30',
      updated_at: '2026-12-09T18:00:00+05:30',
      message_count: 2,
    };
    const source: ChatSource = {
      status: async () => ({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: true }),
      listSessions: async () => ({ sessions: [awaySession], next_cursor: null }),
      createSession: async () => awaySession,
      getSession: async () => ({ session: awaySession, messages: [] }),
      renameSession: async () => awaySession,
      deleteSession: async () => undefined,
      send: async function* () {
        yield { event: 'accepted', data: { user_message: makeMessage({ id: 'u1' }), assistant_message_id: 'a1' } };
        await new Promise((resolve) => setTimeout(resolve, 200));
        yield { event: 'done', data: { message: makeMessage({ id: 'a1', role: 'assistant', text: 'Done.' }) } };
      },
      suggestions: async () => [],
    };
    const client = createTestClient();
    client.setQueryData(['in', 'chat', 'sessions'], {
      pages: [{ sessions: [awaySession], next_cursor: null }],
      pageParams: [undefined],
    });
    await renderChat({ source, path: `/assistant/${awaySession.id}`, client });

    await click('Send');
    await click('Go stock');
    await advance(250);

    expect(screen.getByText('Answer ready: Funds check')).toBeInTheDocument();
  });

  it('the answer-ready toast reads the title written by a title event during the run', async () => {
    const inner = createSampleChatSource();
    await renderChat({ source: inner, path: '/assistant' });

    await click('Send');
    await advance(400);
    await click('Go stock');
    await flushTurn();

    expect(screen.getByText(`Answer ready: ${QUESTION}`)).toBeInTheDocument();
  });

  it('deleting a running chat aborts it without invalidating the deleted session', async () => {
    const signals: AbortSignal[] = [];
    const inner = createSampleChatSource();
    const session = await inner.createSession(null);
    const getSession = vi.spyOn(inner, 'getSession');
    const source = wrapSource(inner, signals);
    await renderChat({
      source,
      path: `/assistant/${session.id}`,
      children: (
        <>
          <ChatProbe sessionId={session.id} />
          <DeleteButton id={session.id} />
        </>
      ),
    });

    await click('Send');
    await advance(400);
    expect(signals[0]?.aborted).toBe(false);
    const getSessionCallsBeforeDelete = getSession.mock.calls.length;

    await click('Delete');
    await act(async () => {
      await Promise.resolve();
    });
    expect(signals[0]?.aborted).toBe(true);

    await advance(1_000);
    expect(getSession.mock.calls.length).toBe(getSessionCallsBeforeDelete);
  });

  it('stop ends the turn as stopped', async () => {
    const inner = createSampleChatSource();
    const session = await inner.createSession(null);
    await renderChat({ source: inner, path: `/assistant/${session.id}` });

    await click('Send');
    await advance(400);
    await click('Stop');
    await flushTurn();

    expect(screen.getByTestId('phase')).toHaveTextContent('stopped');
  });

  it('a 401 on send reports the session expired', async () => {
    const session: ChatSession = {
      id: 'chat-401',
      title: 'New chat',
      context: null,
      created_at: '2026-12-09T18:00:00+05:30',
      updated_at: '2026-12-09T18:00:00+05:30',
      message_count: 0,
    };
    const source: ChatSource = {
      status: async () => ({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: true }),
      listSessions: async () => ({ sessions: [session], next_cursor: null }),
      createSession: async () => session,
      getSession: async () => ({ session, messages: [] }),
      renameSession: async () => session,
      deleteSession: async () => undefined,
      send: throwingSend(new AuthError()),
      suggestions: async () => [],
    };
    const client = createTestClient();
    client.setQueryData(['me'], { username: 'alex' });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const toastError = vi.spyOn(toast, 'error');
    await renderChat({ source, path: `/assistant/${session.id}`, client });

    await click('Send');
    await act(async () => {
      await Promise.resolve();
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['me'] });
    expect(screen.getByTestId('phase')).toHaveTextContent('idle');
    expect(toastError).not.toHaveBeenCalled();
    expect(JSON.parse(window.sessionStorage.getItem(PENDING_DRAFT_KEY) ?? 'null')).toEqual({
      sessionId: session.id,
      text: QUESTION,
      context: null,
    });
  });

  it('a 409 shows the busy copy and does not start a run', async () => {
    const session: ChatSession = {
      id: 'chat-409',
      title: 'New chat',
      context: null,
      created_at: '2026-12-09T18:00:00+05:30',
      updated_at: '2026-12-09T18:00:00+05:30',
      message_count: 0,
    };
    const source: ChatSource = {
      status: async () => ({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: true }),
      listSessions: async () => ({ sessions: [session], next_cursor: null }),
      createSession: async () => session,
      getSession: async () => ({ session, messages: [] }),
      renameSession: async () => session,
      deleteSession: async () => undefined,
      send: throwingSend(new BusyError('This chat is already answering.', 409)),
      suggestions: async () => [],
    };
    await renderChat({ source, path: `/assistant/${session.id}` });

    await click('Send');
    await waitForText('This chat is already answering.');
    expect(screen.getByTestId('phase')).toHaveTextContent('idle');
    expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).toBeNull();
  });

  it('done writes the messages into the session cache', async () => {
    const inner = createSampleChatSource();
    const session = await inner.createSession(null);
    const { client } = await renderChat({ source: inner, path: `/assistant/${session.id}` });
    client.setQueryData<ChatSessionDetail>(['chat', 'session', session.id], {
      session,
      messages: [],
    });

    await click('Send');
    await flushTurn();

    const cached = client.getQueryData<ChatSessionDetail>(['chat', 'session', session.id]);
    expect(cached?.messages).toHaveLength(2);
    expect(cached?.messages[0]?.role).toBe('user');
    expect(cached?.messages[0]?.text).toBe(QUESTION);
    expect(cached?.messages[1]?.role).toBe('assistant');
    expect(cached?.messages[1]?.status).toBe('complete');
  });

  describe('creating the chat on the first message fails', () => {
    it('a 401 reports the session expired, shows nothing, and send() does not reject', async () => {
      const toastError = vi.spyOn(toast, 'error');
      const client = createTestClient();
      client.setQueryData(['me'], { username: 'alex' });
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      await renderChat({ source: sourceWithCreateFailure(new AuthError()), path: '/assistant', client });

      await click('Send tracked');
      await act(async () => {
        await Promise.resolve();
      });

      expect(screen.getByTestId('outcome')).toHaveTextContent('resolved');
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['me'] });
      expect(toastError).not.toHaveBeenCalled();
      expect(screen.getByTestId('path')).toHaveTextContent('/assistant');
      expect(JSON.parse(window.sessionStorage.getItem(PENDING_DRAFT_KEY) ?? 'null')).toEqual({
        sessionId: null,
        text: QUESTION,
        context: null,
      });
    });

    it('a busy answer shows the server detail, and send() does not reject', async () => {
      const toastError = vi.spyOn(toast, 'error');
      await renderChat({
        source: sourceWithCreateFailure(new BusyError('Too many chats are open.', 429)),
        path: '/assistant',
      });

      await click('Send tracked');
      await act(async () => {
        await Promise.resolve();
      });

      expect(screen.getByTestId('outcome')).toHaveTextContent('resolved');
      expect(toastError).toHaveBeenCalledWith('Too many chats are open.');
      expect(screen.getByTestId('path')).toHaveTextContent('/assistant');
    });

    it('a busy answer with no detail falls back to the busy copy', async () => {
      const toastError = vi.spyOn(toast, 'error');
      await renderChat({ source: sourceWithCreateFailure(new BusyError('', 429)), path: '/assistant' });

      await click('Send tracked');
      await act(async () => {
        await Promise.resolve();
      });

      expect(screen.getByTestId('outcome')).toHaveTextContent('resolved');
      expect(toastError).toHaveBeenCalledWith(BUSY_FALLBACK);
    });

    it("any other failure says the answer couldn't start, and send() does not reject", async () => {
      const toastError = vi.spyOn(toast, 'error');
      const client = createTestClient();
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      await renderChat({ source: sourceWithCreateFailure(new Error('Failed to fetch')), path: '/assistant', client });

      await click('Send tracked');
      await act(async () => {
        await Promise.resolve();
      });

      expect(screen.getByTestId('outcome')).toHaveTextContent('resolved');
      expect(toastError).toHaveBeenCalledWith("The answer couldn't start. Try again.");
      expect(toastError).toHaveBeenCalledWith(SEND_FAILED);
      expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['me'] });
      expect(screen.getByTestId('path')).toHaveTextContent('/assistant');
    });
  });
});

const encoder = new TextEncoder();

function sseFrame(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function makeMessage(over: Partial<ChatMessage>): ChatMessage {
  return {
    id: 'msg-1',
    role: 'user',
    text: 'Hello',
    status: 'complete',
    steps: [],
    sources: [],
    context: null,
    created_at: '2026-12-09T18:00:00+05:30',
    elapsed_ms: null,
    ...over,
  };
}

describe('ChatRunProvider over HTTP source', () => {
  beforeEach(() => {
    vi.spyOn(dataSource, 'me').mockResolvedValue({ username: 'alex', role: 'reader', predictions: true });
    resetChatRuns();
    vi.useRealTimers();
    toast.dismiss();
  });

  afterEach(() => {
    act(() => {
      resetChatRuns();
      toast.dismiss();
    });
    vi.restoreAllMocks();
  });

  it('stop mid-stream refreshes the chat list and keeps the stored stopped turn visible on the next send', async () => {
    const serverSession: ChatSession = {
      id: 'http-chat-1',
      title: 'New chat',
      context: null,
      created_at: '2026-12-09T18:00:00+05:30',
      updated_at: '2026-12-09T18:00:00+05:30',
      message_count: 0,
    };
    const storedMessages: ChatMessage[] = [];
    let sessionCreated = false;
    let turn = 0;

    const u1 = makeMessage({ id: 'u1', role: 'user', text: 'First question' });
    const a1Stopped = makeMessage({
      id: 'a1',
      role: 'assistant',
      text: 'Partial HTTP answer',
      status: 'stopped',
      elapsed_ms: 420,
    });
    const u2 = makeMessage({ id: 'u2', role: 'user', text: 'Second question' });
    const a2Done = makeMessage({
      id: 'a2',
      role: 'assistant',
      text: 'Complete second answer',
      status: 'complete',
      elapsed_ms: 300,
    });

    const fetchFn = vi.fn<typeof fetch>(async (input, init) => {
      const url = urlOf(input);
      if (url.endsWith('/api/chat/status')) {
        return new Response(
          JSON.stringify({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/chat/sessions') && init?.method === 'POST') {
        sessionCreated = true;
        return new Response(JSON.stringify(serverSession), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/chat/sessions')) {
        return new Response(
          JSON.stringify({ sessions: sessionCreated ? [{ ...serverSession }] : [], next_cursor: null }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith(`/api/chat/sessions/${serverSession.id}`) && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({ session: { ...serverSession }, messages: [...storedMessages] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith(`/api/chat/sessions/${serverSession.id}/messages`) && init?.method === 'POST') {
        turn += 1;
        if (turn === 1) {
          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(sseFrame('accepted', { user_message: u1, assistant_message_id: 'a1' }));
              controller.enqueue(sseFrame('status', { phase: 'writing' }));
              controller.enqueue(sseFrame('token', { text: 'Partial HTTP answer' }));
              init.signal?.addEventListener(
                'abort',
                () => {
                  serverSession.title = 'First question';
                  serverSession.message_count = 2;
                  storedMessages.splice(0, storedMessages.length, u1, a1Stopped);
                },
                { once: true },
              );
            },
          });
          return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        }

        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(sseFrame('accepted', { user_message: u2, assistant_message_id: 'a2' }));
            controller.enqueue(sseFrame('token', { text: 'Complete second answer' }));
            controller.enqueue(sseFrame('done', { message: a2Done }));
            controller.close();
          },
        });
        storedMessages.push(u2, a2Done);
        serverSession.message_count = storedMessages.length;
        return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }
      throw new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
    });

    const httpSource = createHttpChatSource('http://api.test', fetchFn);
    const client = createTestClient();

    const { container } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/assistant']}>
          <ChatSourceProvider source={httpSource}>
            <ChatRunProvider>
              <ChatsPanel />
              <Routes>
                <Route path="/assistant" element={<Assistant />} />
                <Route path="/assistant/:sessionId" element={<Assistant />} />
              </Routes>
            </ChatRunProvider>
          </ChatSourceProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const box = await screen.findByLabelText(COMPOSER_LABEL);
    fireEvent.change(box, { target: { value: 'First question' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await screen.findByText('Partial HTTP answer');
    expect(screen.getByRole('link', { name: 'New chat' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(container.querySelector('[data-run-phase="stopped"]')).not.toBeNull());
    await waitFor(() => expect(screen.getByRole('link', { name: 'First question' })).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(COMPOSER_LABEL), { target: { value: 'Second question' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await screen.findByText('Complete second answer');
    const stoppedTurn = container.querySelector('[data-run-phase="stopped"]') as HTMLElement;
    expect(stoppedTurn).not.toBeNull();
    expect(within(stoppedTurn).getByText(STOPPED)).toBeInTheDocument();
    expect(stoppedTurn).toHaveTextContent('Partial HTTP answer');
    expect(screen.getAllByText('First question').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Second question')).toBeInTheDocument();
  });

  it.each(['ended_without_final', 'thrown_after_accepted'] as const)(
    '%s over HTTP refreshes the session and keeps the stored failed turn on the next send',
    async (mode) => {
      const serverSession: ChatSession = {
        id: 'http-cut-1',
        title: 'New chat',
        context: null,
        created_at: '2026-12-09T18:00:00+05:30',
        updated_at: '2026-12-09T18:00:00+05:30',
        message_count: 0,
      };
      const storedMessages: ChatMessage[] = [];
      let turn = 0;

      const u1 = makeMessage({ id: 'u1', role: 'user', text: 'Cut question' });
      const a1Failed = makeMessage({
        id: 'a1',
        role: 'assistant',
        text: 'Before cut',
        status: 'failed',
        elapsed_ms: 210,
      });
      const u2 = makeMessage({ id: 'u2', role: 'user', text: 'Retry question' });
      const a2Done = makeMessage({
        id: 'a2',
        role: 'assistant',
        text: 'Recovered answer',
        status: 'complete',
        elapsed_ms: 250,
      });

      const fetchFn = vi.fn<typeof fetch>(async (input, init) => {
        const url = urlOf(input);
        if (url.endsWith('/api/chat/status')) {
          return new Response(
            JSON.stringify({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: true }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/chat/sessions')) {
          return new Response(JSON.stringify({ sessions: [{ ...serverSession }], next_cursor: null }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith(`/api/chat/sessions/${serverSession.id}`) && (!init?.method || init.method === 'GET')) {
          return new Response(
            JSON.stringify({ session: { ...serverSession }, messages: [...storedMessages] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith(`/api/chat/sessions/${serverSession.id}/messages`) && init?.method === 'POST') {
          turn += 1;
          if (turn === 1) {
            serverSession.title = 'Cut question';
            serverSession.message_count = 2;
            storedMessages.splice(0, storedMessages.length, u1, a1Failed);
            let step = 0;
            const body = new ReadableStream<Uint8Array>({
              pull(controller) {
                if (step === 0) {
                  step += 1;
                  controller.enqueue(sseFrame('accepted', { user_message: u1, assistant_message_id: 'a1' }));
                  controller.enqueue(sseFrame('token', { text: 'Before cut' }));
                  if (mode === 'ended_without_final') controller.close();
                  return;
                }
                controller.error(new Error('stream broke'));
              },
            });
            return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
          }

          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(sseFrame('accepted', { user_message: u2, assistant_message_id: 'a2' }));
              controller.enqueue(sseFrame('token', { text: 'Recovered answer' }));
              controller.enqueue(sseFrame('done', { message: a2Done }));
              controller.close();
            },
          });
          storedMessages.push(u2, a2Done);
          serverSession.message_count = storedMessages.length;
          return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        }
        throw new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
      });

      const httpSource = createHttpChatSource('http://api.test', fetchFn);
      const client = createTestClient();

      render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[`/assistant/${serverSession.id}`]}>
            <ChatSourceProvider source={httpSource}>
              <ChatRunProvider>
                <ChatsPanel />
                <Routes>
                  <Route path="/assistant/:sessionId" element={<Assistant />} />
                </Routes>
              </ChatRunProvider>
            </ChatSourceProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await screen.findByRole('link', { name: 'New chat' });
      fireEvent.change(screen.getByLabelText(COMPOSER_LABEL), { target: { value: 'Cut question' } });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));

      await waitFor(() => expect(screen.getByRole('link', { name: 'Cut question' })).toBeInTheDocument());
      await waitFor(() => expect(client.getQueryData<ChatSessionDetail>(['chat', 'session', serverSession.id])?.messages).toHaveLength(2));

      fireEvent.change(screen.getByLabelText(COMPOSER_LABEL), { target: { value: 'Retry question' } });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));

      await screen.findByText('Recovered answer');
      expect(screen.getByText('Before cut')).toBeInTheDocument();
      expect(screen.getByText("This answer didn't finish.")).toBeInTheDocument();
    },
  );

  it('a thrown error before accepted does not invalidate the session or list', async () => {
    const serverSession: ChatSession = {
      id: 'http-500-1',
      title: 'Existing chat',
      context: null,
      created_at: '2026-12-09T18:00:00+05:30',
      updated_at: '2026-12-09T18:00:00+05:30',
      message_count: 0,
    };
    const fetchFn = vi.fn<typeof fetch>(async (input, init) => {
      const url = urlOf(input);
      if (url.endsWith(`/api/chat/sessions/${serverSession.id}/messages`) && init?.method === 'POST') {
        return new Response(JSON.stringify({ detail: 'Server error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
    });

    const httpSource = createHttpChatSource('http://api.test', fetchFn);
    const client = createTestClient();
    client.setQueryData<ChatSessionDetail>(['chat', 'session', serverSession.id], {
      session: serverSession,
      messages: [],
    });
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/assistant/${serverSession.id}`]}>
          <ChatSourceProvider source={httpSource}>
            <ChatRunProvider>
              <Routes>
                <Route path="/assistant/:sessionId" element={<ChatProbe sessionId={serverSession.id} />} />
              </Routes>
            </ChatRunProvider>
          </ChatSourceProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(screen.getByTestId('phase')).toHaveTextContent('failed'));
    expect(invalidate).not.toHaveBeenCalled();
  });
});
