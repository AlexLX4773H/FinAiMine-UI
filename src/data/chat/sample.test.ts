import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatEvent, ChatMessage } from '../contract';
import { BusyError, NotFoundError } from '../errors';
import { SAMPLE_AS_OF } from '../sample/dates';
import { SAMPLE_ROLE_KEY } from '../sample/role';
import { US_ACCESS_DENIED_MESSAGE } from '../session';
import { createSampleChatSource } from './sample';

const FOUR_PROMPTS = [
  'How did RELIANCE do against the Nifty this year?',
  "Compare the tracked funds' 3-year returns.",
  'What does delivery % tell me?',
  'What are the risks of buying after a big delivery spike?',
] as const;

// Build API mode explicitly before checking the bundle, because a local `.env` may set sample mode:
//   VITE_DATA_MODE=api VITE_AUTH_MODE=session npm run build
const distFiles = import.meta.glob('../../../dist/**/*.{js,html,css,svg,json,txt}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const distEntries = Object.entries(distFiles);
const hasDist = distEntries.length > 0;
const isSampleDist = distEntries.some(([, content]) => /VITE_DATA_MODE\s*:\s*['"]sample['"]/.test(content));

async function runTurn(
  iter: AsyncIterable<ChatEvent>,
): Promise<{ events: ChatEvent[]; done: ChatMessage | null }> {
  const events: ChatEvent[] = [];
  const collect = (async () => {
    for await (const ev of iter) {
      events.push(ev);
    }
  })();

  await vi.runAllTimersAsync();
  await collect;

  const doneEvents = events.filter((e): e is Extract<ChatEvent, { event: 'done' }> => e.event === 'done');
  return {
    events,
    done: doneEvents.length === 1 ? doneEvents[0].data.message : null,
  };
}

describe('createSampleChatSource', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-09T12:30:00Z'));
    window.history.replaceState(null, '', '/assistant');
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
    vi.useRealTimers();
  });

  it('tells an account without US stocks so when it asks about one on the India page', async () => {
    for (const role of ['reader', 'viewer']) {
      window.sessionStorage.setItem(SAMPLE_ROLE_KEY, role);
      const source = createSampleChatSource();
      const created = source.createSession(null);
      await vi.runAllTimersAsync();
      const { done } = await runTurn(source.send((await created).id, 'How is Apple doing?', null, new AbortController().signal));
      expect(done?.text).toBe(US_ACCESS_DENIED_MESSAGE);
      expect(done?.cross_country ?? false).toBe(false);
    }
    window.sessionStorage.removeItem(SAMPLE_ROLE_KEY);
  });

  it('R9 hides saved US answers and sessions on downgrade and restores them on promotion', async () => {
    const source = createSampleChatSource();
    const india = await source.createSession(null);
    const us = await source.createSession(null, 'us');
    const { done } = await runTurn(source.send(india.id, 'Apple?', null, new AbortController().signal));
    expect(done?.cross_country).toBe(true);
    sessionStorage.setItem(SAMPLE_ROLE_KEY, 'reader');
    try {
      const answer = (await source.getSession(india.id)).messages[1];
      expect(answer?.text).toBe(US_ACCESS_DENIED_MESSAGE);
      expect(answer?.cross_country).toBeFalsy();
      expect((await source.listSessions(undefined, 'us')).sessions).toEqual([]);
      await expect(source.getSession(us.id)).rejects.toBeInstanceOf(NotFoundError);
      await expect(source.createSession(null, 'us')).rejects.toThrow();
    } finally {
      sessionStorage.removeItem(SAMPLE_ROLE_KEY);
    }
    expect((await source.getSession(india.id)).messages[1]).toEqual(done);
  });

  it('reports status as available and loaded', async () => {
    const source = createSampleChatSource();
    expect(await source.status()).toEqual({
      provider: 'ollama',
      model: 'qwen3.5:latest',
      available: true,
      loaded: true,
    });
  });

  it('a turn ends with exactly one done', async () => {
    const source = createSampleChatSource();
    const session = await source.createSession(null);

    const { events, done } = await runTurn(
      source.send(session.id, 'What is the Nifty 50 doing?', null, new AbortController().signal),
    );

    const doneEvents = events.filter((e) => e.event === 'done');
    expect(doneEvents).toHaveLength(1);
    expect(events[0].event).toBe('accepted');
    expect(events[events.length - 1]).toBe(doneEvents[0]);
    expect(done).not.toBeNull();
    expect(done?.status).toBe('complete');
    expect(done?.text.length).toBeGreaterThan(0);
    expect(done?.sources.length).toBeGreaterThan(0);
    for (const ref of done?.sources ?? []) {
      expect(ref.as_of).toBe(SAMPLE_AS_OF);
    }

    const detail = await source.getSession(session.id);
    expect(detail.messages).toHaveLength(2);
    expect(detail.session.message_count).toBe(2);
  });

  it('the first turn sets the title', async () => {
    const source = createSampleChatSource();
    const session = await source.createSession(null);
    expect(session.title).toBe('New chat');

    const first = await runTurn(
      source.send(
        session.id,
        '   How did RELIANCE   do against the Nifty this year?   ',
        null,
        new AbortController().signal,
      ),
    );
    const titleEvents = first.events.filter((e): e is Extract<ChatEvent, { event: 'title' }> => e.event === 'title');
    expect(titleEvents).toHaveLength(1);
    expect(titleEvents[0].data.title).toBe('How did RELIANCE do against the Nifty this year?');

    const detailAfterFirst = await source.getSession(session.id);
    expect(detailAfterFirst.session.title).toBe('How did RELIANCE do against the Nifty this year?');

    const second = await runTurn(source.send(session.id, 'And TCS?', null, new AbortController().signal));
    expect(second.events.some((e) => e.event === 'title')).toBe(false);
    const detailAfterSecond = await source.getSession(session.id);
    expect(detailAfterSecond.session.title).toBe('How did RELIANCE do against the Nifty this year?');
  });

  it('abort ends the stream silently without done or title, and stores the stopped partial and title', async () => {
    const source = createSampleChatSource();
    const session = await source.createSession(null);
    const ac = new AbortController();

    const events: ChatEvent[] = [];
    const tokensSeen: string[] = [];
    let eventsAtAbort = -1;

    const running = (async () => {
      for await (const ev of source.send(session.id, FOUR_PROMPTS[0], null, ac.signal)) {
        events.push(ev);
        if (ev.event === 'token') {
          tokensSeen.push(ev.data.text);
          if (tokensSeen.length === 3) {
            eventsAtAbort = events.length;
            ac.abort();
          }
        }
      }
    })();

    await vi.runAllTimersAsync();
    await running;

    expect(tokensSeen).toHaveLength(3);
    expect(events).toHaveLength(eventsAtAbort);
    expect(events.some((e) => e.event === 'done')).toBe(false);
    expect(events.some((e) => e.event === 'title')).toBe(false);

    const detail = await source.getSession(session.id);
    expect(detail.session.title).toBe(FOUR_PROMPTS[0]);
    expect(detail.session.message_count).toBe(2);
    expect(detail.messages).toHaveLength(2);
    expect(detail.messages[1]?.status).toBe('stopped');
    expect(detail.messages[1]?.text).toBe(tokensSeen.join(''));
  });

  it('abort mid-step emits nothing further and keeps the failed step in the stored partial', async () => {
    const source = createSampleChatSource();
    const session = await source.createSession(null);
    const ac = new AbortController();

    const events: ChatEvent[] = [];
    let eventsAtAbort = -1;

    const running = (async () => {
      for await (const ev of source.send(session.id, FOUR_PROMPTS[0], null, ac.signal)) {
        events.push(ev);
        if (ev.event === 'step' && ev.data.state === 'running') {
          eventsAtAbort = events.length;
          ac.abort();
        }
      }
    })();

    await vi.runAllTimersAsync();
    await running;

    expect(events).toHaveLength(eventsAtAbort);
    expect(events.some((e) => e.event === 'done')).toBe(false);
    expect(events.some((e) => e.event === 'title')).toBe(false);

    const detail = await source.getSession(session.id);
    expect(detail.session.title).toBe(FOUR_PROMPTS[0]);
    expect(detail.messages).toHaveLength(2);
    expect(detail.messages[1]?.status).toBe('stopped');
    expect(detail.messages[1]?.steps[0]?.state).toBe('failed');
  });

  it('the four starting prompts have their own answers', async () => {
    const source = createSampleChatSource();
    const answers: string[] = [];

    for (const prompt of FOUR_PROMPTS) {
      const session = await source.createSession(null);
      const { done } = await runTurn(source.send(session.id, prompt, null, new AbortController().signal));
      expect(done).not.toBeNull();
      const text = done!.text;
      answers.push(text);
      expect(text).not.toContain('$');
      expect(text.toLowerCase()).not.toContain('confidence');
      expect(text).not.toMatch(/\b(AAPL|MSFT|NVDA|GOOGL|TSLA)\b/);
    }

    expect(new Set(answers).size).toBe(4);
    // RELIANCE and funds answers include markdown tables and Indian rupee formatting.
    expect(answers[0]).toMatch(/\|[^\n]+\|\n\|[\s:|-]+\|/);
    expect(answers[0]).toContain('₹');
    expect(answers[1]).toMatch(/\|[^\n]+\|\n\|[\s:|-]+\|/);
    expect(answers[1]).toContain('₹');
  });

  it('slow mode spaces tokens 250 ms apart', async () => {
    window.history.replaceState(null, '', '/assistant?sampleChat=slow');
    const source = createSampleChatSource();
    const session = await source.createSession(null);

    const tokenTimes: number[] = [];
    let thinkingAt: number | null = null;
    let firstStepAt: number | null = null;

    const running = (async () => {
      for await (const ev of source.send(session.id, FOUR_PROMPTS[2], null, new AbortController().signal)) {
        if (ev.event === 'status' && ev.data.phase === 'thinking') {
          thinkingAt = Date.now();
        }
        if (ev.event === 'step' && ev.data.state === 'running' && firstStepAt === null) {
          firstStepAt = Date.now();
        }
        if (ev.event === 'token') {
          tokenTimes.push(Date.now());
        }
      }
    })();

    await vi.runAllTimersAsync();
    await running;

    expect(thinkingAt).not.toBeNull();
    expect(firstStepAt).not.toBeNull();
    expect(firstStepAt! - thinkingAt!).toBe(5000);
    expect(tokenTimes.length).toBeGreaterThan(3);
    for (let i = 1; i < tokenTimes.length; i++) {
      expect(tokenTimes[i] - tokenTimes[i - 1]).toBe(250);
    }
  });

  it('slow mode stays on after the page moves off ?sampleChat=slow (a new chat moves to /assistant/:id)', async () => {
    window.history.replaceState(null, '', '/assistant?sampleChat=slow');
    const source = createSampleChatSource();
    const session = await source.createSession(null);
    // The first question of a new chat changes the address before the stream starts, and the address no longer says slow.
    window.history.pushState(null, '', `/assistant/${session.id}`);

    const stepTimes: number[] = [];
    let thinkingAt: number | null = null;
    const running = (async () => {
      for await (const ev of source.send(session.id, FOUR_PROMPTS[2], null, new AbortController().signal)) {
        if (ev.event === 'status' && ev.data.phase === 'thinking') thinkingAt = Date.now();
        if (ev.event === 'step' && ev.data.state === 'running') stepTimes.push(Date.now());
      }
    })();
    await vi.runAllTimersAsync();
    await running;

    expect(stepTimes[0] - thinkingAt!).toBe(5000);
  });

  it('is quick for a page that never asked for slow', async () => {
    window.history.replaceState(null, '', '/assistant');
    const source = createSampleChatSource();
    const session = await source.createSession(null);

    let thinkingAt: number | null = null;
    let firstStepAt: number | null = null;
    const running = (async () => {
      for await (const ev of source.send(session.id, FOUR_PROMPTS[2], null, new AbortController().signal)) {
        if (ev.event === 'status' && ev.data.phase === 'thinking') thinkingAt = Date.now();
        if (ev.event === 'step' && ev.data.state === 'running' && firstStepAt === null) firstStepAt = Date.now();
      }
    })();
    await vi.runAllTimersAsync();
    await running;

    expect(firstStepAt! - thinkingAt!).toBe(400);
  });

  it('manages sessions in memory and throws NotFoundError / BusyError', async () => {
    const source = createSampleChatSource();
    const created = await source.createSession({ kind: 'funds' });
    const renamed = await source.renameSession(created.id, 'My funds check');
    expect(renamed.title).toBe('My funds check');
    expect((await source.listSessions()).sessions.map((s) => s.id)).toEqual([created.id]);

    // Overlapping turn on the same chat rejects with BusyError.
    const ac = new AbortController();
    const firstIter = source.send(created.id, FOUR_PROMPTS[0], null, ac.signal)[Symbol.asyncIterator]();
    await firstIter.next(); // accepted
    const secondIter = source.send(created.id, 'Second', null, new AbortController().signal)[Symbol.asyncIterator]();
    await expect(secondIter.next()).rejects.toBeInstanceOf(BusyError);
    ac.abort();
    await vi.runAllTimersAsync();
    await firstIter.return?.();

    await source.deleteSession(created.id);
    await expect(source.getSession(created.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it.skipIf(!hasDist || isSampleDist)('api build has no sample chat', async () => {
    const source = createSampleChatSource();
    const session = await source.createSession(null);
    const { done } = await runTurn(source.send(session.id, FOUR_PROMPTS[0], null, new AbortController().signal));
    const firstSentence = done!.text.split(/(?<=\.)\s+/)[0];
    expect(firstSentence.length).toBeGreaterThan(20);

    for (const [filePath, content] of distEntries) {
      expect(content, `${filePath} should not contain sample RELIANCE answer`).not.toContain(firstSentence);
    }
  });

  it('answers the four US prompts, an about stock, and cross-country prompts on both screens', async () => {
    const source = createSampleChatSource();
    const usPrompts = [
      'How did AAPL do against the S&P 500 this year?',
      'Which stocks gained most this month?',
      'What does RSI tell me?',
      'What are the risks of buying after a sharp rise?',
    ];
    const usAnswers: string[] = [];
    for (const prompt of usPrompts) {
      const session = await source.createSession(null, 'us');
      expect(session.market).toBe('us');
      const { done } = await runTurn(source.send(session.id, prompt, null, new AbortController().signal));
      expect(done).not.toBeNull();
      expect(done?.cross_country).toBeFalsy();
      expect(done?.text).toContain('$');
      expect(done?.text).not.toMatch(/₹|\bNifty\b|\bNSE\b|\bcrore\b|\blakh\b|\bIST\b|\bdelivery\b/i);
      usAnswers.push(done!.text);
    }
    expect(new Set(usAnswers).size).toBe(4);
    expect(usAnswers[0]).toContain('S&P 500');
    expect(usAnswers[0]).toContain('AAPL');

    // About stock on US.
    const aboutSession = await source.createSession({ kind: 'stock', symbol: 'MSFT' }, 'us');
    const aboutRes = await runTurn(
      source.send(aboutSession.id, 'How is it doing?', { kind: 'stock', symbol: 'MSFT' }, new AbortController().signal),
    );
    expect(aboutRes.done?.text).toContain('MSFT');
    expect(aboutRes.done?.text).toContain('$');
    expect(aboutRes.done?.text).not.toMatch(/₹|\bNifty\b|\bdelivery\b/i);

    // Cross-country on US: Reliance.
    const usCross = await source.createSession(null, 'us');
    const usCrossRes = await runTurn(
      source.send(usCross.id, 'How is Reliance doing?', null, new AbortController().signal),
    );
    expect(usCrossRes.done?.cross_country).toBe(true);
    expect(usCrossRes.done?.text).toContain('$');
    expect(usCrossRes.done?.text).toContain('₹');
    expect(usCrossRes.done?.text).toMatch(/India screen/i);

    // Cross-country on India: Apple.
    const inCross = await source.createSession(null);
    const inCrossRes = await runTurn(
      source.send(inCross.id, 'How is Apple doing?', null, new AbortController().signal),
    );
    expect(inCrossRes.done?.cross_country).toBe(true);
    expect(inCrossRes.done?.text).toContain('₹');
    expect(inCrossRes.done?.text).toContain('$');
    expect(inCrossRes.done?.text).toMatch(/US screen/i);

    // US chat timestamps use New York offset.
    expect(usCross.created_at).toMatch(/-0[45]:00$/);
  });

  it('keeps the 503 US sample switch working in the US sample chat', async () => {
    window.sessionStorage.setItem('finaimine:sample-us-stocks', '503');
    try {
      const source = createSampleChatSource();
      const session = await source.createSession(null, 'us');
      const { done } = await runTurn(
        source.send(session.id, 'How is the US market today?', null, new AbortController().signal),
      );
      expect(done?.text).toContain('503');
    } finally {
      window.sessionStorage.removeItem('finaimine:sample-us-stocks');
    }
  });
});
