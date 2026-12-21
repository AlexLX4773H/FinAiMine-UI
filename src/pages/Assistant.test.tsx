import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../data/errors';
import { resetChatRuns } from '../features/assistant/ChatRunProvider';
import {
  advance,
  finishTurn,
  mountPage,
  message,
  spySource,
  useSampleClock,
} from '../features/assistant/assistantTestKit';
import { ADVICE, CHAT_NOT_FOUND, COMPOSER_LABEL, STARTING_PROMPTS } from '../features/assistant/copy';

const QUESTION = STARTING_PROMPTS[0].prompt;

beforeEach(() => {
  resetChatRuns();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  act(() => {
    resetChatRuns();
  });
  vi.useRealTimers();
});

describe('Assistant', () => {
  it('has one heading, a labelled box to ask in, and no placeholder note', async () => {
    await mountPage();

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Assistant' })).toBeInTheDocument();
    expect(screen.getByLabelText(COMPOSER_LABEL)).toBeInTheDocument();
    expect(screen.queryByText('Coming in a later release')).toBeNull();
  });

  it('a reopened chat shows its saved turns, steps folded, with sources and the advice line', async () => {
    const source = spySource({
      getSession: async (id) => ({
        session: {
          id,
          title: 'RELIANCE',
          context: null,
          created_at: '2026-12-09T10:00:00+05:30',
          updated_at: '2026-12-09T10:01:00+05:30',
          message_count: 2,
        },
        messages: [
          message({ id: 'u1', text: 'How is RELIANCE?' }),
          message({
            id: 'a1',
            role: 'assistant',
            text: 'It **rose** on the day.',
            steps: [
              { id: 's1', tool: 'get_stock', label: 'Reading RELIANCE', state: 'done', source: 'gold_stock_features', as_of: '2026-12-09' },
            ],
            sources: [{ table: 'gold_stock_features', as_of: '2026-12-09' }],
            elapsed_ms: 41_000,
          }),
        ],
      }),
    });
    const { container } = await mountPage('/assistant/abc', source);

    expect(screen.getByText('How is RELIANCE?')).toBeInTheDocument();
    expect(container.querySelector('strong')).toHaveTextContent('rose');
    expect(screen.getByRole('button', { name: 'Used 1 tool · 41 s' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('gold_stock_features · 9 Dec')).toBeInTheDocument();
    expect(screen.getByText(ADVICE)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: QUESTION })).toBeNull();
    expect(container.querySelector('[data-run-phase="done"]')).not.toBeNull();
  });

  it('shows a stored stopped answer with its partial text and a failed one with a note', async () => {
    const source = spySource({
      getSession: async (id) => ({
        session: { id, title: 't', context: null, created_at: 'x', updated_at: 'x', message_count: 4 },
        messages: [
          message({ id: 'u1', text: 'First?' }),
          message({ id: 'a1', role: 'assistant', text: 'Part of an ans', status: 'stopped', elapsed_ms: 9000 }),
          message({ id: 'u2', text: 'Second?' }),
          message({ id: 'a2', role: 'assistant', text: '', status: 'failed', elapsed_ms: 3000 }),
        ],
      }),
    });
    const { container } = await mountPage('/assistant/abc', source);

    const stopped = container.querySelector('[data-run-phase="stopped"]') as HTMLElement;
    expect(stopped).toHaveTextContent('Part of an ans');
    expect(within(stopped).getByText('Stopped')).toBeInTheDocument();
    const failed = container.querySelector('[data-run-phase="failed"]') as HTMLElement;
    expect(failed).toHaveTextContent("This answer didn't finish.");
  });

  it('an unknown chat says so and offers a new one', async () => {
    const source = spySource({
      getSession: async () => {
        throw new NotFoundError('No such chat.');
      },
    });
    await mountPage('/assistant/gone', source);

    expect(screen.getByText(CHAT_NOT_FOUND)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start a new chat' })).toHaveAttribute('href', '/assistant');
  });

  it('a finished answer appears once, before and after the chat is fetched again', async () => {
    const { container, client } = await mountPage();
    useSampleClock();

    fireEvent.click(screen.getByRole('button', { name: QUESTION }));
    await finishTurn(container);

    // The run has written its messages into the chat's cache, and still holds them itself.
    expect(screen.getAllByText(/Over the sample year to/)).toHaveLength(1);
    expect(screen.getAllByText(QUESTION)).toHaveLength(1);
    const cached = client.getQueryData<{ messages: unknown[] }>(['chat', 'session', 'sample-chat-1']);
    expect(cached?.messages).toHaveLength(2);

    await act(async () => {
      await client.refetchQueries({ queryKey: ['chat', 'session', 'sample-chat-1'] });
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(screen.getAllByText(/Over the sample year to/)).toHaveLength(1);
    expect(screen.getAllByText(QUESTION)).toHaveLength(1);
    expect(screen.getAllByText(ADVICE)).toHaveLength(1);
  });

  it('a second question adds a turn and keeps the first once', async () => {
    const { container } = await mountPage();
    useSampleClock();

    fireEvent.click(screen.getByRole('button', { name: QUESTION }));
    await finishTurn(container);

    fireEvent.change(screen.getByLabelText(COMPOSER_LABEL), { target: { value: 'And the funds?' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      await Promise.resolve();
    });
    await advance(100);
    await finishTurn(container);

    expect(screen.getAllByText(QUESTION)).toHaveLength(1);
    expect(screen.getAllByText(/Over the sample year to/)).toHaveLength(1);
    expect(screen.getByText('And the funds?')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-run-phase="done"]')).toHaveLength(2);
    expect(screen.getAllByText(ADVICE)).toHaveLength(2);
  });
});
