import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, useState, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppToaster } from '../../app/layout/AppToaster';
import { ChatSourceProvider } from '../../data/chat/ChatSourceContext';
import { createSampleChatSource } from '../../data/chat/sample';
import type { ChatSource } from '../../data/chat/types';
import type { ChatEvent, ChatSession, ChatSessionDetail } from '../../data/contract';
import { AuthError, BusyError } from '../../data/errors';
import { ChatRunProvider, resetChatRuns } from './ChatRunProvider';
import { BUSY_FALLBACK, SEND_FAILED } from './copy';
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
    if (screen.queryByText('Answer ready')) return;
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
    toast.dismiss();
  });

  afterEach(() => {
    act(() => {
      resetChatRuns();
      toast.dismiss();
    });
    vi.restoreAllMocks();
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

  it('deleting a running chat aborts it', async () => {
    const signals: AbortSignal[] = [];
    const inner = createSampleChatSource();
    const session = await inner.createSession(null);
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

    await click('Delete');
    await act(async () => {
      await Promise.resolve();
    });
    expect(signals[0]?.aborted).toBe(true);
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
    };
    await renderChat({ source, path: `/assistant/${session.id}` });

    await click('Send');
    await waitForText('This chat is already answering.');
    expect(screen.getByTestId('phase')).toHaveTextContent('idle');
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

    it('any other failure says the answer could not start, and send() does not reject', async () => {
      const toastError = vi.spyOn(toast, 'error');
      const client = createTestClient();
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      await renderChat({ source: sourceWithCreateFailure(new Error('Failed to fetch')), path: '/assistant', client });

      await click('Send tracked');
      await act(async () => {
        await Promise.resolve();
      });

      expect(screen.getByTestId('outcome')).toHaveTextContent('resolved');
      expect(toastError).toHaveBeenCalledWith(SEND_FAILED);
      expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['me'] });
      expect(screen.getByTestId('path')).toHaveTextContent('/assistant');
    });
  });
});
