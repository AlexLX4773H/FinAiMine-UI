import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatStep } from '../../data/contract';
import { Steps } from './Steps';

function step(overrides: Partial<ChatStep> = {}): ChatStep {
  return {
    id: 'call-1',
    tool: 'get_stock',
    label: 'Reading RELIANCE',
    state: 'done',
    source: 'gold_stock_features',
    as_of: '2026-12-18',
    ...overrides,
  };
}

function rows(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-step-state]'));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Steps', () => {
  it('counts a running step from the time the run recorded for it, not from when it was drawn', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-09T12:00:10Z'));
    const { container } = render(
      <Steps
        steps={[step({ id: 'slow', state: 'running', source: null, as_of: null })]}
        phases={[]}
        phase="thinking"
        ahead={null}
        startedAt={null}
        stepStartedAt={{ slow: Date.parse('2026-12-09T12:00:00Z') }}
      />,
    );

    expect(container.querySelector('[data-step-id="slow"]')).toHaveTextContent(/· 10 s/);
  });

  it('failed step shows the cross and its label', () => {
    const { container } = render(
      <Steps
        steps={[step({ state: 'failed', source: null, as_of: null })]}
        phases={[]}
        phase="failed"
        ahead={null}
        startedAt={null}
      />,
    );

    const row = container.querySelector('[data-step-id="call-1"]') as HTMLElement;
    expect(row).toHaveAttribute('data-step-state', 'failed');
    expect(row).toHaveTextContent('✕');
    expect(row).toHaveTextContent('Reading RELIANCE');
  });

  it('marks a running step with the dot and a done step with the tick, source and date', () => {
    const { container } = render(
      <Steps
        steps={[step({ id: 'a', state: 'done' }), step({ id: 'b', label: 'Reading the news', state: 'running', source: null, as_of: null })]}
        phases={[]}
        phase="thinking"
        ahead={null}
        startedAt={null}
      />,
    );

    const done = container.querySelector('[data-step-id="a"]') as HTMLElement;
    expect(done).toHaveAttribute('data-step-state', 'done');
    expect(done).toHaveTextContent('✓');
    expect(done).toHaveTextContent('gold_stock_features · 18 Dec');
    expect(done).not.toHaveAttribute('title');
    const running = container.querySelector('[data-step-id="b"]') as HTMLElement;
    expect(running).toHaveAttribute('data-step-state', 'running');
    expect(running).toHaveTextContent('●');
    expect(running).not.toHaveTextContent('gold_stock_features');
  });

  it('summarises multi-table tool steps as N tables and puts the full list in the row title', () => {
    const { container } = render(
      <Steps
        steps={[
          step({
            id: 'multi',
            source: 'gold_stock_features,gold_sentiment_agg,gold_predictions,silver_fundamentals',
            as_of: '2026-12-09',
          }),
          step({
            id: 'pair',
            source: 'gold_stock_features, silver_fundamentals',
            as_of: null,
          }),
          step({
            id: 'single-comma',
            source: 'gold_stock_features, ',
            as_of: '2026-12-09',
          }),
        ]}
        phases={[]}
        phase="done"
        ahead={null}
        startedAt={null}
      />,
    );

    const multi = container.querySelector('[data-step-id="multi"]') as HTMLElement;
    expect(multi).toHaveTextContent('4 tables · 9 Dec');
    expect(multi).not.toHaveTextContent('gold_stock_features');
    expect(multi).toHaveAttribute(
      'title',
      'gold_stock_features, gold_sentiment_agg, gold_predictions, silver_fundamentals',
    );

    const pair = container.querySelector('[data-step-id="pair"]') as HTMLElement;
    expect(pair).toHaveTextContent('2 tables');
    expect(pair).toHaveAttribute('title', 'gold_stock_features, silver_fundamentals');

    const single = container.querySelector('[data-step-id="single-comma"]') as HTMLElement;
    expect(single).toHaveTextContent('gold_stock_features · 9 Dec');
    expect(single).not.toHaveAttribute('title');
  });

  it('maps user_state to Your watchlist in step detail and row title', () => {
    const { container } = render(
      <Steps
        steps={[
          step({
            id: 'watchlist-only',
            label: 'Reading your watchlist',
            source: 'user_state',
            as_of: null,
          }),
          step({
            id: 'watchlist-and-stock',
            label: 'Reading watchlist stocks',
            source: 'user_state,gold_stock_features',
            as_of: '2026-12-09',
          }),
        ]}
        phases={[]}
        phase="done"
        ahead={null}
        startedAt={null}
      />,
    );

    const only = container.querySelector('[data-step-id="watchlist-only"]') as HTMLElement;
    expect(only).toHaveTextContent('Your watchlist');
    expect(only).not.toHaveTextContent('user_state');
    expect(only).not.toHaveAttribute('title');

    const combined = container.querySelector('[data-step-id="watchlist-and-stock"]') as HTMLElement;
    expect(combined).toHaveTextContent('2 tables · 9 Dec');
    expect(combined).toHaveAttribute('title', 'Your watchlist, gold_stock_features');
  });

  it('lists phase rows and tool rows in arrival order and marks a row done when the next one arrives', () => {
    const { container } = render(
      <Steps
        steps={[step({ id: 'a' }), step({ id: 'b', label: 'Reading the news' })]}
        phases={[
          { phase: 'thinking', at: 1000, afterStep: 0 },
          { phase: 'thinking', at: 3000, afterStep: 1 },
          { phase: 'writing', at: 5000, afterStep: 2 },
        ]}
        phase="writing"
        ahead={null}
        startedAt={500}
      />,
    );

    const list = rows(container);
    expect(list.map((row) => row.getAttribute('data-phase') ?? row.getAttribute('data-step-id'))).toEqual([
      'sending',
      'thinking',
      'a',
      'thinking',
      'b',
      'writing',
    ]);
    expect(list.map((row) => row.getAttribute('data-step-state'))).toEqual([
      'done',
      'done',
      'done',
      'done',
      'done',
      'running',
    ]);
    expect(list[0]).toHaveTextContent('Sending your question');
    expect(list[1]).toHaveTextContent('Reading your question');
    expect(list[3]).toHaveTextContent('Working out the next step');
    expect(list[5]).toHaveTextContent('Writing the answer');
    expect(list[5]).toHaveAttribute('data-phase', 'writing');
    // Phase rows carry an id too, so a validator can address any row the same way.
    expect(list.every((row) => row.hasAttribute('data-step-id'))).toBe(true);
  });

  it('says how many questions are ahead, and one row for a queue that moves', () => {
    const { container } = render(
      <Steps
        steps={[]}
        phases={[
          { phase: 'queued', at: 1000, afterStep: 0 },
          { phase: 'queued', at: 2000, afterStep: 0 },
        ]}
        phase="queued"
        ahead={2}
        startedAt={500}
      />,
    );

    const list = rows(container);
    expect(list).toHaveLength(1);
    expect(list[0]).toHaveAttribute('data-phase', 'queued');
    expect(list[0]).toHaveTextContent('In line: 2 questions ahead');
  });

  it('says one question ahead in the singular', () => {
    const { container } = render(
      <Steps steps={[]} phases={[{ phase: 'queued', at: 1000, afterStep: 0 }]} phase="queued" ahead={1} startedAt={500} />,
    );

    expect(rows(container)[0]).toHaveTextContent('In line: 1 question ahead');
  });

  it('keeps Working out the next step when the first thinking row comes after a tool step or a prior thinking row', () => {
    const afterTool = rows(
      render(
        <Steps
          steps={[step({ id: 'a' })]}
          phases={[{ phase: 'thinking', at: 2000, afterStep: 1 }]}
          phase="thinking"
          ahead={null}
          startedAt={500}
        />,
      ).container,
    );
    expect(afterTool[afterTool.length - 1]).toHaveTextContent('Working out the next step');

    const twoThinkingBeforeTool = rows(
      render(
        <Steps
          steps={[]}
          phases={[
            { phase: 'thinking', at: 1000, afterStep: 0 },
            { phase: 'thinking', at: 2000, afterStep: 0 },
          ]}
          phase="thinking"
          ahead={null}
          startedAt={500}
        />,
      ).container,
    );
    expect(twoThinkingBeforeTool[1]).toHaveTextContent('Reading your question');
    expect(twoThinkingBeforeTool[2]).toHaveTextContent('Working out the next step');
  });

  it('names the cold start and reads the question on the thinking row that follows', () => {
    const { container } = render(
      <Steps
        steps={[]}
        phases={[
          { phase: 'loading_model', at: 1000, afterStep: 0 },
          { phase: 'thinking', at: 2000, afterStep: 0 },
        ]}
        phase="thinking"
        ahead={null}
        startedAt={500}
      />,
    );

    const all = rows(container);
    expect(all[1]).toHaveTextContent('Loading the model, about a minute after a pause');
    expect(all[2]).toHaveTextContent('Reading your question');
  });

  it('marks the row a failed run was on as failed', () => {
    const { container } = render(
      <Steps steps={[]} phases={[{ phase: 'thinking', at: 1000, afterStep: 0 }]} phase="failed" ahead={null} startedAt={500} />,
    );

    const all = rows(container);
    const last = all[all.length - 1];
    expect(last).toHaveAttribute('data-step-state', 'failed');
    expect(last).toHaveTextContent('✕');
  });
});
