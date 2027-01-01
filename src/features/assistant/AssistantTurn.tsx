import { ChevronRight } from 'lucide-react';
import { memo, useId, useMemo, useState } from 'react';
import type { ChatMessage, ChatStep, SourceRef } from '../../data/contract';
import { useMe } from '../../data/queries';
import { resolveWorkspaceLinks } from '../../data/session';
import { env } from '../../env';
import styles from './AssistantTurn.module.css';
import { ANSWER_FAILED, REASONING, STOPPED, TRY_AGAIN, usedTools } from './copy';
import { Markdown } from './Markdown';
import { isActive } from './runPhase';
import type { RunState } from './runReducer';
import { SourcesFooter } from './SourcesFooter';
import { Steps } from './Steps';
import { SuggestedQuestions } from './SuggestedQuestions';
import { formatSeconds } from './useElapsed';

/** What a turn shows, whether it comes from a live run or from a saved message. */
export interface TurnView {
  phase: RunState['phase'];
  steps: ChatStep[];
  stepStartedAt: Record<string, number>;
  phases: RunState['phases'];
  ahead: number | null;
  startedAt: number | null;
  phaseStartedAt: number | null;
  text: string;
  reasoning: string;
  sources: SourceRef[];
  crossCountry: boolean;
  elapsedMs: number | null;
  error: string | null;
}

/** The tables a set of steps read, in the order first used, as the server would list them. */
function sourcesFromSteps(steps: ChatStep[]): SourceRef[] {
  const seen = new Set<string>();
  const out: SourceRef[] = [];
  for (const step of steps) {
    if (step.state !== 'done' || !step.source) continue;
    for (const raw of step.source.split(',')) {
      const table = raw.trim();
      const key = `${table}|${step.as_of ?? ''}`;
      if (!table || seen.has(key)) continue;
      seen.add(key);
      out.push({ table, as_of: step.as_of });
    }
  }
  return out;
}

export function turnFromRun(run: RunState): TurnView {
  return {
    phase: run.phase,
    steps: run.steps,
    stepStartedAt: run.stepStartedAt,
    phases: run.phases,
    ahead: run.ahead,
    startedAt: run.startedAt,
    phaseStartedAt: run.phaseStartedAt,
    text: run.text,
    reasoning: run.reasoning,
    sources: run.final?.sources ?? sourcesFromSteps(run.steps),
    crossCountry: run.final?.cross_country === true,
    elapsedMs: run.final?.elapsed_ms ?? run.elapsedMs,
    error: run.error?.message ?? null,
  };
}

export function turnFromMessage(message: ChatMessage): TurnView {
  const phase: RunState['phase'] =
    message.status === 'complete' ? 'done' : message.status === 'stopped' ? 'stopped' : 'failed';
  return {
    phase,
    steps: message.steps,
    stepStartedAt: {},
    phases: [],
    ahead: null,
    startedAt: null,
    phaseStartedAt: null,
    text: message.text,
    reasoning: '',
    sources: message.sources,
    crossCountry: message.cross_country === true,
    elapsedMs: message.elapsed_ms,
    error: phase === 'failed' ? ANSWER_FAILED : null,
  };
}

function Disclosure({
  label,
  open,
  onToggle,
  controls,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  controls: string;
}) {
  return (
    <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={controls} onClick={onToggle}>
      {label}
      <ChevronRight size={14} strokeWidth={1.5} className={styles.chevron} aria-hidden="true" />
    </button>
  );
}

interface AssistantTurnProps {
  view: TurnView;
  /** Present on the last turn when it failed. */
  onRetry?: () => void;
  /** Optional next-question suggestions, passed for the newest complete answer only. */
  suggestions?: readonly string[];
  onPickSuggestion?: (prompt: string) => void;
}

/**
 * One answer: the steps (live while it runs, folded to one line after), the reasoning if there is any, the answer as
 * markdown, and under it the sources and the advice line. Errors stay inside the turn.
 */
export function AssistantTurn({ view, onRetry, suggestions, onPickSuggestion }: AssistantTurnProps) {
  const stepsId = useId();
  const reasoningId = useId();
  const { wikiOrigin } = resolveWorkspaceLinks(useMe().data, env.workspaceUrl);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const running = isActive(view.phase);
  const showDisclosure = !running && (view.phase !== 'failed' || view.steps.length > 0);
  const stepsProps = {
    steps: view.steps,
    stepStartedAt: view.stepStartedAt,
    phases: view.phases,
    phase: view.phase,
    ahead: view.ahead,
    startedAt: view.startedAt,
    phaseStartedAt: view.phaseStartedAt,
  };
  const elapsed = view.elapsedMs === null ? null : formatSeconds(view.elapsedMs / 1000);

  return (
    <article className={styles.turn} aria-label="Assistant" data-run-phase={view.phase}>
      {running ? (
        <Steps {...stepsProps} />
      ) : showDisclosure ? (
        <>
          <Disclosure
            label={usedTools(view.steps.length, elapsed)}
            open={stepsOpen}
            onToggle={() => setStepsOpen((open) => !open)}
            controls={stepsId}
          />
          <div id={stepsId} hidden={!stepsOpen}>
            {stepsOpen && <Steps {...stepsProps} />}
          </div>
        </>
      ) : null}
      {view.reasoning && (
        <div>
          <Disclosure
            label={REASONING}
            open={reasoningOpen}
            onToggle={() => setReasoningOpen((open) => !open)}
            controls={reasoningId}
          />
          <div id={reasoningId} hidden={!reasoningOpen}>
            {reasoningOpen && <p className={styles.reasoning}>{view.reasoning}</p>}
          </div>
        </div>
      )}
      {view.text && <Markdown text={view.text} wikiOrigin={wikiOrigin} />}
      {view.phase === 'stopped' && <p className={styles.stopped}>{STOPPED}</p>}
      {view.phase === 'failed' && (
        <div className={styles.error}>
          <p className={styles.errorText}>{view.error ?? ANSWER_FAILED}</p>
          {onRetry && (
            <button type="button" className={styles.retry} onClick={onRetry}>
              {TRY_AGAIN}
            </button>
          )}
        </div>
      )}
      {(view.phase === 'done' || view.phase === 'stopped') && (
        <SourcesFooter sources={view.sources} crossCountry={view.phase === 'done' && view.crossCountry} />
      )}
      {view.phase === 'done' && suggestions && suggestions.length > 0 && onPickSuggestion && (
        <SuggestedQuestions suggestions={suggestions} onPick={onPickSuggestion} />
      )}
    </article>
  );
}

/** A saved answer: it never changes while the page is open, so it is drawn once (apart from optional suggestions on the newest one). */
export const SavedAssistantTurn = memo(function SavedAssistantTurn({
  message,
  onRetry,
  suggestions,
  onPickSuggestion,
}: {
  message: ChatMessage;
  onRetry?: () => void;
  suggestions?: readonly string[];
  onPickSuggestion?: (prompt: string) => void;
}) {
  const view = useMemo(() => turnFromMessage(message), [message]);
  return <AssistantTurn view={view} onRetry={onRetry} suggestions={suggestions} onPickSuggestion={onPickSuggestion} />;
});
