import { useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { Role } from '../../data/contract';
import { useMe } from '../../data/queries';
import {
  clearUiSessionCaches,
  clearUsCaches,
  normaliseMe,
  notifyUiAuthChanged,
  refreshUiPermissionCaches,
  setActiveUiAccountId,
  setActiveUiUser,
  subscribeUiAuthChanged,
  uiSession,
  useSessionPhase,
} from '../../data/session';
import { resetChatRuns, saveUnsentQuestion } from '../../features/assistant/ChatRunProvider';
import { clearPendingDraft } from '../../features/assistant/pendingDraft';
import { clearLastPortfolioId } from '../../features/portfolio/lastPortfolio';
import SignIn from '../../pages/SignIn';
import { useServiceStatus } from '../services/serviceStatus';
import { clearCachedUiCsrf } from './uiAuth';

const FOCUS_RECHECK_COOLDOWN_MS = 1000;
const UNCONFIRMED_RETRY_MS = 3000;
const AUTH_INERT_ATTR = 'data-auth-inert';

function setChildInert(el: Element, inert: boolean): void {
  if (!(el instanceof HTMLElement)) return;
  if (inert) {
    if (!el.hasAttribute('inert')) {
      el.setAttribute('inert', '');
      el.setAttribute(AUTH_INERT_ATTR, 'true');
    }
  } else if (el.hasAttribute(AUTH_INERT_ATTR)) {
    el.removeAttribute('inert');
    el.removeAttribute(AUTH_INERT_ATTR);
  }
}

function applyDocumentMask(masked: boolean): () => void {
  const root = document.documentElement;
  if (masked) {
    root.dataset.authMasked = 'true';
    for (const child of document.body.children) setChildInert(child, true);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element) setChildInert(node, true);
        }
      }
    });
    observer.observe(document.body, { childList: true });
    return () => {
      observer.disconnect();
    };
  }
  delete root.dataset.authMasked;
  for (const child of document.body.children) setChildInert(child, false);
  return () => undefined;
}

