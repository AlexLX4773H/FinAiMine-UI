import { describe, expect, it } from 'vitest';
import type { ChatMessage, ChatStep } from '../../data/contract';
import { initialRun, runReducer, type RunState } from './runReducer';

const userMessage: ChatMessage = {
  id: 'u1',
  role: 'user',
  text: 'How did RELIANCE do?',
  status: 'complete',
  steps: [],
  sources: [],
  context: null,
  created_at: '2026-12-09T18:00:00+05:30',
  elapsed_ms: null,
};

const assistantFinal: ChatMessage = {
  id: 'a1',
  role: 'assistant',
  text: 'RELIANCE led the index.',
  status: 'complete',
  steps: [],
  sources: [],
  context: null,
  created_at: '2026-12-09T18:00:41+05:30',
  elapsed_ms: 41000,
};

const runningStep: ChatStep = {
  id: 'step-1',
  tool: 'get_stock',
  label: 'Reading RELIANCE',
  state: 'running',
  source: null,
  as_of: null,
};

it('replaces the text when a refused answer is written again', () => {
  let state = sendAt();
  state = runReducer(state, { type: 'event', at: 2_000, event: { event: 'token', data: { text: 'Sure. TCS ' } } });
  state = runReducer(state, { type: 'event', at: 2_100, event: { event: 'rewrite', data: { text: '' } } });
  expect(state).toMatchObject({ phase: 'writing', text: '' });
  state = runReducer(state, { type: 'event', at: 2_200, event: { event: 'token', data: { text: 'TCS closed at ₹3,800.' } } });
  expect(state.text).toBe('TCS closed at ₹3,800.');
});

function sendAt(at = 1_000): RunState {
  return runReducer(initialRun, { type: 'send', at });
}

