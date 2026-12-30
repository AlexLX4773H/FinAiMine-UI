import { useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { Me, Role } from '../../data/contract';
import { AuthError } from '../../data/errors';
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
} from '../../data/session';
import { resetChatRuns, saveUnsentQuestion } from '../../features/assistant/ChatRunProvider';
import { clearPendingDraft } from '../../features/assistant/pendingDraft';
import { clearLastPortfolioId } from '../../features/portfolio/lastPortfolio';
import SignIn from '../../pages/SignIn';
import { useServiceStatus } from '../services/serviceStatus';
import { clearCachedUiCsrf } from './uiAuth';

const FOCUS_RECHECK_COOLDOWN_MS = 1000;
/** Another tab's switch hides the page at once. This is only for a check that is slow, so a normal focus never blinks. */
const FOCUS_MASK_DELAY_MS = 1000;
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
 *   signing out, and masks after a second if a focus re-check of `/api/me` has not yet answered.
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
  const focusTimerRef = useRef<number | null>(null);
  const pendingSwitchRef = useRef(false);
  const checkSeqRef = useRef(0);
  const [shellGen, setShellGen] = useState(0);
  const [masked, setMasked] = useState(false);

  const current = me.data ? normaliseMe(me.data) : null;
  const username = current?.username ?? null;
  const accountId = current?.account_id;
  const role = current?.role ?? null;
  const predictions = current?.predictions ?? null;
  const usAccess = current?.us_access === true;
  // Stays true through an outage on the sign-in page: the last user is still cached, and must not come back with it.
  const refusedRef = useRef(false);
  if (me.error instanceof AuthError) refusedRef.current = true;
  else if (me.isSuccess) refusedRef.current = false;
  const signedOut = refusedRef.current;

  const accountChanged =
    username !== null &&
    lastAuthRef.current !== null &&
    (lastAuthRef.current.username !== username || (lastAuthRef.current.accountId ?? '') !== (accountId ?? ''));

  useEffect(() => {
    return applyDocumentMask(masked);
  }, [masked]);

  useEffect(() => {
    return () => {
      if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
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
        pendingSwitchRef.current = false;
        setMasked(false);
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
        if (roleChanged || usLost || (prev.predictions && !predictions)) {
          resetChatRuns();
        }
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
      pendingSwitchRef.current = false;
      setMasked(false);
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
    const clearFocusTimer = () => {
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
    };

    const recheck = (ignoreCooldown: boolean, maskImmediately: boolean, delayMs: number) => {
      const now = Date.now();
      if (!ignoreCooldown && now - lastFocusCheckRef.current < FOCUS_RECHECK_COOLDOWN_MS) return;
      lastFocusCheckRef.current = now;
      clearFocusTimer();
      const seq = checkSeqRef.current + 1;
      checkSeqRef.current = seq;
      if (maskImmediately) {
        setMasked(true);
      } else if (delayMs > 0) {
        focusTimerRef.current = window.setTimeout(() => {
          focusTimerRef.current = null;
          if (checkSeqRef.current === seq) setMasked(true);
        }, delayMs);
      }
      void queryClient.refetchQueries({ queryKey: ['me'], exact: true }).finally(() => {
        if (checkSeqRef.current !== seq) return;
        clearFocusTimer();
        // A failed check keeps the old answer in the cache, which confirms nobody. Another tab started a switch, so stay
        // hidden and ask again. Without a switch this is an outage, and the page stays usable as before.
        const state = queryClient.getQueryState(['me']);
        if (pendingSwitchRef.current && state?.status === 'error' && !(state.error instanceof AuthError)) {
          focusTimerRef.current = window.setTimeout(() => recheck(true, true, 0), UNCONFIRMED_RETRY_MS);
          return;
        }
        const prev = lastAuthRef.current;
        const freshRaw = queryClient.getQueryData<Me>(['me']);
        const fresh = freshRaw ? normaliseMe(freshRaw) : null;
        const sameAsBefore =
          prev !== null &&
          fresh !== null &&
          fresh.username === prev.username &&
          (fresh.account_id ?? '') === (prev.accountId ?? '');
        // Only unmask here when the same account is confirmed; on a switch or sign-out the effect clears first.
        if (sameAsBefore || prev === null) {
          pendingSwitchRef.current = false;
          setMasked(false);
        }
      });
    };

    const unsubscribe = subscribeUiAuthChanged((kind) => {
      if (kind === 'pending') {
        clearFocusTimer();
        pendingSwitchRef.current = true;
        toast.dismiss();
        setMasked(true);
        return;
      }
      // Sibling completed sign-in, switch, or sign-out: dismiss old toasts and confirm who is signed in now.
      toast.dismiss();
      recheck(true, pendingSwitchRef.current, FOCUS_MASK_DELAY_MS);
    });
    const onFocus = () => recheck(pendingSwitchRef.current, pendingSwitchRef.current, FOCUS_MASK_DELAY_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        recheck(pendingSwitchRef.current, pendingSwitchRef.current, FOCUS_MASK_DELAY_MS);
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) recheck(true, true, 0);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      clearFocusTimer();
      unsubscribe();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [queryClient]);

  if (signedOut) return <SignIn />;
  // Hold children off for the single commit while an account switch clears caches and drafts.
  if (accountChanged) return <div aria-busy="true" />;
  if (me.data) return <Fragment key={shellGen}>{children}</Fragment>;
  if (services.dataUnavailable || me.isError) return <Fragment key={shellGen}>{children}</Fragment>;
  // A blank page, not a spinner: this is a fraction of a second on a healthy connection.
  return <div aria-busy="true" />;
}
