import { createElement } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ChatEvent, ChatMessage, ChatSession } from '../contract';
import { AuthError, BusyError, NotFoundError, UnavailableError, UsAccessDeniedError } from '../errors';
import { urlOf } from '../../test/urlOf';
import { ChatSourceProvider, useChatSource } from './ChatSourceContext';
import { createHttpChatSource } from './http';
import { chatSource } from './source';

const BASE = 'http://api.test';
const encoder = new TextEncoder();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function sseResponse(frames: string[], status = 200): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) {
        controller.enqueue(encoder.encode(frame));
      }
      controller.close();
    },
  });
  return new Response(body, { status, headers: { 'Content-Type': 'text/event-stream' } });
}

function stub(response: Response | (() => Promise<Response>)) {
  return vi.fn<typeof fetch>(async () => (typeof response === 'function' ? response() : response));
}

function sampleSession(over: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 'chat-1',
    title: 'New chat',
    context: null,
    created_at: '2026-12-09T18:00:00+05:30',
    updated_at: '2026-12-09T18:00:00+05:30',
    message_count: 0,
    ...over,
  };
}

function sampleMessage(over: Partial<ChatMessage> = {}): ChatMessage {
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

async function collect(iter: AsyncIterable<ChatEvent>): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const ev of iter) events.push(ev);
  return events;
}

