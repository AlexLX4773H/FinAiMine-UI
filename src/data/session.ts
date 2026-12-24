import type { QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Me, Role } from './contract';
import { AuthError } from './errors';

/** Raw `GET /api/me` body from older Data versions where `predictions` may be absent or non-bool. */
export type RawMe = Omit<Me, 'predictions'> & { predictions?: unknown };

/** Single source of truth for missing or non-bool `predictions`: falls back to `role !== 'viewer'`. */
export function resolvePredictions(me: { role: Role; predictions?: unknown }): boolean {
  return typeof me.predictions === 'boolean' ? me.predictions : me.role !== 'viewer';
}

export function normaliseMe(raw: RawMe): Me {
  return {
    username: raw.username,
    role: raw.role,
    predictions: resolvePredictions(raw),
  };
}

/** False while `/api/me` is loading or absent, so prediction UI never flashes before permissions are known. */
export function canSeePredictions(me: Me | undefined | null): boolean {
  return me ? resolvePredictions(me) : false;
}

/** False while `/api/me` is loading or absent, or when the account role is `'viewer'`. */
export function canOpenWorkspace(me: Me | undefined | null): boolean {
  return me ? me.role !== 'viewer' : false;
}

export const UI_AUTH_CHANNEL = 'finaimine:ui-auth';
export const UI_AUTH_EVENT_KEY = 'finaimine:ui-auth-event';
export const ACCOUNT_CHANGED_MESSAGE = 'Your account changed in another tab.';

let activeUiUser: string | null = null;
let lastAccountChangedToastAt = 0;
const ACCOUNT_CHANGED_TOAST_COOLDOWN_MS = 2000;

export function setActiveUiUser(username: string | null): void {
  activeUiUser = username;
}

export function getActiveUiUser(): string | null {
  return activeUiUser;
}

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

/**
 * A write was rejected because the UI session cookie now belongs to a different user (HTTP 412 or stale CSRF).
 * Re-fetch `/api/me` so AuthGate tears down the previous user's state and switches cleanly.
 */
export function reportAccountChanged(client: QueryClient): void {
  const now = Date.now();
  if (now - lastAccountChangedToastAt > ACCOUNT_CHANGED_TOAST_COOLDOWN_MS) {
    lastAccountChangedToastAt = now;
    toast.error(ACCOUNT_CHANGED_MESSAGE);
  }
  void client.invalidateQueries({ queryKey: ['me'] });
}

/** Cancel in-flight requests and drop all cached data except `['me']` (so stale responses cannot cross users). */
export function clearUiSessionCaches(client: QueryClient): void {
  void client.cancelQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
}

/**
 * Drop inactive affected queries and reset + refetch active ones when the same user's permissions change.
 * `includeAll` clears every non-`['me']` query (role change); otherwise only queries carrying predictions or chat.
 */
export function refreshUiPermissionCaches(client: QueryClient, includeAll: boolean): void {
  const predicate = includeAll
    ? (query: { queryKey: readonly unknown[] }) => query.queryKey[0] !== 'me'
    : (query: { queryKey: readonly unknown[] }) => {
        const root = query.queryKey[0];
        return root === 'overview' || root === 'stocks' || (root === 'stock' && query.queryKey.length === 2) || root === 'chat';
      };
  void client.cancelQueries({ predicate });
  client.removeQueries({ predicate, type: 'inactive' });
  void client.resetQueries({ predicate, type: 'active' });
}

/** Broadcast an auth transition to sibling dashboard tabs (timestamp only, never cookies or usernames). */
export function notifyUiAuthChanged(): void {
  const stamp = String(Date.now());
  if (typeof BroadcastChannel === 'function') {
    try {
      const channel = new BroadcastChannel(UI_AUTH_CHANNEL);
      channel.postMessage(stamp);
      channel.close();
    } catch {
      // Ignore BroadcastChannel errors in restricted contexts.
    }
  }
  try {
    window.localStorage.setItem(UI_AUTH_EVENT_KEY, stamp);
  } catch {
    // Ignore storage errors (private mode).
  }
}

export function subscribeUiAuthChanged(listener: () => void): () => void {
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(UI_AUTH_CHANNEL) : null;
  const onMessage = () => listener();
  const onStorage = (event: StorageEvent) => {
    if (event.key === UI_AUTH_EVENT_KEY) listener();
  };
  channel?.addEventListener('message', onMessage);
  window.addEventListener('storage', onStorage);
  return () => {
    channel?.removeEventListener('message', onMessage);
    channel?.close();
    window.removeEventListener('storage', onStorage);
  };
}
