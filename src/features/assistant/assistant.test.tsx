import { forwardRef, memo, type ComponentProps } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatStatus } from '../../data/contract';
import type { ChatSource } from '../../data/chat/types';
import { AuthError, BusyError, UnavailableError } from '../../data/errors';
import { SAMPLE_AS_OF } from '../../data/sample/dates';
import { shortDate } from '../../lib/format';
import { resetChatRuns } from './ChatRunProvider';
import { PENDING_DRAFT_KEY, savePendingDraft } from './pendingDraft';
import type { Composer } from './Composer';
import type { ContextChips } from './ContextChips';
import {
  advance,
  finishTurn,
  liveText,
  mountPage,
  message,
  scripted,
  spySource,
  useSampleClock,
} from './assistantTestKit';
import {
  ADVICE,
  COMPOSER_LABEL,
  MODEL_ASLEEP,
  MODEL_OFFLINE,
  NO_DATA_USED,
  STARTING_PROMPTS,
  STOPPED,
  TRY_AGAIN,
} from './copy';

const QUESTION = STARTING_PROMPTS[0].prompt;
const ANSWER_START = /Over the sample year to/;

function composer(): HTMLTextAreaElement {
  return screen.getByLabelText(COMPOSER_LABEL) as HTMLTextAreaElement;
}

function sendButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
}

async function click(target: string | RegExp | HTMLElement) {
  await act(async () => {
    fireEvent.click(target instanceof HTMLElement ? target : screen.getByRole('button', { name: target }));
    await Promise.resolve();
  });
}

beforeEach(() => {
  resetChatRuns();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  act(() => {
    resetChatRuns();
  });
  window.sessionStorage.clear();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});