/**
 * Protects private data while keeping the shell alive during backend outages.
 * - HTTP 401 (`AuthError`) always shows SignIn with no shell and no private content.
 * - Signed-in users (`me.data`) see the app shell normally, keyed by shell generation so switching
 *   accounts (or recreating an account under the same name with a new `account_id`) resets all
 *   component state, open dialogs, chat runs, toasts, and cached queries.
 * - Immediately masks `#root`, portals, dialogs, and toasts when a sibling tab begins switching or
 *   signing out, or when restoring a page, until a fresh identity check succeeds.
 * - Keeps an open draft intact when `/api/me` confirms the same account.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const services = useServiceStatus();
  const queryClient = useQueryClient();
  const lastAuthRef = useRef<{
    username: string;
    accountId: string | undefined;
    role: Role;
    predictions: boolean;
    usAccess: boolean;
  } | null>(null);
  const lastFocusCheckRef = useRef(0);
  const phase = useSessionPhase();
  const masked = phase === 'checking';
  const [shellGen, setShellGen] = useState(0);

  const current = me.data ? normaliseMe(me.data) : null;
  const username = current?.username ?? null;
  const accountId = current?.account_id;
  const role = current?.role ?? null;
  const predictions = current?.predictions ?? null;
  const usAccess = current?.us_access === true;
  const signedOut = phase === 'expired';

  const accountChanged =
    username !== null &&
    lastAuthRef.current !== null &&
    (lastAuthRef.current.username !== username || (lastAuthRef.current.accountId ?? '') !== (accountId ?? ''));

  useLayoutEffect(() => {
    return applyDocumentMask(masked);
  }, [masked]);

  useEffect(() => {
    return () => {
      delete document.documentElement.dataset.authMasked;
      for (const child of document.body.children) setChildInert(child, false);
    };
  }, []);

  useEffect(() => {
    const prev = lastAuthRef.current;
    // A refused check keeps the last user in the cache, so signed out is asked first.
    if (!signedOut && username !== null && role !== null && predictions !== null) {
      const switched =
        prev !== null && (prev.username !== username || (prev.accountId ?? '') !== (accountId ?? ''));
      if (switched) {
        toast.dismiss();
        clearCachedUiCsrf();
        resetChatRuns();
        clearUiSessionCaches(queryClient);
        clearPendingDraft();
        clearLastPortfolioId(prev.username, prev.accountId);
        if (prev.username === username) clearLastPortfolioId(username, prev.accountId);
        notifyUiAuthChanged();
        lastAuthRef.current = { username, accountId, role, predictions, usAccess };
        setActiveUiUser(username);
        setActiveUiAccountId(accountId ?? null);
        setShellGen((gen) => gen + 1);
        return;
      } else if (prev !== null && (prev.role !== role || prev.predictions !== predictions || prev.usAccess !== usAccess)) {
        const roleChanged = prev.role !== role;
        const usChanged = prev.usAccess !== usAccess;
        const usLost = prev.usAccess && !usAccess;
        // An answer being written may hold estimates or wiki text the account no longer sees. Other changes leave it alone.
        if ((prev.predictions && !predictions) || (roleChanged && role === 'viewer')) resetChatRuns();
        if (usLost) {
          clearUsCaches(queryClient);
        }
        refreshUiPermissionCaches(queryClient, roleChanged || usChanged);
      }
      if (prev === null) {
        // Fresh sign-in / load completed: wake any sibling tab masked during a switch.
        notifyUiAuthChanged();
      }
      lastAuthRef.current = { username, accountId, role, predictions, usAccess };
      setActiveUiUser(username);
      setActiveUiAccountId(accountId ?? null);
      return;
    }
    if (signedOut) {
      toast.dismiss();
      if (prev !== null) {
        clearCachedUiCsrf();
        saveUnsentQuestion(prev.username, prev.accountId);
        resetChatRuns();
        clearUiSessionCaches(queryClient);
        notifyUiAuthChanged();
      }
      lastAuthRef.current = null;
      setActiveUiUser(null);
      setActiveUiAccountId(null);
    }
  }, [username, accountId, role, predictions, usAccess, signedOut, queryClient]);

  useEffect(() => {
    return () => {
      setActiveUiUser(null);
      setActiveUiAccountId(null);
    };
  }, []);

  useEffect(() => {
    const session = uiSession(queryClient);
    const recheck = (force = false) => {
      const now = Date.now();
      if (!force && session.snapshot().phase === 'active' && now - lastFocusCheckRef.current < FOCUS_RECHECK_COOLDOWN_MS) return;
      lastFocusCheckRef.current = now;
      void queryClient.refetchQueries({ queryKey: ['me'], exact: true });
    };
    const unsubscribe = subscribeUiAuthChanged((kind) => {
      toast.dismiss();
      session.suspend();
      if (kind === 'changed') recheck(true);
    });
    const onFocus = () => recheck();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') recheck();
    };
    // The capture-phase preference flush runs first. Freeze the remaining work before
    // the document can enter the back/forward cache.
    const onPageHide = () => session.suspend();
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      session.suspend();
      recheck(true);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [queryClient]);

  // A paused query resumes on reconnect. Failed checks retry only while the gate is locked.
  useEffect(() => {
    if (!masked || !me.isError || me.fetchStatus !== 'idle') return;
    const timer = window.setTimeout(() => {
      void queryClient.refetchQueries({ queryKey: ['me'], exact: true });
    }, UNCONFIRMED_RETRY_MS);
    return () => window.clearTimeout(timer);
  }, [masked, me.isError, me.fetchStatus, me.errorUpdatedAt, queryClient]);

  if (signedOut) return <SignIn />;
  // Hold children off for the single commit while an account switch clears caches and drafts.
  if (accountChanged) return <div aria-busy="true" />;
  if (me.data) return <Fragment key={shellGen}>{children}</Fragment>;
  if (services.dataUnavailable || me.isError) return <Fragment key={shellGen}>{children}</Fragment>;
  // A blank page, not a spinner: this is a fraction of a second on a healthy connection.
  return <div aria-busy="true" />;
}
