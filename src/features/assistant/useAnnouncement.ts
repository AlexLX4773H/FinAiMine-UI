import { useRef } from 'react';
import { ANSWER_FAILED, ANSWER_READY, STOPPED } from './copy';
import { isActive } from './runPhase';
import type { RunState } from './runReducer';
import { currentRowLabel } from './stepRows';

/**
 * What the page's polite live region says: the words of the row the turn is on while it runs, then how it ended. Never the
 * answer's tokens (they change `text`, which this does not read), and never the end of a run that was already over when
 * the page opened, because nothing happened in front of the reader.
 */
export function useAnnouncement(sessionId: string | undefined, run: RunState): string {
  const key = `${sessionId ?? 'new'}|${run.startedAt ?? 'none'}`;
  const seen = useRef({ key, sawRunning: isActive(run.phase) });
  if (seen.current.key !== key) seen.current = { key, sawRunning: isActive(run.phase) };
  else if (isActive(run.phase)) seen.current.sawRunning = true;

  switch (run.phase) {
    case 'idle':
      return '';
    case 'sending':
    case 'queued':
    case 'loading_model':
    case 'thinking':
    case 'writing':
      return currentRowLabel(run);
    case 'done':
      return seen.current.sawRunning ? ANSWER_READY : '';
    case 'stopped':
      return seen.current.sawRunning ? STOPPED : '';
    case 'failed':
      return seen.current.sawRunning ? (run.error?.message ?? ANSWER_FAILED) : '';
    default: {
      const _exhaustive: never = run.phase;
      return _exhaustive;
    }
  }
}
