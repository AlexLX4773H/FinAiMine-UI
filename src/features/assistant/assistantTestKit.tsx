import { act, screen } from '@testing-library/react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { vi } from 'vitest';
import { createSampleChatSource } from '../../data/chat/sample';
import type { ChatSource } from '../../data/chat/types';
import type { ChatEvent, ChatMessage, ChatStatus } from '../../data/contract';
import Assistant from '../../pages/Assistant';
import { createTestClient, renderApp } from '../../test/harness';

export const READY: ChatStatus = { provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: true };

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="path">{`${location.pathname}${location.search}`}</div>;
}

function NavButtons() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => void navigate('/elsewhere')}>
        Go elsewhere
      </button>
      <button type="button" onClick={() => void navigate('/assistant/sample-chat-1')}>
        Back to the chat
      </button>
    </>
  );
}

/** The two routes the page lives on, another page to leave for, and the current location printed. */
export function PageRoutes() {
  return (
    <>
      <LocationProbe />
      <NavButtons />
      <Routes>
        <Route path="/assistant" element={<Assistant />} />
        <Route path="/assistant/:sessionId" element={<Assistant />} />
        <Route path="/elsewhere" element={<p>Elsewhere</p>} />
      </Routes>
    </>
  );
}

// Standalone chat tests omit AuthGate and must not depend on the developer's /api/me.
export function chatTestClient() {
  const client = createTestClient();
  client.setQueryDefaults(['me'], { staleTime: Infinity });
  client.setQueryData(['me'], { username: 'alex', role: 'reader', predictions: true });
  return client;
}

export async function mountPage(path = '/assistant', chatSource?: ChatSource) {
  return renderApp(<PageRoutes />, { path, chatSource, client: chatTestClient() });
}

/** Fake timers are switched on after the first render: `renderApp` waits on real timers. */
export function useSampleClock() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date('2026-12-09T12:30:00Z'));
}

export async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const ENDED = new Set(['done', 'stopped', 'failed']);

/** Runs the clock in small steps until the last turn on screen reaches an end state. */
export async function finishTurn(container: HTMLElement) {
  for (let i = 0; i < 400; i += 1) {
    await advance(25);
    const turns = container.querySelectorAll('[data-run-phase]');
    const last = turns[turns.length - 1];
    if (last && ENDED.has(last.getAttribute('data-run-phase') ?? '')) return;
  }
  throw new Error('the turn never ended');
}

export function liveText(): string {
  return screen.getByTestId('assistant-live').textContent ?? '';
}

export interface SpySource extends ChatSource {
  createSession: ReturnType<typeof vi.fn<ChatSource['createSession']>>;
  send: ReturnType<typeof vi.fn<ChatSource['send']>>;
  suggestions: ReturnType<typeof vi.fn<ChatSource['suggestions']>>;
}

/** A sample source that records its calls. `send` can be replaced; `status` defaults to a ready model. */
export function spySource(overrides: Partial<ChatSource> = {}): SpySource {
  const inner = createSampleChatSource();
  return {
    status: async () => READY,
    listSessions: (cursor) => inner.listSessions(cursor),
    getSession: (id) => inner.getSession(id),
    renameSession: (id, title) => inner.renameSession(id, title),
    deleteSession: (id) => inner.deleteSession(id),
    ...overrides,
    createSession: vi.fn(overrides.createSession ?? ((context) => inner.createSession(context))),
    send: vi.fn(overrides.send ?? ((id, text, context, signal) => inner.send(id, text, context, signal))),
    suggestions: vi.fn(overrides.suggestions ?? ((sessionId, messageId) => inner.suggestions(sessionId, messageId))),
  };
}

/** A `send` that yields the given events and ends. */
export function scripted(events: ChatEvent[]): ChatSource['send'] {
  return () =>
    (async function* () {
      await Promise.resolve();
      for (const event of events) yield event;
    })();
}

export function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'm-1',
    role: 'user',
    text: 'What is RELIANCE doing?',
    status: 'complete',
    steps: [],
    sources: [],
    context: null,
    created_at: '2026-12-09T10:00:00+05:30',
    elapsed_ms: null,
    ...overrides,
  };
}
