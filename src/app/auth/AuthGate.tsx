import type { ReactNode } from 'react';
import { AuthError } from '../../data/errors';
import { useMe } from '../../data/queries';
import SignIn from '../../pages/SignIn';
import { useServiceStatus } from '../services/serviceStatus';

/**
 * Protects private data while keeping the shell alive during backend outages.
 * - HTTP 401 (`AuthError`) always shows SignIn with no shell and no private content.
 * - Signed-in users (`me.data`) see the app shell normally.
 * - When Data is unreachable (`/api/me` failed with a non-401 error, or the independent
 *   Data health probe failed), the shell still renders so the top banner and Retry remain
 *   accessible; AppShell suppresses private/data-dependent routes while `me.data` is absent.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const services = useServiceStatus();

  if (me.error instanceof AuthError) return <SignIn />;
  if (me.data) return <>{children}</>;
  if (services.dataUnavailable || me.isError) return <>{children}</>;
  // A blank page, not a spinner: this is a fraction of a second on a healthy connection.
  return <div aria-busy="true" />;
}
