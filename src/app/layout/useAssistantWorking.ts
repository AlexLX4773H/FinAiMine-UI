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
