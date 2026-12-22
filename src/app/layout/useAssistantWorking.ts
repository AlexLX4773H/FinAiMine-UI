import { useMatch } from 'react-router-dom';
import { useActiveRuns } from '../../features/assistant/ChatRunProvider';
import { ASSISTANT } from './navItems';

/** What the Assistant item's name says while an answer is being written elsewhere: the rail's tooltip and the phone bar's cell. */
export const ASSISTANT_WORKING = `${ASSISTANT.label} \u00b7 working`;

/** Whether an answer is being written in a chat other than the one on screen (that one shows its own steps). */
export function useAssistantWorkingAway(): boolean {
  const runs = useActiveRuns();
  const open = useMatch('/assistant/:sessionId')?.params.sessionId;
  return runs.some((run) => run.sessionId !== open);
}

/** Where the Assistant nav link points: the newest active run while one is running, otherwise `/assistant`. */
export function useAssistantHref(): string {
  const runs = useActiveRuns();
  if (runs.length === 0) return ASSISTANT.to;
  let newest = runs[0];
  for (const run of runs) {
    if ((run.startedAt ?? 0) >= (newest.startedAt ?? 0)) newest = run;
  }
  return `${ASSISTANT.to}/${encodeURIComponent(newest.sessionId)}`;
}

/** Whether the current route is on the Assistant page (new chat or any chat), regardless of which chat the nav link targets. */
export function useAssistantActive(): boolean {
  return useMatch({ path: ASSISTANT.to, end: false }) !== null;
}
