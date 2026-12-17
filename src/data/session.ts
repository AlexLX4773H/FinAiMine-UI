import type { QueryClient } from '@tanstack/react-query';
import { AuthError } from './errors';

/**
 * Something the app asked for was refused because the session is gone (HTTP 401). The user is cached for minutes, so
 * nothing else would notice: ask for the user again, and the gate shows sign-in once that is refused too. One path for
 * every cause (a data query, a saved-state read or write), so none of them can leave the app on a page whose Try again
 * can never work.
 */
export function reportSessionExpired(client: QueryClient): void {
  // Already known to be signed out: asking again would only make another refusal, and so another report.
  if (client.getQueryState(['me'])?.error instanceof AuthError) return;
  void client.invalidateQueries({ queryKey: ['me'] });
}