describe('runReducer', () => {
  it('records when each step first arrived, and keeps it when the step changes state', () => {
    let state = sendAt(1_000);
    state = runReducer(state, { type: 'event', at: 4_000, event: { event: 'step', data: runningStep } });
    state = runReducer(state, {
      type: 'event',
      at: 4_500,
      event: { event: 'step', data: { ...runningStep, id: 'step-2', label: 'Reading the news' } },
    });
    state = runReducer(state, {
      type: 'event',
      at: 9_000,
      event: { event: 'step', data: { ...runningStep, state: 'done', source: 'gold_stock_features', as_of: '2026-12-09' } },
    });

    expect(state.stepStartedAt).toEqual({ 'step-1': 4_000, 'step-2': 4_500 });
    expect(runReducer(state, { type: 'send', at: 20_000 }).stepStartedAt).toEqual({});
  });

  it('send then accepted then thinking', () => {
    let state = sendAt(1_000);
    expect(state.phase).toBe('sending');
    expect(state.startedAt).toBe(1_000);
    expect(state.phaseStartedAt).toBe(1_000);

    state = runReducer(state, {
      type: 'event',
      at: 1_010,
      event: { event: 'accepted', data: { user_message: userMessage, assistant_message_id: 'a1' } },
    });
    expect(state.userMessage).toEqual(userMessage);
    expect(state.assistantId).toBe('a1');

    state = runReducer(state, {
      type: 'event',
      at: 1_020,
      event: { event: 'status', data: { phase: 'thinking' } },
    });
    expect(state.phase).toBe('thinking');
    expect(state.phaseStartedAt).toBe(1_020);
    expect(state.phases).toEqual([{ phase: 'thinking', at: 1_020, afterStep: 0 }]);
  });

  it('queued keeps ahead and updates it as it drops', () => {
    let state = sendAt();
    state = runReducer(state, {
      type: 'event',
      at: 2_000,
      event: { event: 'status', data: { phase: 'queued', ahead: 3 } },
    });
    expect(state.phase).toBe('queued');
    expect(state.ahead).toBe(3);
    expect(state.phases).toEqual([{ phase: 'queued', at: 2_000, afterStep: 0 }]);

    state = runReducer(state, {
      type: 'event',
      at: 2_500,
      event: { event: 'status', data: { phase: 'queued', ahead: 1 } },
    });
    expect(state.phase).toBe('queued');
    expect(state.ahead).toBe(1);
    expect(state.phases).toEqual([
      { phase: 'queued', at: 2_000, afterStep: 0 },
      { phase: 'queued', at: 2_500, afterStep: 0 },
    ]);
  });

  it('step running then done updates in place', () => {
    let state = sendAt();
    state = runReducer(state, {
      type: 'event',
      at: 3_000,
      event: { event: 'status', data: { phase: 'thinking' } },
    });
    state = runReducer(state, { type: 'event', at: 3_100, event: { event: 'step', data: runningStep } });
    expect(state.steps).toEqual([runningStep]);

    const doneStep: ChatStep = { ...runningStep, state: 'done', source: 'gold_stock_features', as_of: '2026-12-09' };
    state = runReducer(state, { type: 'event', at: 3_600, event: { event: 'step', data: doneStep } });
    expect(state.steps).toEqual([doneStep]);
    expect(state.steps).toHaveLength(1);
  });

  it('tokens append and move the phase to writing', () => {
    let state = sendAt();
    state = runReducer(state, {
      type: 'event',
      at: 4_000,
      event: { event: 'status', data: { phase: 'thinking' } },
    });
    state = runReducer(state, { type: 'event', at: 4_100, event: { event: 'token', data: { text: 'RELIANCE ' } } });
    expect(state.phase).toBe('writing');
    expect(state.text).toBe('RELIANCE ');

    state = runReducer(state, { type: 'event', at: 4_125, event: { event: 'token', data: { text: 'led.' } } });
    expect(state.phase).toBe('writing');
    expect(state.text).toBe('RELIANCE led.');
  });

  it('done keeps the final message and ends', () => {
    let state = sendAt();
    state = runReducer(state, { type: 'event', at: 5_000, event: { event: 'token', data: { text: 'partial' } } });
    state = runReducer(state, {
      type: 'event',
      at: 5_100,
      event: { event: 'done', data: { message: assistantFinal } },
    });
    expect(state.phase).toBe('done');
    expect(state.final).toEqual(assistantFinal);
    expect(state.text).toBe(assistantFinal.text);
  });

  it('error ends as failed with the partial text', () => {
    const partial: ChatMessage = { ...assistantFinal, text: 'RELIANCE ', status: 'failed', elapsed_ms: 1200 };
    let state = sendAt();
    state = runReducer(state, { type: 'event', at: 6_000, event: { event: 'token', data: { text: 'RELIANCE ' } } });
    state = runReducer(state, {
      type: 'event',
      at: 6_200,
      event: {
        event: 'error',
        data: { code: 'timeout', message: 'The answer timed out.', partial },
      },
    });
    expect(state.phase).toBe('failed');
    expect(state.text).toBe('RELIANCE ');
    expect(state.final).toEqual(partial);
    expect(state.error).toEqual({ code: 'timeout', message: 'The answer timed out.' });
  });

  it('a stream that ends early becomes a failed turn', () => {
    let state = sendAt();
    state = runReducer(state, { type: 'event', at: 7_000, event: { event: 'token', data: { text: 'cut' } } });
    expect(state.phase).toBe('writing');

    state = runReducer(state, { type: 'ended_without_final' });
    expect(state.phase).toBe('failed');
    expect(state.error).toEqual({ code: 'cut_off', message: 'The answer was cut off. Try again.' });
    expect(state.text).toBe('cut');
  });

  it('stopped computes elapsedMs from startedAt at the moment it stopped', () => {
    let state = sendAt(1_000);
    state = runReducer(state, { type: 'event', at: 4_500, event: { event: 'token', data: { text: 'part' } } });
    state = runReducer(state, { type: 'stopped', at: 11_400 });

    expect(state.phase).toBe('stopped');
    expect(state.elapsedMs).toBe(10_400);
    expect(state.phaseStartedAt).toBe(11_400);

    // Ignoring stopped once already terminal.
    expect(runReducer(state, { type: 'stopped', at: 99_000 }).elapsedMs).toBe(10_400);
  });

  it('reset returns to idle', () => {
    let state = sendAt();
    state = runReducer(state, {
      type: 'event',
      at: 8_000,
      event: { event: 'status', data: { phase: 'thinking' } },
    });
    state = runReducer(state, { type: 'reset' });
    expect(state).toEqual(initialRun);
  });
});
