import { useLocation, useMatch } from 'react-router-dom';
import { useActiveRuns } from '../../features/assistant/ChatRunProvider';
import { stripCountryPrefix } from '../country/country';
import { useCountry, useCountryPath } from '../country/CountryContext';
import { ASSISTANT } from './navItems';

/** What the Assistant item's name says while an answer is being written elsewhere: the rail's tooltip and the phone bar's cell. */
export const ASSISTANT_WORKING = `${ASSISTANT.label} \u00b7 working`;

/** Whether an answer for the current country is being written in a chat other than the one on screen. */
export function useAssistantWorkingAway(): boolean {
  const runs = useActiveRuns();
  const country = useCountry();
  const inMatch = useMatch('/assistant/:sessionId')?.params.sessionId;
  const usMatch = useMatch('/us/assistant/:sessionId')?.params.sessionId;
  const open = inMatch ?? usMatch;
  return runs.some((run) => run.market === country.id && run.sessionId !== open);
}

/** Where the Assistant nav link points: the newest active run for the current country while one is running, otherwise the country's `/assistant`. */
export function useAssistantHref(): string {
  const runs = useActiveRuns();
  const country = useCountry();
  const countryPath = useCountryPath();
  const scoped = runs.filter((run) => run.market === country.id);
  if (scoped.length === 0) return countryPath(ASSISTANT.to);
  let newest = scoped[0];
  for (const run of scoped) {
    if ((run.startedAt ?? 0) >= (newest.startedAt ?? 0)) newest = run;
  }
  return countryPath(`${ASSISTANT.to}/${encodeURIComponent(newest.sessionId)}`);
}

/** Whether the current route is on the Assistant page (new chat or any chat), regardless of which chat the nav link targets. */
export function useAssistantActive(): boolean {
  const { pathname } = useLocation();
  const path = stripCountryPrefix(pathname);
  return path === ASSISTANT.to || path.startsWith(`${ASSISTANT.to}/`);
}
