import { useMemo, useRef } from 'react';
import type { ChatContext, ChatMessage } from '../../data/contract';
import { AssistantTurn, SavedAssistantTurn, turnFromRun, type TurnView } from './AssistantTurn';
import styles from './Conversation.module.css';
import type { RunState } from './runReducer';
import { UserTurn } from './UserTurn';
import { useFollowBottom } from './useFollowBottom';

export interface AskedQuestion {
  text: string;
  context: ChatContext | null;
  /** When it was sent (epoch ms). */
  at: number;
}

interface ConversationProps {
  /** The chat as saved. The turn the run is on is left out of this list: the run draws it. */
  messages: ChatMessage[];
  run: RunState;
  /** The question just sent, until the stream confirms it. Shown at once, before the run has started. */
  pending: AskedQuestion | null;
  /** The last question asked in this chat: what *Try again* sends when the stream never said what the question was. */
  lastAsked: AskedQuestion | null;
  onRetry: (text: string, context: ChatContext | null) => void;
  /** Optional next-question suggestions for the newest complete answer. */
  suggestions?: readonly string[];
  onPickSuggestion?: (prompt: string) => void;
}

/** A turn that has been asked but has not started: the session is still being made. */
function sendingView(at: number): TurnView {
  return {
    phase: 'sending',
    steps: [],
    stepStartedAt: {},
    phases: [],
    ahead: null,
    startedAt: at,
    phaseStartedAt: at,
    text: '',
    reasoning: '',
    sources: [],
    crossCountry: false,
    elapsedMs: null,
    error: null,
  };
}

/**
 * The turns of a chat, oldest first. One source for each turn: while a run holds a turn (live or finished) the run draws it
 * and the saved copies of its two messages are skipped; every other turn comes from the saved messages.
 */
export function Conversation({
  messages,
  run,
  pending,
  lastAsked,
  onRetry,
  suggestions,
  onPickSuggestion,
}: ConversationProps) {
  const rootRef = useRef<HTMLDivElement>(null);

  const history = useMemo(() => {
    const held = new Set<string>();
    for (const id of [run.userMessage?.id, run.assistantId, run.final?.id]) if (id) held.add(id);
    return messages.filter((message) => !held.has(message.id));
  }, [messages, run.userMessage, run.assistantId, run.final]);

  const live = run.phase !== 'idle' || pending !== null;
  const heard = run.userMessage
    ? { text: run.userMessage.text, context: run.userMessage.context }
    : pending
      ? { text: pending.text, context: pending.context }
      : null;
  const liveView = run.phase === 'idle' && pending ? sendingView(pending.at) : turnFromRun(run);
  const again = heard ?? lastAsked;
  const retryLive = run.phase === 'failed' && again ? () => onRetry(again.text, again.context) : undefined;

  // A saved turn that failed can be tried again if nothing came after it.
  const last = history[history.length - 1];
  const before = history[history.length - 2];
  const retrySaved =
    !live && last?.role === 'assistant' && last.status === 'failed' && before?.role === 'user'
      ? () => onRetry(before.text, before.context)
      : undefined;

  const turns = history.length + (live ? 2 : 0);
  const suggestionCount = suggestions?.length ?? 0;
  useFollowBottom(
    rootRef,
    `${run.text.length}|${run.steps.length}|${run.phases.length}|${run.phase}|${suggestionCount}`,
    turns,
  );

  return (
    <div className={styles.root} ref={rootRef}>
      {history.map((message) =>
        message.role === 'user' ? (
          <UserTurn key={message.id} text={message.text} context={message.context} />
        ) : (
          <SavedAssistantTurn
            key={message.id}
            message={message}
            onRetry={message === last ? retrySaved : undefined}
            suggestions={!live && message === last ? suggestions : undefined}
            onPickSuggestion={!live && message === last ? onPickSuggestion : undefined}
          />
        ),
      )}
      {live && (
        <>
          {heard && <UserTurn text={heard.text} context={heard.context} />}
          <AssistantTurn
            view={liveView}
            onRetry={retryLive}
            suggestions={run.phase === 'done' && pending === null ? suggestions : undefined}
            onPickSuggestion={run.phase === 'done' && pending === null ? onPickSuggestion : undefined}
          />
        </>
      )}
    </div>
  );
}

