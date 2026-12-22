import { describe, expect, it } from 'vitest';
import { parseSse } from './sse';

const encoder = new TextEncoder();

function streamFromChunks(chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<Array<{ event: string; data: string }>> {
  const events: Array<{ event: string; data: string }> = [];
  for await (const ev of parseSse(stream)) {
    events.push(ev);
  }
  return events;
}

describe('parseSse', () => {
  it('parses events split across chunks', async () => {
    const events = await collect(
      streamFromChunks([
        'event: stat',
        'us\ndata: {"phase":',
        '"thinking"}\n\nevent: token\n',
        'data: {"text":"₹1,2',
        '34.50"}\n\n',
      ]),
    );

    expect(events).toEqual([
      { event: 'status', data: '{"phase":"thinking"}' },
      { event: 'token', data: '{"text":"₹1,234.50"}' },
    ]);
  });

  it('parses multi-byte UTF-8 characters split across chunks', async () => {
    const full = encoder.encode('event: token\ndata: {"text":"₹100 — up"}\n\n');
    const splitAt = full.indexOf(0xe2) + 1; // middle of 3-byte UTF-8 sequence for ₹
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(full.slice(0, splitAt));
        controller.enqueue(full.slice(splitAt));
        controller.close();
      },
    });

    expect(await collect(stream)).toEqual([{ event: 'token', data: '{"text":"₹100 — up"}' }]);
  });

  it('joins multi-line data', async () => {
    const events = await collect(
      streamFromChunks([
        'event: token\n',
        'data: line one\n',
        'data:  line two\n',
        'data:\n',
        'data: line four\n\n',
      ]),
    );

    expect(events).toEqual([
      { event: 'token', data: 'line one\n line two\n\nline four' },
    ]);
  });

  it('ignores comments and keep-alives', async () => {
    const events = await collect(
      streamFromChunks([
        ': keep-alive\n\n',
        ': another comment\n',
        'event: token\n',
        ': mid-event comment\n',
        'data: {"text":"ok"}\n\n',
        ': ping\n\n',
      ]),
    );

    expect(events).toEqual([{ event: 'token', data: '{"text":"ok"}' }]);
  });

  it('handles CRLF', async () => {
    const events = await collect(
      streamFromChunks([
        'event: status\r',
        '\ndata: {"phase":"thinking"}\r\n\r',
        '\nevent: token\r\ndata: {"text":"hi"}\r\n\r\n',
      ]),
    );

    expect(events).toEqual([
      { event: 'status', data: '{"phase":"thinking"}' },
      { event: 'token', data: '{"text":"hi"}' },
    ]);
  });

  it('ends cleanly when the stream closes mid-event', async () => {
    const events = await collect(
      streamFromChunks([
        'event: token\ndata: {"text":"complete"}\n\n',
        'event: token\ndata: {"text":"partial"}\n',
      ]),
    );

    expect(events).toEqual([{ event: 'token', data: '{"text":"complete"}' }]);
  });

  it('defaults event name to message when omitted and skips blocks without data', async () => {
    const events = await collect(
      streamFromChunks([
        'event: orphan\n\n',
        'data: hello\n\n',
      ]),
    );

    expect(events).toEqual([{ event: 'message', data: 'hello' }]);
  });
});
