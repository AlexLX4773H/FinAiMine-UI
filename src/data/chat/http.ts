import type {
  ChatEvent,
  ChatSession,
  ChatSessionDetail,
  ChatSessionsResponse,
  ChatStatus,
} from '../contract';
import { NotFoundError, UnavailableError } from '../errors';
import { assertOk, expectedUserHeaders, query, readJson, sendRequest } from '../http';
import { parseSse } from './sse';
import type { ChatSource } from './types';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createHttpChatSource(baseUrl: string, fetchFn: typeof fetch = fetch): ChatSource {
  const root = baseUrl.replace(/\/+$/, '');
  const id = encodeURIComponent;
  const warned = new Set<string>();

  function warnOnce(key: string, message: string) {
    if (import.meta.env.DEV && import.meta.env.MODE !== 'test' && !warned.has(key)) {
      warned.add(key);
      console.warn(message);
    }
  }

  function parseEvent(rawEvent: string, rawData: string): ChatEvent | null {
    switch (rawEvent) {
      case 'accepted':
      case 'status':
      case 'step':
      case 'reasoning':
      case 'token':
      case 'title':
      case 'done':
      case 'error':
        break;
      default:
        warnOnce(`unknown:${rawEvent}`, `Ignoring unknown chat SSE event "${rawEvent}".`);
        return null;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      warnOnce(`json:${rawEvent}`, `Ignoring chat SSE "${rawEvent}" event with non-JSON data.`);
      return null;
    }
    if (!isPlainRecord(parsed)) {
      warnOnce(`shape:${rawEvent}`, `Ignoring chat SSE "${rawEvent}" event with unexpected payload.`);
      return null;
    }
    return { event: rawEvent, data: parsed } as ChatEvent;
  }

  const sessionMapping = {
    onNotFound: (detail: string | null) => new NotFoundError(detail ?? 'No such chat.'),
    busy: true,
  };

  async function requestJson<T>(path: string, init: RequestInit, hasSessionId = false): Promise<T> {
    const res = await sendRequest(fetchFn, `${root}${path}`, init);
    await assertOk(res, hasSessionId ? sessionMapping : { busy: true });
    return readJson<T>(res);
  }

  return {
    status: () =>
      requestJson<ChatStatus>('/api/chat/status', {
        headers: { Accept: 'application/json' },
      }),

    listSessions: (cursor, market) =>
      requestJson<ChatSessionsResponse>(
        `/api/chat/sessions${query([
          ['cursor', cursor],
          ['market', market === 'us' ? 'us' : undefined],
        ])}`,
        { headers: { Accept: 'application/json' } },
      ),

    createSession: (context, market) =>
      requestJson<ChatSession>('/api/chat/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...expectedUserHeaders() },
        body: JSON.stringify(market === 'us' ? { context, market: 'us' } : { context }),
      }),

    getSession: (sessionId) =>
      requestJson<ChatSessionDetail>(
        `/api/chat/sessions/${id(sessionId)}`,
        { headers: { Accept: 'application/json' } },
        true,
      ),

    renameSession: (sessionId, title) =>
      requestJson<ChatSession>(
        `/api/chat/sessions/${id(sessionId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...expectedUserHeaders() },
          body: JSON.stringify({ title }),
        },
        true,
      ),

    async deleteSession(sessionId) {
      const res = await sendRequest(fetchFn, `${root}/api/chat/sessions/${id(sessionId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', ...expectedUserHeaders() },
        body: '{}',
      });
      await assertOk(res, sessionMapping);
    },

    async *send(sessionId, text, context, signal) {
      if (signal.aborted) return;

      let res: Response;
      try {
        res = await sendRequest(fetchFn, `${root}/api/chat/sessions/${id(sessionId)}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...expectedUserHeaders() },
          body: JSON.stringify({ text, context }),
          signal,
        });
      } catch (cause) {
        if (signal.aborted) return;
        throw cause;
      }
      if (signal.aborted) return;

      await assertOk(res, sessionMapping);
      if (signal.aborted) return;

      if (!res.body) {
        throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status);
      }

      try {
        for await (const raw of parseSse(res.body, signal)) {
          if (signal.aborted) return;
          const parsed = parseEvent(raw.event, raw.data);
          if (parsed) yield parsed;
        }
      } catch (cause) {
        if (signal.aborted) return;
        if (cause instanceof UnavailableError) throw cause;
        throw new UnavailableError(undefined, res.status, cause);
      }
    },
  };
}
