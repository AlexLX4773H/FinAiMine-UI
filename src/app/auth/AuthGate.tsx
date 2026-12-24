import { useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import type { Role } from '../../data/contract';
import { AuthError } from '../../data/errors';
import { useMe } from '../../data/queries';
import {
  clearUiSessionCaches,
  normaliseMe,
  notifyUiAuthChanged,
  refreshUiPermissionCaches,
  setActiveUiUser,
  subscribeUiAuthChanged,
} from '../../data/session';
import { resetChatRuns } from '../../features/assistant/ChatRunProvider';
import { clearPendingDraft } from '../../features/assistant/pendingDraft';
import SignIn from '../../pages/SignIn';
import { useServiceStatus } from '../services/serviceStatus';
import { clearCachedUiCsrf } from './uiAuth';

const FOCUS_RECHECK_COOLDOWN_MS = 1000;

/**
 * Protects private data while keeping the shell alive during backend outages.
 * - HTTP 401 (`AuthError`) always shows SignIn with no shell and no private content.
 * - Signed-in users (`me.data`) see the app shell normally, keyed by username so switching
 *   accounts cleanly resets all component state, chat runs, and cached queries.
 * - Listens for sibling-tab UI auth transitions and tab focus/bfcache restore to re-check `/api/me`.
 * - When Data is unreachable (`/api/me` failed with a non-401 error, or the independent
 *   Data health probe failed), the shell still renders so the top banner and Retry remain
 *   accessible; AppShell suppresses private/data-dependent routes while `me.data` is absent.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const services = useServiceStatus();
  const queryClient = useQueryClient();
  const lastAuthRef = useRef<{ username: string; role: Role; predictions: boolean } | null>(null);
  const lastFocusCheckRef = useRef(0);
  const shellGenRef = useRef(0);

  const current = me.data ? normaliseMe(me.data) : null;
  const username = current?.username ?? null;
  const role = current?.role ?? null;
  const predictions = current?.predictions ?? null;
  const signedOut = me.error instanceof AuthError;

  // Detect account switches before rendering children so a different user never shares component state
  // or sees the previous user's activeUiUser, while recovering from an initial outage keeps the shell mounted.
  if (username !== null && lastAuthRef.current !== null && lastAuthRef.current.username !== username) {
    shellGenRef.current += 1;
  }

  useEffect(() => {
    const prev = lastAuthRef.current;
    if (username !== null && role !== null && predictions !== null) {
      if (prev !== null && prev.username !== username) {
        clearCachedUiCsrf();
        resetChatRuns();
        clearUiSessionCaches(queryClient);
        clearPendingDraft();
        notifyUiAuthChanged();
      } else if (prev !== null && (prev.role !== role || prev.predictions !== predictions)) {
        const roleChanged = prev.role !== role;
        if (roleChanged || (prev.predictions && !predictions)) {
          resetChatRuns();
        }
        refreshUiPermissionCaches(queryClient, roleChanged);
      }
      lastAuthRef.current = { username, role, predictions };
      setActiveUiUser(username);
      return;
    }
    if (signedOut) {
      if (prev !== null) {
        clearCachedUiCsrf();
        resetChatRuns();
        clearUiSessionCaches(queryClient);
        notifyUiAuthChanged();
      }
      lastAuthRef.current = null;
      setActiveUiUser(null);
    }
  }, [username, role, predictions, signedOut, queryClient]);

  useEffect(() => {
    return () => {
      setActiveUiUser(null);
    };
  }, []);

  useEffect(() => {
    const recheck = (ignoreCooldown: boolean) => {
      const now = Date.now();
      if (!ignoreCooldown && now - lastFocusCheckRef.current < FOCUS_RECHECK_COOLDOWN_MS) return;
      lastFocusCheckRef.current = now;
      void queryClient.invalidateQueries({ queryKey: ['me'] });
    };
    const unsubscribe = subscribeUiAuthChanged(() => recheck(true));
    const onFocus = () => recheck(false);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') recheck(false);
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) recheck(true);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [queryClient]);

  if (signedOut) return <SignIn />;
  if (me.data) return <Fragment key={shellGenRef.current}>{children}</Fragment>;
  if (services.dataUnavailable || me.isError) return <Fragment key={shellGenRef.current}>{children}</Fragment>;
  // A blank page, not a spinner: this is a fraction of a second on a healthy connection.
  return <div aria-busy="true" />;
}