describe('the conversation page', () => {
  it('shows the starting prompts and sends one on click', async () => {
    const { container } = await mountPage();
    useSampleClock();

    for (const { label, prompt } of STARTING_PROMPTS) {
      expect(screen.getByRole('heading', { level: 2, name: label })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: prompt })).toBeEnabled();
    }
    expect(screen.getByRole('button', { name: "Compare the tracked funds' 3-year returns." })).toBeEnabled();

    await click(QUESTION);
    await finishTurn(container);

    // The prompts give way to the conversation, which opens as a chat of its own.
    expect(screen.queryByRole('button', { name: QUESTION })).toBeNull();
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    expect(screen.getByText(ANSWER_START)).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/assistant/sample-chat-1');
  });

  it('steps appear before any answer text', async () => {
    const { container } = await mountPage();
    useSampleClock();

    await click(QUESTION);

    // Right after sending: a step is on screen, the answer is not, and the question is.
    expect(container.querySelector('[data-step-id]')).not.toBeNull();
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    expect(screen.queryByText(ANSWER_START)).toBeNull();
    expect(container.querySelector('[data-run-phase]')).not.toBeNull();

    // A tool row is up while the answer is still not.
    await advance(600);
    expect(container.querySelector('li[data-step-id="step-1"]')).toHaveTextContent('Reading RELIANCE');
    expect(screen.queryByText(ANSWER_START)).toBeNull();

    await finishTurn(container);
    expect(screen.getByText(ANSWER_START)).toBeInTheDocument();
  });

  it('the running step shows elapsed seconds', async () => {
    window.history.replaceState(null, '', '/?sampleChat=slow');
    const { container } = await mountPage();
    useSampleClock();

    await click(QUESTION);
    await advance(3000);

    const running = container.querySelector('[data-step-state="running"]') as HTMLElement;
    expect(running).not.toBeNull();
    expect(running).toHaveTextContent(/· 3 s/);

    await advance(1000);
    expect(container.querySelector('[data-step-state="running"]')).toHaveTextContent(/· 4 s/);
  });

  it('the finished turn folds its steps and shows sources and the advice line', async () => {
    const { container } = await mountPage();
    useSampleClock();

    await click(QUESTION);
    await finishTurn(container);

    const summary = screen.getByRole('button', { name: /^Used 2 tools · \d+ s$/ });
    expect(summary).toHaveAttribute('aria-expanded', 'false');
    expect(container.querySelector('[data-step-id]')).toBeNull();

    const when = shortDate(SAMPLE_AS_OF);
    const sources = screen.getByRole('list', { name: 'Sources' });
    expect(within(sources).getByText(`gold_stock_features · ${when}`)).toBeInTheDocument();
    expect(screen.getByText(ADVICE)).toBeInTheDocument();

    await click(summary);
    expect(summary).toHaveAttribute('aria-expanded', 'true');
    expect(container.querySelectorAll('[data-step-id][data-step-state="done"]').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('li[data-step-id="step-1"]')).toHaveTextContent('Reading RELIANCE');
  });

  it('says when no data was used', async () => {
    const source = spySource({
      send: scripted([
        { event: 'accepted', data: { user_message: message({ id: 'u1' }), assistant_message_id: 'a1' } },
        { event: 'token', data: { text: 'A general answer.' } },
        {
          event: 'done',
          data: { message: message({ id: 'a1', role: 'assistant', text: 'A general answer.', elapsed_ms: 4000 }) },
        },
      ]),
    });
    const { container } = await mountPage('/assistant', source);

    await click(STARTING_PROMPTS[2].prompt);
    await waitFor(() => expect(container.querySelector('[data-run-phase="done"]')).not.toBeNull());

    expect(screen.getByText(NO_DATA_USED)).toBeInTheDocument();
    expect(screen.getByText(ADVICE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Used no tools · 4 s' })).toBeInTheDocument();
  });

  it('maps user_state to Your watchlist in Sources chips and step detail', async () => {
    const source = spySource({
      send: scripted([
        { event: 'accepted', data: { user_message: message({ id: 'u1' }), assistant_message_id: 'a1' } },
        {
          event: 'step',
          data: {
            id: 'w1',
            tool: 'get_my_watchlist',
            label: 'Reading your watchlist',
            state: 'done',
            source: 'user_state',
            as_of: null,
          },
        },
        { event: 'token', data: { text: 'Your watchlist holds RELIANCE.' } },
        {
          event: 'done',
          data: {
            message: message({
              id: 'a1',
              role: 'assistant',
              text: 'Your watchlist holds RELIANCE.',
              steps: [
                {
                  id: 'w1',
                  tool: 'get_my_watchlist',
                  label: 'Reading your watchlist',
                  state: 'done',
                  source: 'user_state',
                  as_of: null,
                },
              ],
              sources: [{ table: 'user_state', as_of: null }],
              elapsed_ms: 2000,
            }),
          },
        },
      ]),
    });
    const { container } = await mountPage('/assistant', source);

    await click(STARTING_PROMPTS[1].prompt);
    await waitFor(() => expect(container.querySelector('[data-run-phase="done"]')).not.toBeNull());

    const sources = screen.getByRole('list', { name: 'Sources' });
    expect(within(sources).getByText('Your watchlist')).toBeInTheDocument();
    expect(within(sources).queryByText('user_state')).toBeNull();

    await click(screen.getByRole('button', { name: 'Used 1 tool · 2 s' }));
    const stepRow = container.querySelector('li[data-step-id="w1"]') as HTMLElement;
    expect(stepRow).toHaveTextContent('Your watchlist');
    expect(stepRow).not.toHaveTextContent('user_state');
  });

  it('stop keeps the partial text and marks it Stopped', async () => {
    const { container } = await mountPage();
    useSampleClock();

    await click(QUESTION);
    await advance(1800);
    const partial = container.querySelector('[data-run-phase="writing"]')?.textContent ?? '';
    expect(partial).toMatch(/Over the sample/);

    await click('Stop');
    await finishTurn(container);

    const turn = container.querySelector('[data-run-phase="stopped"]') as HTMLElement;
    expect(turn).not.toBeNull();
    expect(within(turn).getByText(STOPPED)).toBeInTheDocument();
    expect(within(turn).getByRole('button', { name: 'Used 2 tools · 1 s' })).toBeInTheDocument();
    expect(turn.textContent).toContain('Over the sample');
    expect(turn.textContent).not.toContain('latest session');
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(sendButton()).toBeInTheDocument();
  });

  it('a stopped turn shows elapsed time live matching the reopened chat', async () => {
    window.history.replaceState(null, '', '/?sampleChat=slow');
    const source = spySource();
    const firstMount = await mountPage('/assistant', source);
    useSampleClock();

    await click(QUESTION);
    await advance(5_200);
    await click('Stop');
    await finishTurn(firstMount.container);

    const liveTurn = firstMount.container.querySelector('[data-run-phase="stopped"]') as HTMLElement;
    expect(within(liveTurn).getByRole('button', { name: 'Used 1 tool · 5 s' })).toBeInTheDocument();
    firstMount.unmount();
    act(() => {
      resetChatRuns();
    });
    vi.useRealTimers();

    const reopened = await mountPage('/assistant/sample-chat-1', source);
    const savedTurn = reopened.container.querySelector('[data-run-phase="stopped"]') as HTMLElement;
    expect(within(savedTurn).getByRole('button', { name: 'Used 1 tool · 5 s' })).toBeInTheDocument();
  });

  it('a failed turn hides the disclosure when it has no steps, and keeps it when it has steps', async () => {
    const noStepFail = scripted([
      { event: 'accepted', data: { user_message: message({ id: 'u1', text: QUESTION }), assistant_message_id: 'a1' } },
      { event: 'error', data: { code: 'model_unavailable', message: 'Model is down.', partial: null } },
    ]);
    const first = await mountPage('/assistant', spySource({ send: noStepFail }));
    await click(QUESTION);
    await waitFor(() => expect(first.container.querySelector('[data-run-phase="failed"]')).not.toBeNull());
    expect(first.container.querySelector('[data-run-phase="failed"] button[aria-expanded]')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Used / })).toBeNull();
    first.unmount();
    resetChatRuns();

    const withStepFail = scripted([
      { event: 'accepted', data: { user_message: message({ id: 'u2', text: QUESTION }), assistant_message_id: 'a2' } },
      {
        event: 'step',
        data: { id: 's1', tool: 'get_stock', label: 'Reading RELIANCE', state: 'failed', source: null, as_of: null },
      },
      { event: 'error', data: { code: 'timeout', message: 'Timed out.', partial: null } },
    ]);
    const second = await mountPage('/assistant', spySource({ send: withStepFail }));
    await click(QUESTION);
    await waitFor(() => expect(second.container.querySelector('[data-run-phase="failed"]')).not.toBeNull());
    expect(screen.getByRole('button', { name: /^Used 1 tool/ })).toBeInTheDocument();
  });

  it('offline model disables sending', async () => {
    const source = spySource({
      status: async () => ({ provider: 'ollama', model: 'qwen3.8:latest', available: false, loaded: false }),
    });
    await mountPage('/assistant', source);
    const user = userEvent.setup();

    expect(screen.getByText("The assistant's model isn't running. You can ask again once it's back.")).toBeInTheDocument();
    expect(screen.getByText(MODEL_OFFLINE)).toBeInTheDocument();
    expect(sendButton()).toBeDisabled();
    for (const { prompt } of STARTING_PROMPTS) {
      expect(screen.getByRole('button', { name: prompt })).toBeDisabled();
    }

    await user.click(screen.getByRole('button', { name: QUESTION }));
    await user.type(composer(), 'Hello{Enter}');

    expect(source.createSession).not.toHaveBeenCalled();
    expect(source.send).not.toHaveBeenCalled();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/assistant$/);
  });

  it('asleep model shows the slower-first-answer note', async () => {
    const source = spySource({
      status: async () => ({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: false }),
    });
    await mountPage('/assistant', source);

    expect(screen.getByText('The model is asleep, so the next answer takes about a minute longer.')).toBeInTheDocument();
    expect(screen.getByText(MODEL_ASLEEP)).toBeInTheDocument();
    expect(screen.queryByText(MODEL_OFFLINE)).toBeNull();
    // Asleep is a note, not a block.
    expect(screen.getByRole('button', { name: QUESTION })).toBeEnabled();
  });

  it('a ready model shows neither note', async () => {
    await mountPage('/assistant', spySource());

    expect(screen.queryByText(MODEL_ASLEEP)).toBeNull();
    expect(screen.queryByText(MODEL_OFFLINE)).toBeNull();
  });

  it('polls chat status every 10 s only while offline and clears the notice once available', async () => {
    let resolveFirst!: (value: ChatStatus) => void;
    const status = vi
      .fn<ChatSource['status']>()
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)))
      .mockResolvedValueOnce({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: true });
    await mountPage('/assistant', spySource({ status }));
    useSampleClock();

    await act(async () => {
      resolveFirst({ provider: 'ollama', model: 'qwen3.8:latest', available: false, loaded: false });
      await Promise.resolve();
    });
    await advance(0);
    expect(screen.getByText("The assistant's model isn't running. You can ask again once it's back.")).toBeInTheDocument();
    expect(screen.getByText(MODEL_OFFLINE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: QUESTION })).toBeDisabled();

    await advance(9_999);
    expect(status).toHaveBeenCalledTimes(1);

    await advance(1);
    expect(status).toHaveBeenCalledTimes(2);
    await advance(50);
    expect(screen.queryByText(MODEL_OFFLINE)).toBeNull();
    expect(screen.getByRole('button', { name: QUESTION })).toBeEnabled();

    // Once available, polling stops.
    await advance(30_000);
    expect(status).toHaveBeenCalledTimes(2);
  });

  it('does not poll chat status when the model is available', async () => {
    let resolveFirst!: (value: ChatStatus) => void;
    const status = vi
      .fn<ChatSource['status']>()
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)));
    await mountPage('/assistant', spySource({ status }));
    useSampleClock();

    await act(async () => {
      resolveFirst({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: true });
      await Promise.resolve();
    });
    await advance(0);
    expect(screen.queryByText(MODEL_OFFLINE)).toBeNull();

    await advance(30_000);
    expect(status).toHaveBeenCalledTimes(1);
  });

  it('invalidates chat status when a turn ends with model_unavailable so the offline notice appears', async () => {
    const status = vi
      .fn<ChatSource['status']>()
      .mockResolvedValueOnce({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: true })
      .mockResolvedValueOnce({ provider: 'ollama', model: 'qwen3.8:latest', available: false, loaded: false });
    const failing = scripted([
      { event: 'accepted', data: { user_message: message({ id: 'u1', text: QUESTION }), assistant_message_id: 'a1' } },
      { event: 'error', data: { code: 'model_unavailable', message: 'The model went away.', partial: null } },
    ]);
    const { container } = await mountPage('/assistant', spySource({ status, send: failing }));

    expect(screen.queryByText(MODEL_OFFLINE)).toBeNull();
    await click(QUESTION);

    await waitFor(() => expect(container.querySelector('[data-run-phase="failed"]')).not.toBeNull());
    await waitFor(() => expect(status).toHaveBeenCalledTimes(2));
    expect(screen.getByText("The assistant's model isn't running. You can ask again once it's back.")).toBeInTheDocument();
    expect(screen.getByText(MODEL_OFFLINE)).toBeInTheDocument();
    expect(sendButton()).toBeDisabled();
  });

  it('invalidates chat status when a turn ends with another error code', async () => {
    const status = vi.fn<ChatSource['status']>().mockResolvedValue({
      provider: 'ollama',
      model: 'qwen3.8:latest',
      available: true,
      loaded: true,
    });
    const failing = scripted([
      { event: 'accepted', data: { user_message: message({ id: 'u2', text: QUESTION }), assistant_message_id: 'a2' } },
      { event: 'error', data: { code: 'timeout', message: 'Timed out.', partial: null } },
    ]);
    const { container } = await mountPage('/assistant', spySource({ status, send: failing }));

    await click(QUESTION);
    await waitFor(() => expect(container.querySelector('[data-run-phase="failed"]')).not.toBeNull());
    await waitFor(() => expect(status).toHaveBeenCalledTimes(2));
  });

  it('invalidates chat status when a turn finishes so the asleep note disappears once loaded', async () => {
    const status = vi
      .fn<ChatSource['status']>()
      .mockResolvedValueOnce({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: false })
      .mockResolvedValueOnce({ provider: 'ollama', model: 'qwen3.8:latest', available: true, loaded: true });
    const completing = scripted([
      { event: 'accepted', data: { user_message: message({ id: 'u3', text: QUESTION }), assistant_message_id: 'a3' } },
      { event: 'token', data: { text: 'Loaded answer.' } },
      {
        event: 'done',
        data: { message: message({ id: 'a3', role: 'assistant', text: 'Loaded answer.', elapsed_ms: 1500 }) },
      },
    ]);
    const { container } = await mountPage('/assistant', spySource({ status, send: completing }));

    expect(screen.getByText(MODEL_ASLEEP)).toBeInTheDocument();
    await click(QUESTION);

    await waitFor(() => expect(container.querySelector('[data-run-phase="done"]')).not.toBeNull());
    await waitFor(() => expect(status).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(MODEL_ASLEEP)).toBeNull();
  });

  it('about param sets the stock chip and it is sent with the message', async () => {
    const source = spySource({ send: scripted([]) });
    await mountPage('/assistant?about=reliance', source);
    const user = userEvent.setup();

    const chip = screen.getByRole('button', { name: 'About: RELIANCE' });
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'About: funds' })).toHaveAttribute('aria-pressed', 'false');

    await user.type(composer(), 'How is it doing?{Enter}');

    await waitFor(() => expect(source.send).toHaveBeenCalled());
    const stock = { kind: 'stock', symbol: 'RELIANCE' };
    expect(source.createSession).toHaveBeenCalledWith(stock);
    expect(source.send.mock.calls[0]?.[1]).toBe('How is it doing?');
    expect(source.send.mock.calls[0]?.[2]).toEqual(stock);
  });

  it('ignores an about param that is not a symbol', async () => {
    await mountPage('/assistant?about=%3Cscript%3E', spySource());

    expect(screen.queryByRole('button', { name: /About: </ })).toBeNull();
    expect(screen.getByRole('button', { name: 'About: funds' })).toBeInTheDocument();
  });

  it('chips are chosen one at a time and sent with the message', async () => {
    const source = spySource({ send: scripted([]) });
    await mountPage('/assistant?about=TCS', source);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'About: funds' }));
    expect(screen.getByRole('button', { name: 'About: funds' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'About: TCS' })).toHaveAttribute('aria-pressed', 'false');

    await user.type(composer(), 'Compare them{Enter}');
    await waitFor(() => expect(source.send).toHaveBeenCalled());
    expect(source.send.mock.calls[0]?.[2]).toEqual({ kind: 'funds' });
  });

  it('Enter sends and Shift+Enter adds a line', async () => {
    const source = spySource({ send: scripted([]) });
    await mountPage('/assistant', source);
    const user = userEvent.setup();

    await user.type(composer(), 'first line{Shift>}{Enter}{/Shift}second line');
    expect(composer().value).toBe('first line\nsecond line');
    expect(source.send).not.toHaveBeenCalled();

    await user.type(composer(), '{Enter}');
    await waitFor(() => expect(source.send).toHaveBeenCalledTimes(1));
    expect(source.send.mock.calls[0]?.[1]).toBe('first line\nsecond line');
    // The box is emptied the moment the question goes, not when the answer ends.
    expect(composer().value).toBe('');
  });

  it('does not send an empty question', async () => {
    const source = spySource({ send: scripted([]) });
    await mountPage('/assistant', source);
    const user = userEvent.setup();

    expect(sendButton()).toBeDisabled();
    await user.type(composer(), '   {Enter}');
    expect(source.send).not.toHaveBeenCalled();
  });

  it('the counter appears from 3500 characters and blocks at 4000', async () => {
    await mountPage('/assistant', spySource());

    expect(composer().maxLength).toBe(4000);

    fireEvent.change(composer(), { target: { value: 'a'.repeat(3499) } });
    expect(screen.queryByText(/\/ 4,000/)).toBeNull();

    fireEvent.change(composer(), { target: { value: 'a'.repeat(3500) } });
    expect(screen.getByText('3,500 / 4,000')).toBeInTheDocument();
    expect(sendButton()).toBeEnabled();

    fireEvent.change(composer(), { target: { value: 'a'.repeat(5000) } });
    expect(composer().value).toHaveLength(4000);
    expect(screen.getByText('4,000 / 4,000')).toBeInTheDocument();
  });

  it('live region announces steps but never tokens', async () => {
    const { container } = await mountPage();
    useSampleClock();
    const live = screen.getByTestId('assistant-live');
    expect(live).toHaveAttribute('aria-live', 'polite');

    const heard = new Set<string>();
    const duringWriting = new Set<string>();
    fireEvent.click(screen.getByRole('button', { name: QUESTION }));
    heard.add(liveText());
    await act(async () => {
      await Promise.resolve();
    });
    for (let i = 0; i < 400; i += 1) {
      heard.add(liveText());
      if (container.querySelector('[data-run-phase="writing"]')) duringWriting.add(liveText());
      if (container.querySelector('[data-run-phase="done"]')) break;
      await advance(25);
    }
    heard.add(liveText());

    const all = [...heard].join(' | ');
    expect(all).toContain('Reading your question');
    expect(all).toContain('Reading RELIANCE');
    expect(all).toContain('Writing the answer');
    expect(heard.has('Answer ready')).toBe(true);
    for (const word of ['Over the sample', 'Reliance Industries', 'Window', 'RELIANCE finished']) {
      expect(all).not.toContain(word);
    }
    // While tokens stream, the region holds still: one message, never the text.
    expect(duringWriting.size).toBe(1);
    // The tokens are on the page, outside the live region.
    expect(within(container).getByText(ANSWER_START)).toBeInTheDocument();
    expect(live.contains(screen.getByText(ANSWER_START))).toBe(false);
  });

  it('live region announces Sending your question before the stream emits status', async () => {
    const pendingSend: ChatSource['send'] = () =>
      (async function* () {
        await new Promise(() => undefined);
        yield* [] as never[];
      })();
    await mountPage('/assistant', spySource({ send: pendingSend }));

    await click(QUESTION);
    await waitFor(() => expect(liveText()).toBe('Sending your question'));
  });

  it('an error stays inside the turn with Try again, which sends the same question', async () => {
    const failing = scripted([
      { event: 'accepted', data: { user_message: message({ id: 'u1', text: QUESTION }), assistant_message_id: 'a1' } },
      {
        event: 'error',
        data: { code: 'timeout', message: 'The model took too long. Try again.', partial: null },
      },
    ]);
    const source = spySource({ send: failing });
    const { container } = await mountPage('/assistant', source);

    await click(QUESTION);
    await waitFor(() => expect(container.querySelector('[data-run-phase="failed"]')).not.toBeNull());

    const turn = container.querySelector('[data-run-phase="failed"]') as HTMLElement;
    expect(within(turn).getByText('The model took too long. Try again.')).toBeInTheDocument();
    expect(within(turn).queryByText(ADVICE)).toBeNull();

    await click(TRY_AGAIN);
    await waitFor(() => expect(source.send).toHaveBeenCalledTimes(2));
    expect(source.send.mock.calls[1]?.[1]).toBe(QUESTION);
  });

  it('a stream that ends early shows a failed turn, not one stuck on writing', async () => {
    const source = spySource({
      send: scripted([
        { event: 'accepted', data: { user_message: message({ id: 'u1', text: QUESTION }), assistant_message_id: 'a1' } },
        { event: 'status', data: { phase: 'writing' } },
        { event: 'token', data: { text: 'Half an ans' } },
      ]),
    });
    const { container } = await mountPage('/assistant', source);

    await click(QUESTION);
    await waitFor(() => expect(container.querySelector('[data-run-phase="failed"]')).not.toBeNull());
    expect(screen.getByRole('button', { name: TRY_AGAIN })).toBeInTheDocument();
    expect(screen.getByText(/Half an ans/)).toBeInTheDocument();
  });

  it('gives the typed text back, and focus, when the session cannot be created', async () => {
    const source = spySource({
      createSession: async () => {
        throw new UnavailableError();
      },
    });
    await mountPage('/assistant', source);
    const user = userEvent.setup();

    await user.type(composer(), 'Keep this question{Enter}');

    await waitFor(() => expect(composer().value).toBe('Keep this question'));
    expect(document.activeElement).toBe(composer());
    expect(source.send).not.toHaveBeenCalled();
    // Nothing was asked, so no turn is left on the page.
    expect(screen.getByRole('button', { name: QUESTION })).toBeInTheDocument();
  });

  it('gives the typed text back when the session has expired', async () => {
    const source = spySource({
      createSession: async () => {
        throw new AuthError();
      },
    });
    await mountPage('/assistant', source);
    const user = userEvent.setup();

    await user.type(composer(), 'Still mine{Enter}');

    await waitFor(() => expect(composer().value).toBe('Still mine'));
    expect(document.activeElement).toBe(composer());
  });

  it('restores a pending draft for the matching chat or a new chat, then deletes the key without auto-sending', async () => {
    savePendingDraft({ sessionId: null, text: 'Draft for new chat', context: { kind: 'stock', symbol: 'TCS' } });
    const source = spySource();
    const firstMount = await mountPage('/assistant', source);

    expect(composer().value).toBe('Draft for new chat');
    expect(screen.getByRole('button', { name: 'About: TCS' })).toHaveAttribute('aria-pressed', 'true');
    expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).toBeNull();
    expect(source.createSession).not.toHaveBeenCalled();
    expect(source.send).not.toHaveBeenCalled();
    firstMount.unmount();

    // A draft for a specific session is ignored on /assistant and restored when that chat mounts.
    savePendingDraft({ sessionId: 'chat-7', text: 'Follow up after login', context: { kind: 'watchlist' } });
    const wrongMount = await mountPage('/assistant', source);
    expect(composer().value).toBe('');
    expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).not.toBeNull();
    wrongMount.unmount();

    const chatSource = spySource({
      getSession: async (id) => ({
        session: { id, title: 'Chat 7', context: null, created_at: 'x', updated_at: 'x', message_count: 0 },
        messages: [],
      }),
    });
    await mountPage('/assistant/chat-7', chatSource);
    expect(composer().value).toBe('Follow up after login');
    expect(screen.getByRole('button', { name: 'About: my watchlist' })).toHaveAttribute('aria-pressed', 'true');
    expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).toBeNull();
    expect(chatSource.send).not.toHaveBeenCalled();
  });

  it('gives the typed text back when the assistant is busy before the stream starts', async () => {
    const busy: ChatSource['send'] = () => ({
      [Symbol.asyncIterator]: () => ({
        next: async (): Promise<IteratorResult<never>> => {
          throw new BusyError('The assistant is busy. Try again in a minute.', 429);
        },
      }),
    });
    const source = spySource({ send: busy });
    const { container } = await mountPage('/assistant', source);
    const user = userEvent.setup();

    await user.type(composer(), 'Ask me later{Enter}');

    await waitFor(() => expect(composer().value).toBe('Ask me later'));
    expect(document.activeElement).toBe(composer());
    expect(container.querySelector('[data-run-phase]')).toBeNull();
  });

  it('a send that starts clears the box at once and keeps it clear', async () => {
    const { container } = await mountPage();
    useSampleClock();

    fireEvent.change(composer(), { target: { value: 'And the funds?' } });
    await click('Send');

    // The turn is still running: the box emptied when the question went, not when the answer ended.
    expect(composer().value).toBe('');
    expect(container.querySelector('[data-run-phase="writing"], [data-run-phase="thinking"], [data-run-phase="sending"]')).not.toBeNull();

    await finishTurn(container);
    expect(composer().value).toBe('');
  });

  it('keeps counting a running step from when it started after the reader leaves the chat and comes back', async () => {
    const gated: ChatSource['send'] = () =>
      (async function* () {
        await Promise.resolve();
        yield { event: 'accepted', data: { user_message: message({ id: 'u1', text: QUESTION }), assistant_message_id: 'a1' } } as const;
        yield { event: 'status', data: { phase: 'thinking' } } as const;
        yield {
          event: 'step',
          data: { id: 'call-1', tool: 'get_stock', label: 'Reading RELIANCE', state: 'running', source: null, as_of: null },
        } as const;
        await new Promise<void>((resolve) => setTimeout(resolve, 3_600_000));
      })();
    const { container } = await mountPage('/assistant', spySource({ send: gated }));
    useSampleClock();

    await click(QUESTION);
    await advance(2000);
    const row = () => container.querySelector('[data-step-id="call-1"]') as HTMLElement;
    expect(row()).toHaveTextContent(/· 2 s/);

    await click('Go elsewhere');
    expect(container.querySelector('[data-step-id]')).toBeNull();
    await advance(5000);
    await click('Back to the chat');

    // The run kept going while the page was away: seven seconds in, not a restart from zero.
    expect(row()).toHaveAttribute('data-step-state', 'running');
    expect(row()).toHaveTextContent(/· 7 s/);
    await advance(1000);
    expect(row()).toHaveTextContent(/· 8 s/);
  });

  it('keeps counting the current phase the same way', async () => {
    window.history.replaceState(null, '', '/?sampleChat=slow');
    const { container } = await mountPage();
    useSampleClock();

    await click(QUESTION);
    await advance(1000);
    await click('Go elsewhere');
    await advance(2000);
    await click('Back to the chat');

    expect(container.querySelector('[data-step-state="running"]')).toHaveTextContent(/· 3 s/);
  });

  it('returns focus to the composer after the turn', async () => {
    const { container } = await mountPage();
    useSampleClock();

    await click(QUESTION);
    expect(document.activeElement).not.toBe(composer());
    await finishTurn(container);

    expect(document.activeElement).toBe(composer());
  });

  it('keeps the page from re-rendering the chips and composer on every token', async () => {
    const { container } = await mountPage();
    useSampleClock();
    renders.chips = 0;
    renders.composer = 0;

    await click(QUESTION);
    await finishTurn(container);

    // Roughly a hundred tokens went by. Counted by the stand-ins below.
    expect(renders.chips).toBeLessThan(6);
    expect(renders.composer).toBeLessThan(6);
  });
});

const renders = vi.hoisted(() => ({ chips: 0, composer: 0 }));

type ChipsProps = ComponentProps<typeof ContextChips>;
type ComposerProps = ComponentProps<typeof Composer>;

// Stand-ins that count how often the page re-renders each one (a memo'd component only re-renders when its props change).
vi.mock('./ContextChips', async (importOriginal) => {
  const real = await importOriginal<{ ContextChips: typeof ContextChips }>();
  const Real = real.ContextChips;
  return {
    ...real,
    ContextChips: memo(function Counted(props: ChipsProps) {
      renders.chips += 1;
      return <Real {...props} />;
    }),
  };
});
vi.mock('./Composer', async (importOriginal) => {
  const real = await importOriginal<{ Composer: typeof Composer }>();
  const Real = real.Composer;
  return {
    ...real,
    Composer: memo(
      forwardRef<HTMLTextAreaElement, ComposerProps>(function Counted(props, ref) {
        renders.composer += 1;
        return <Real {...props} ref={ref} />;
      }),
    ),
  };
});
