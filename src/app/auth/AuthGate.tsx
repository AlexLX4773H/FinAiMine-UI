import type { ReactNode } from 'react';
import { AuthError } from '../../data/errors';
import { useMe } from '../../data/queries';
import SignIn from '../../pages/SignIn';
import Unavailable from '../../pages/Unavailable';

/**
 * Nothing of the app shows until `/api/me` has answered. Signed out gives the sign-in page and an unreachable API gives
 * the "can't reach" page, both without the shell. A user already known stays on screen through a failed re-check, unless
 * that check says the session is gone.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const me = useMe();
  if (me.error instanceof AuthError) return <SignIn />;
  if (me.data) return <>{children}</>;
  // A blank page, not a spinner: this is a fraction of a second on a good connection.
  if (me.isPending) return <div aria-busy="true" />;
  return <Unavailable onRetry={() => void me.refetch()} busy={me.isFetching} />;
}