describe('createHttpChatSource', () => {
  it('sends credentials and JSON on every write', async () => {
    const fetchFn = vi.fn<typeof fetch>(async (input, init) => {
      const url = urlOf(input);
      if (init?.method === 'POST' && url.endsWith('/sessions')) {
        return json(sampleSession({ context: { kind: 'stock', symbol: 'RELIANCE' } }), 201);
      }
      if (init?.method === 'PATCH') {
        return json(sampleSession({ title: 'Renamed' }));
      }
      if (init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (init?.method === 'POST' && url.endsWith('/messages')) {
        return sseResponse([]);
      }
      return json({});
    });

    const source = createHttpChatSource(`${BASE}/`, fetchFn);

    await source.createSession({ kind: 'stock', symbol: 'RELIANCE' });
    await source.renameSession('chat 1', 'Renamed');
    await source.deleteSession('chat 1');
    await collect(source.send('chat 1', 'Hi', { kind: 'watchlist' }, new AbortController().signal));

    expect(fetchFn).toHaveBeenCalledTimes(4);

    const [createCall, renameCall, deleteCall, sendCall] = fetchFn.mock.calls;

    expect(urlOf(createCall[0])).toBe(`${BASE}/api/chat/sessions`);
    expect(createCall[1]?.method).toBe('POST');
    expect(createCall[1]?.credentials).toBe('include');
    expect(new Headers(createCall[1]?.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(createCall[1]?.body as string)).toEqual({ context: { kind: 'stock', symbol: 'RELIANCE' } });

    expect(urlOf(renameCall[0])).toBe(`${BASE}/api/chat/sessions/chat%201`);
    expect(renameCall[1]?.method).toBe('PATCH');
    expect(renameCall[1]?.credentials).toBe('include');
    expect(new Headers(renameCall[1]?.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(renameCall[1]?.body as string)).toEqual({ title: 'Renamed' });

    expect(urlOf(deleteCall[0])).toBe(`${BASE}/api/chat/sessions/chat%201`);
    expect(deleteCall[1]?.method).toBe('DELETE');
    expect(deleteCall[1]?.credentials).toBe('include');
    expect(new Headers(deleteCall[1]?.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(deleteCall[1]?.body as string)).toEqual({});

    expect(urlOf(sendCall[0])).toBe(`${BASE}/api/chat/sessions/chat%201/messages`);
    expect(sendCall[1]?.method).toBe('POST');
    expect(sendCall[1]?.credentials).toBe('include');
    const sendHeaders = new Headers(sendCall[1]?.headers);
    expect(sendHeaders.get('Content-Type')).toBe('application/json');
    expect(sendHeaders.get('Accept')).toBe('text/event-stream');
    expect(JSON.parse(sendCall[1]?.body as string)).toEqual({ text: 'Hi', context: { kind: 'watchlist' } });
  });

  it('builds the read endpoints with credentials and cursor query', async () => {
    const fetchFn = vi.fn<typeof fetch>(async (input) => {
      const url = urlOf(input);
      if (url.endsWith('/status')) {
        return json({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: false });
      }
      if (url.includes('/sessions?')) {
        return json({ sessions: [sampleSession()], next_cursor: null });
      }
      if (url.endsWith('/sessions')) {
        return json({ sessions: [], next_cursor: 'cur-1' });
      }
      return json({ session: sampleSession(), messages: [] });
    });

    const source = createHttpChatSource(BASE, fetchFn);
    expect(await source.status()).toEqual({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: false });
    expect(await source.listSessions()).toEqual({ sessions: [], next_cursor: 'cur-1' });
    await source.listSessions('cur=1');
    await source.getSession('chat/1');

    expect(urlOf(fetchFn.mock.calls[0][0])).toBe(`${BASE}/api/chat/status`);
    expect(urlOf(fetchFn.mock.calls[1][0])).toBe(`${BASE}/api/chat/sessions`);
    expect(urlOf(fetchFn.mock.calls[2][0])).toBe(`${BASE}/api/chat/sessions?cursor=cur%3D1`);
    expect(urlOf(fetchFn.mock.calls[3][0])).toBe(`${BASE}/api/chat/sessions/chat%2F1`);
    for (const call of fetchFn.mock.calls) {
      expect(call[1]?.credentials).toBe('include');
    }
  });

  it('maps 401/404/409/429 before streaming', async () => {
    const signal = new AbortController().signal;

    const authSource = createHttpChatSource(BASE, stub(json({ detail: 'login required' }, 401)));
    await expect(collect(authSource.send('c1', 'hi', null, signal))).rejects.toBeInstanceOf(AuthError);

    const notFoundSource = createHttpChatSource(BASE, stub(json({ detail: 'No such chat.' }, 404)));
    const err404 = await collect(notFoundSource.send('c1', 'hi', null, signal)).catch((e: unknown) => e);
    expect(err404).toBeInstanceOf(NotFoundError);
    expect((err404 as NotFoundError).detail).toBe('No such chat.');

    const conflictSource = createHttpChatSource(BASE, stub(json({ detail: 'This chat is already answering.' }, 409)));
    const err409 = await collect(conflictSource.send('c1', 'hi', null, signal)).catch((e: unknown) => e);
    expect(err409).toBeInstanceOf(BusyError);
    expect((err409 as BusyError).detail).toBe('This chat is already answering.');

    const limitSource = createHttpChatSource(
      BASE,
      stub(json({ detail: 'The assistant is busy. Try again in a minute.' }, 429)),
    );
    const err429 = await collect(limitSource.send('c1', 'hi', null, signal)).catch((e: unknown) => e);
    expect(err429).toBeInstanceOf(BusyError);
    expect((err429 as BusyError).detail).toBe('The assistant is busy. Try again in a minute.');

    const badBodySource = createHttpChatSource(BASE, stub(json({ detail: 'bad body' }, 422)));
    const err422 = await collect(badBodySource.send('c1', 'hi', null, signal)).catch((e: unknown) => e);
    expect(err422).toBeInstanceOf(UnavailableError);
    expect((err422 as UnavailableError).status).toBe(422);

    const downSource = createHttpChatSource(BASE, stub(json({ detail: 'err' }, 503)));
    const err503 = await collect(downSource.send('c1', 'hi', null, signal)).catch((e: unknown) => e);
    expect(err503).toBeInstanceOf(UnavailableError);
    expect((err503 as UnavailableError).status).toBe(503);
  });

  it('yields typed events in order', async () => {
    const userMsg = sampleMessage({ id: 'u1', text: 'How is RELIANCE?' });
    const doneMsg = sampleMessage({
      id: 'a1',
      role: 'assistant',
      text: 'RELIANCE rose +1.20%.',
      steps: [
        {
          id: 's1',
          tool: 'get_stock',
          label: 'Reading RELIANCE',
          state: 'done',
          source: 'gold_stock_features',
          as_of: '2026-12-09',
        },
      ],
      sources: [{ table: 'gold_stock_features', as_of: '2026-12-09' }],
      elapsed_ms: 1400,
    });

    const frames = [
      `event: accepted\ndata: ${JSON.stringify({ user_message: userMsg, assistant_message_id: 'a1' })}\n\n`,
      `event: status\ndata: ${JSON.stringify({ phase: 'thinking' })}\n\n`,
      `event: step\ndata: ${JSON.stringify({ id: 's1', tool: 'get_stock', label: 'Reading RELIANCE', state: 'running', source: null, as_of: null })}\n\n`,
      `event: step\ndata: ${JSON.stringify(doneMsg.steps[0])}\n\n`,
      `event: status\ndata: ${JSON.stringify({ phase: 'writing' })}\n\n`,
      `event: reasoning\ndata: ${JSON.stringify({ text: 'Checking close' })}\n\n`,
      `event: token\ndata: ${JSON.stringify({ text: 'RELIANCE rose ' })}\n\n`,
      `event: token\ndata: ${JSON.stringify({ text: '+1.20%.' })}\n\n`,
      `event: title\ndata: ${JSON.stringify({ title: 'How is RELIANCE?' })}\n\n`,
      `event: done\ndata: ${JSON.stringify({ message: doneMsg })}\n\n`,
    ];

    const source = createHttpChatSource(BASE, stub(sseResponse(frames)));
    const events = await collect(source.send('chat-1', 'How is RELIANCE?', null, new AbortController().signal));

    expect(events).toEqual([
      { event: 'accepted', data: { user_message: userMsg, assistant_message_id: 'a1' } },
      { event: 'status', data: { phase: 'thinking' } },
      {
        event: 'step',
        data: { id: 's1', tool: 'get_stock', label: 'Reading RELIANCE', state: 'running', source: null, as_of: null },
      },
      { event: 'step', data: doneMsg.steps[0] },
      { event: 'status', data: { phase: 'writing' } },
      { event: 'reasoning', data: { text: 'Checking close' } },
      { event: 'token', data: { text: 'RELIANCE rose ' } },
      { event: 'token', data: { text: '+1.20%.' } },
      { event: 'title', data: { title: 'How is RELIANCE?' } },
      { event: 'done', data: { message: doneMsg } },
    ]);
  });

  it('skips an unknown event name', async () => {
    const frames = [
      'event: debug_trace\ndata: {"info":"internal"}\n\n',
      'event: token\ndata: not-json\n\n',
      `event: token\ndata: ${JSON.stringify({ text: 'ok' })}\n\n`,
      'event: message\ndata: "primitive"\n\n',
      `event: error\ndata: ${JSON.stringify({ code: 'timeout', message: 'Timed out', partial: null })}\n\n`,
    ];

    const source = createHttpChatSource(BASE, stub(sseResponse(frames)));
    const events = await collect(source.send('chat-1', 'hi', null, new AbortController().signal));

    expect(events).toEqual([
      { event: 'token', data: { text: 'ok' } },
      { event: 'error', data: { code: 'timeout', message: 'Timed out', partial: null } },
    ]);
  });

  it('aborting the signal stops iteration', async () => {
    const ac = new AbortController();
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
        controller.enqueue(encoder.encode(`event: token\ndata: ${JSON.stringify({ text: 'first' })}\n\n`));
        // Leave the stream open without closing to verify abort unblocks the reader.
      },
    });

    const source = createHttpChatSource(BASE, stub(new Response(body, { status: 200 })));
    const received: ChatEvent[] = [];

    const run = (async () => {
      for await (const ev of source.send('chat-1', 'hi', null, ac.signal)) {
        received.push(ev);
        ac.abort();
      }
    })();

    await run;
    expect(received).toEqual([{ event: 'token', data: { text: 'first' } }]);
    expect(streamController).toBeDefined();
  });

  it('ChatSourceProvider injects a custom source and defaults to chatSource', () => {
    const fake = createHttpChatSource(BASE, stub(json({})));
    function Probe({ expectDefault }: { expectDefault?: boolean }) {
      const resolved = useChatSource();
      const expected = expectDefault ? chatSource : fake;
      return createElement('span', { 'data-testid': 'match' }, resolved === expected ? 'yes' : 'no');
    }

    const { rerender } = render(createElement(ChatSourceProvider, { source: fake, children: createElement(Probe) }));
    expect(screen.getByTestId('match')).toHaveTextContent('yes');

    rerender(createElement(ChatSourceProvider, { children: createElement(Probe, { expectDefault: true }) }));
    expect(screen.getByTestId('match')).toHaveTextContent('yes');
  });

  it('maps network errors to UnavailableError and session 404s to NotFoundError', async () => {
    const netDown = createHttpChatSource(
      BASE,
      stub(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(collect(netDown.send('c1', 'hi', null, new AbortController().signal))).rejects.toBeInstanceOf(
      UnavailableError,
    );

    const notFound = createHttpChatSource(BASE, stub(json({ detail: 'No such chat.' }, 404)));
    await expect(notFound.getSession('missing')).rejects.toBeInstanceOf(NotFoundError);
    await expect(notFound.renameSession('missing', 'Title')).rejects.toBeInstanceOf(NotFoundError);
    await expect(notFound.deleteSession('missing')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('maps 403 on US chat list and create to UsAccessDeniedError', async () => {
    const denied = createHttpChatSource(
      BASE,
      stub(json({ detail: 'US stocks are not available to this account.' }, 403)),
    );
    await expect(denied.listSessions(undefined, 'us')).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(denied.createSession(null, 'us')).rejects.toBeInstanceOf(UsAccessDeniedError);
    await expect(denied.listSessions(undefined, 'in')).rejects.toBeInstanceOf(UnavailableError);
    await expect(denied.createSession(null)).rejects.toBeInstanceOf(UnavailableError);
  });

  it('requests next-question suggestions as an empty JSON POST and normalises the list', async () => {
    const fetchFn = stub(json({ suggestions: ['  First? ', 'Second?', '', 'Third?', 'Fourth?'] }));
    const source = createHttpChatSource(BASE, fetchFn);
    await expect(source.suggestions('chat 1', 'msg/2')).resolves.toEqual(['First?', 'Second?', 'Third?']);

    const [url, init] = fetchFn.mock.calls[0];
    expect(urlOf(url)).toBe(`${BASE}/api/chat/sessions/chat%201/messages/msg%2F2/suggestions`);
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('include');
    const headers = new Headers(init?.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('Accept')).toBe('application/json');
    expect(init?.body).toBe('{}');

    const badShape = createHttpChatSource(BASE, stub(json({ suggestions: 'nope' })));
    await expect(badShape.suggestions('c1', 'm1')).resolves.toEqual([]);
    const empty = createHttpChatSource(BASE, stub(json({ suggestions: [] })));
    await expect(empty.suggestions('c1', 'm1')).resolves.toEqual([]);
  });
});
