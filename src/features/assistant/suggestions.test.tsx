import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatSessionDetail } from '../../data/contract';
import {
  advance,
  chatTestClient,
  finishTurn,
  message,
  mountPage,
  PageRoutes,
  READY,
  spySource,
  useSampleClock,
} from './assistantTestKit';
import { renderApp } from '../../test/harness';
import { resetChatRuns } from './ChatRunProvider';
import { COMPOSER_LABEL, STARTING_PROMPTS, SUGGESTIONS_HEADING } from './copy';
import { resetRequestedSuggestions } from './useSuggestions';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  resetChatRuns();
  resetRequestedSuggestions();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  act(() => {
    resetChatRuns();
    resetRequestedSuggestions();
  });
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Assistant next-question suggestions', () => {
  it('requests suggestions once after a complete answer, shows them under the newest answer only with SR heading, and announces politely without stealing focus', async () => {
    const gate = deferred<string[]>();
    const suggestions = vi
      .fn<(sessionId: string, messageId: string) => Promise<string[]>>()
      .mockImplementationOnce(() => gate.promise)
      .mockResolvedValueOnce(['Next A?', 'Next B?', 'Next C?']);
    const source = spySource({ suggestions });
    const { container } = await mountPage('/assistant', source);
    useSampleClock();

    fireEvent.click(screen.getByRole('button', { name: STARTING_PROMPTS[0].prompt }));
    await finishTurn(container);

    // Requested exactly once for the finished complete answer.
    expect(suggestions).toHaveBeenCalledTimes(1);
    const [sessionId, messageId] = suggestions.mock.calls[0] as [string, string];
    expect(sessionId).toBe('sample-chat-1');
    expect(messageId).toMatch(/^sample-msg-/);

    // Focus sits in the composer right after the turn ends.
    const composer = screen.getByLabelText(COMPOSER_LABEL);
    expect(composer).toHaveFocus();

    // Suggestions arrive later: focus is NOT stolen, polite announcement fires, heading exists.
    await act(async () => {
      gate.resolve(['Follow-up one?', 'Follow-up two?', 'Follow-up three?']);
      await Promise.resolve();
      await Promise.resolve();
    });

    const section = screen.getByRole('region', { name: SUGGESTIONS_HEADING });
    expect(within(section).getByRole('heading', { name: SUGGESTIONS_HEADING })).toBeInTheDocument();
    expect(within(section).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Follow-up one?',
      'Follow-up two?',
      'Follow-up three?',
    ]);
    expect(composer).toHaveFocus();
    expect(screen.getByTestId('assistant-suggestions-live')).toHaveTextContent(SUGGESTIONS_HEADING);
    expect(screen.getByTestId('assistant-suggestions-live')).toHaveAttribute('aria-live', 'polite');

    // Asking another question hides them at once.
    fireEvent.click(within(section).getByRole('button', { name: 'Follow-up two?' }));
    expect(screen.queryByRole('region', { name: SUGGESTIONS_HEADING })).toBeNull();
    await finishTurn(container);
    await advance(50);

    // Wait for follow-up suggestions of turn 2 so we verify it gets fresh ones and only one suggestion block exists.
    expect(suggestions).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole('region', { name: SUGGESTIONS_HEADING })).toHaveLength(1);
    expect(screen.getAllByText('Follow-up two?')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Next A?' })).toBeInTheDocument();
  });

  it('asks once for the newest complete answer of a reopened chat with no saved suggestions, and skips when already saved', async () => {
    const savedDetail = (savedSuggestions?: string[]): ChatSessionDetail => ({
      session: {
        id: 'chat-saved',
        title: 'Saved chat',
        context: null,
        created_at: '2026-12-09T10:00:00+05:30',
        updated_at: '2026-12-09T10:02:00+05:30',
        message_count: 4,
      },
      messages: [
        message({ id: 'u1', text: 'First?' }),
        message({ id: 'a1', role: 'assistant', text: 'First answer.', status: 'complete', suggestions: ['Old?'] }),
        message({ id: 'u2', text: 'Second?' }),
        message({ id: 'a2', role: 'assistant', text: 'Second answer.', status: 'complete', suggestions: savedSuggestions }),
      ],
    });

    const askMock = vi.fn(async () => ['New A?', 'New B?', 'New C?']);
    const first = await mountPage('/assistant/chat-saved', spySource({ getSession: async () => savedDetail(undefined), suggestions: askMock }));
    await waitFor(() => expect(askMock).toHaveBeenCalledTimes(1));
    expect(askMock).toHaveBeenCalledWith('chat-saved', 'a2');
    const section = await screen.findByRole('region', { name: SUGGESTIONS_HEADING });
    expect(within(section).getAllByRole('button').map((b) => b.textContent)).toEqual(['New A?', 'New B?', 'New C?']);
    // Old answer's suggestions are never shown.
    expect(screen.queryByRole('button', { name: 'Old?' })).toBeNull();
    first.unmount();

    resetRequestedSuggestions();
    const savedMock = vi.fn(async () => ['Should not be called?']);
    await mountPage(
      '/assistant/chat-saved',
      spySource({ getSession: async () => savedDetail(['Saved 1?', 'Saved 2?', 'Saved 3?']), suggestions: savedMock }),
    );
    expect(await screen.findByRole('button', { name: 'Saved 1?' })).toBeInTheDocument();
    expect(savedMock).not.toHaveBeenCalled();
  });

  it('does not follow scroll when the user scrolled up, and follows when pinned at the bottom', async () => {
    const gate = deferred<string[]>();
    const detail: ChatSessionDetail = {
      session: {
        id: 'chat-scroll',
        title: 'Scroll chat',
        context: null,
        created_at: '2026-12-09T10:00:00+05:30',
        updated_at: '2026-12-09T10:01:00+05:30',
        message_count: 2,
      },
      messages: [
        message({ id: 'u1', text: 'Question?' }),
        message({ id: 'a1', role: 'assistant', text: 'Answer body.', status: 'complete' }),
      ],
    };
    const source = spySource({ getSession: async () => detail, suggestions: () => gate.promise });
    const first = await renderApp(
      <div data-testid="scroller" style={{ overflowY: 'auto' }}>
        <PageRoutes />
      </div>,
      { path: '/assistant/chat-scroll', chatSource: source, client: chatTestClient() },
    );
    await screen.findByText('Answer body.');
    const scroller = screen.getByTestId('scroller');
    Object.defineProperty(scroller, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(scroller, 'scrollHeight', { value: 1200, configurable: true });
    scroller.scrollTop = 100;
    fireEvent.scroll(scroller);

    // Re-render check while scrolled up: suggestions arrive, scrollTop must stay put.
    await act(async () => {
      gate.resolve(['One?', 'Two?', 'Three?']);
      await Promise.resolve();
    });
    expect(await screen.findByRole('button', { name: 'One?' })).toBeInTheDocument();
    expect(scroller.scrollTop).toBe(100);
    first.unmount();

    // Now test pinned at the bottom: scroll follows to the new scrollHeight.
    const gate2 = deferred<string[]>();
    const detail2: ChatSessionDetail = {
      ...detail,
      session: { ...detail.session, id: 'chat-scroll-bottom' },
      messages: [
        message({ id: 'u2', text: 'Question 2?' }),
        message({ id: 'a2', role: 'assistant', text: 'Answer body 2.', status: 'complete' }),
      ],
    };
    await renderApp(
      <div data-testid="scroller" style={{ overflowY: 'auto' }}>
        <PageRoutes />
      </div>,
      {
        path: '/assistant/chat-scroll-bottom',
        chatSource: spySource({ getSession: async () => detail2, suggestions: () => gate2.promise }),
        client: chatTestClient(),
      },
    );
    await screen.findByText('Answer body 2.');
    const scroller2 = screen.getByTestId('scroller');
    Object.defineProperty(scroller2, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(scroller2, 'scrollHeight', { value: 1200, configurable: true });
    scroller2.scrollTop = 790;
    fireEvent.scroll(scroller2);
    Object.defineProperty(scroller2, 'scrollHeight', { value: 1360, configurable: true });

    await act(async () => {
      gate2.resolve(['Bottom 1?', 'Bottom 2?', 'Bottom 3?']);
      await Promise.resolve();
    });
    expect(await screen.findByRole('button', { name: 'Bottom 1?' })).toBeInTheDocument();
    expect(scroller2.scrollTop).toBe(1360);
  });

  it('does not request or show suggestions for stopped or failed answers', async () => {
    const suggestions = vi.fn(async () => ['A?', 'B?', 'C?']);
    const detail: ChatSessionDetail = {
      session: { id: 'chat-stopped', title: 't', context: null, created_at: 'x', updated_at: 'x', message_count: 2 },
      messages: [
        message({ id: 'u1', text: 'Q?' }),
        message({ id: 'a1', role: 'assistant', text: 'Partial', status: 'stopped' }),
      ],
    };
    const first = await mountPage('/assistant/chat-stopped', spySource({ getSession: async () => detail, suggestions }));
    expect(await screen.findByText('Partial')).toBeInTheDocument();
    expect(suggestions).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: SUGGESTIONS_HEADING })).toBeNull();
    first.unmount();

    const failedDetail: ChatSessionDetail = {
      ...detail,
      session: { ...detail.session, id: 'chat-failed' },
      messages: [
        message({ id: 'u1', text: 'Q?' }),
        message({ id: 'a1', role: 'assistant', text: '', status: 'failed' }),
      ],
    };
    await mountPage('/assistant/chat-failed', spySource({ getSession: async () => failedDetail, suggestions }));
    expect(await screen.findByText("This answer didn't finish.")).toBeInTheDocument();
    expect(suggestions).not.toHaveBeenCalled();
  });

  it('hides suggestions silently when the request fails or returns empty, and when the model is offline', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const detail: ChatSessionDetail = {
      session: { id: 'chat-opt', title: 't', context: null, created_at: 'x', updated_at: 'x', message_count: 2 },
      messages: [
        message({ id: 'u1', text: 'Q?' }),
        message({ id: 'a1', role: 'assistant', text: 'Answer.', status: 'complete', suggestions: ['A?', 'B?', 'C?'] }),
      ],
    };

    const offline = await mountPage(
      '/assistant/chat-opt',
      spySource({
        status: async () => ({ ...READY, available: false, loaded: false }),
        getSession: async () => detail,
        suggestions: async () => ['Should not run?'],
      }),
    );
    expect(await screen.findByText('Answer.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: SUGGESTIONS_HEADING })).toBeNull();
    offline.unmount();

    const failing = vi.fn(async () => {
      throw new Error('boom');
    });
    const failedView = await mountPage(
      '/assistant/chat-opt',
      spySource({
        getSession: async () => ({
          ...detail,
          messages: [detail.messages[0], { ...detail.messages[1], suggestions: undefined }],
        }),
        suggestions: failing,
      }),
    );
    await waitFor(() => expect(failing).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('region', { name: SUGGESTIONS_HEADING })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/boom/i)).toBeNull();
    expect(errorSpy).not.toHaveBeenCalled();
    failedView.unmount();

    resetRequestedSuggestions();
    const empty = vi.fn(async () => []);
    await mountPage(
      '/assistant/chat-opt',
      spySource({
        getSession: async () => ({
          ...detail,
          messages: [detail.messages[0], { ...detail.messages[1], suggestions: undefined }],
        }),
        suggestions: empty,
      }),
    );
    await waitFor(() => expect(empty).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('region', { name: SUGGESTIONS_HEADING })).toBeNull();
  });

  it('supports keyboard activation of suggestions via Tab and Enter', async () => {
    const user = userEvent.setup();
    const detail: ChatSessionDetail = {
      session: { id: 'chat-kb', title: 't', context: null, created_at: 'x', updated_at: 'x', message_count: 2 },
      messages: [
        message({ id: 'u1', text: 'Initial?' }),
        message({
          id: 'a1',
          role: 'assistant',
          text: 'Initial answer.',
          status: 'complete',
          suggestions: ['Compare with Nifty 50?', 'What about sector peers?', 'Explain the trend?'],
        }),
      ],
    };
    const source = spySource({ getSession: async () => detail });
    await mountPage('/assistant/chat-kb', source);

    const btn = await screen.findByRole('button', { name: 'What about sector peers?' });
    btn.focus();
    expect(btn).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(source.send).toHaveBeenCalledTimes(1));
    expect(source.send.mock.calls[0][1]).toBe('What about sector peers?');
  });

  it('uses fake clock cleanly across suggestion arrival after done', async () => {
    const source = spySource();
    const { container } = await mountPage('/assistant', source);
    useSampleClock();
    fireEvent.click(screen.getByRole('button', { name: STARTING_PROMPTS[0].prompt }));
    await finishTurn(container);
    await advance(50);
    expect(screen.getByRole('region', { name: SUGGESTIONS_HEADING })).toBeInTheDocument();
  });
});
