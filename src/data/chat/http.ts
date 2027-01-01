import type {
  ChatEvent,
  ChatSession,
  ChatSessionDetail,
  ChatSessionsResponse,
  ChatStatus,
} from '../contract';
import { NotFoundError, UnavailableError, UsAccessDeniedError } from '../errors';
import { assertOk, expectedUserHeaders, query, readJson, sendRequest } from '../http';
import { US_ACCESS_DENIED_MESSAGE } from '../session';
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
      case 'rewrite':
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

  const usForbidden = (detail: string | null) =>
    new UsAccessDeniedError(detail ?? US_ACCESS_DENIED_MESSAGE);

  const sessionMapping = {
    onNotFound: (detail: string | null) => new NotFoundError(detail ?? 'No such chat.'),
    onForbidden: (detail: string | null) =>
      detail === US_ACCESS_DENIED_MESSAGE ? new UsAccessDeniedError(detail) : null,
    busy: true,
  };

  async function requestJson<T>(
    path: string,
    init: RequestInit,
    options: { hasSessionId?: boolean; isUs?: boolean } = {},
  ): Promise<T> {
    const res = await sendRequest(fetchFn, `${root}${path}`, init);
    const mapping = options.hasSessionId
      ? sessionMapping
      : options.isUs
        ? { onForbidden: usForbidden, busy: true }
        : { busy: true };
    await assertOk(res, mapping);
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
        { isUs: market === 'us' },
      ),

    createSession: (context, market) =>
      requestJson<ChatSession>(
        '/api/chat/sessions',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...expectedUserHeaders() },
          body: JSON.stringify(market === 'us' ? { context, market: 'us' } : { context }),
        },
        { isUs: market === 'us' },
      ),

    getSession: (sessionId) =>
      requestJson<ChatSessionDetail>(
        `/api/chat/sessions/${id(sessionId)}`,
        { headers: { Accept: 'application/json' } },
        { hasSessionId: true },
      ),

    renameSession: (sessionId, title) =>
      requestJson<ChatSession>(
        `/api/chat/sessions/${id(sessionId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...expectedUserHeaders() },
          body: JSON.stringify({ title }),
        },
        { hasSessionId: true },
      ),

    async deleteSession(sessionId) {
      const res = await sendRequest(fetchFn, `${root}/api/chat/sessions/${id(sessionId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', ...expectedUserHeaders() },
        body: '{}',
      });
      await assertOk(res, sessionMapping);
    },

    suggestions: async (sessionId, messageId, signal) => {
      const body = await requestJson<unknown>(
        `/api/chat/sessions/${id(sessionId)}/messages/${id(messageId)}/suggestions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...expectedUserHeaders() },
          body: '{}',
          signal,
        },
        { hasSessionId: true },
      );
      if (!isPlainRecord(body) || !Array.isArray(body.suggestions)) return [];
      return body.suggestions
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item !== '')
        .slice(0, 3);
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
