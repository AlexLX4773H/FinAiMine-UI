import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { isCountryId } from '../app/country/country';
import type { ChatSessionDetail, Me, Role } from './contract';
import { AuthError } from './errors';

/** Raw `GET /api/me` body from older Data versions where `account_id`, `predictions`, `us_access` or `workspace_url` may be absent. */
export type RawMe = Omit<Me, 'account_id' | 'predictions' | 'us_access' | 'workspace_url'> & {
  account_id?: unknown;
  predictions?: unknown;
  us_access?: unknown;
  workspace_url?: unknown;
};

/** Single source of truth for missing or non-bool `predictions`: falls back to `role !== 'viewer'`. */
export function resolvePredictions(me: { role: Role; predictions?: unknown }): boolean {
  return typeof me.predictions === 'boolean' ? me.predictions : me.role !== 'viewer';
}

function isCanonicalHttpsOriginRoot(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname !== '' &&
      !parsed.hostname.endsWith('.') &&
      parsed.username === '' &&
      parsed.password === '' &&
      parsed.port === '' &&
      parsed.pathname === '/' &&
      parsed.search === '' &&
      parsed.hash === '' &&
      value === `${parsed.origin}/`
    );
  } catch {
    return false;
  }
}

/**
 * Validates `Me.workspace_url` while keeping explicit `null` distinct from an absent legacy field (`undefined`).
 * Only `/workspace/`, `/`, or a canonical HTTPS origin root (`https://host/`) is accepted; any other explicit
 * value fails closed to `null`.
 */
export function normaliseWorkspaceUrl(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return null;
  if (value === '/workspace/' || value === '/') return value;
  return isCanonicalHttpsOriginRoot(value) ? value : null;
}

export function normaliseMe(raw: RawMe): Me {
  const base: Me = {
    username: raw.username,
    role: raw.role,
    predictions: resolvePredictions(raw),
  };
  if (typeof raw.account_id === 'string' && raw.account_id.trim() !== '') {
    base.account_id = raw.account_id.trim();
  }
  if (typeof raw.us_access === 'boolean') {
    base.us_access = raw.us_access;
  }
  const workspaceUrl = normaliseWorkspaceUrl(raw.workspace_url);
  if (workspaceUrl !== undefined) {
    base.workspace_url = workspaceUrl;
  }
  return base;
}

/** False while `/api/me` is loading or absent, so prediction UI never flashes before permissions are known. */
export function canSeePredictions(me: Me | undefined | null): boolean {
  return me ? resolvePredictions(me) : false;
}

/** True only when `me.us_access` is strictly `true`. Older servers omit it, so Viewers/Readers and legacy APIs see India only. */
export function canSeeUs(me: Me | undefined | null): boolean {
  return me?.us_access === true;
}

type SessionPhase = 'active' | 'checking' | 'expired';

interface SessionSnapshot {
  phase: SessionPhase;
  owner: string;
  us: boolean;
}

export function sessionOwner(me?: Me): string {
  return me ? JSON.stringify([me.username, me.account_id]) : '';
}

// Observe cache events synchronously. React Query can retain data on error and deliver React
// notifications later than a pending write. Each new snapshot is also a generation token.
function observeSession(client: QueryClient) {
  const listeners = new Set<() => void>();
  const read = (phase: SessionPhase): SessionSnapshot => {
    const me = client.getQueryData<Me>(['me']);
    return { phase, owner: sessionOwner(me), us: canSeeUs(me) };
  };
  let current = read(client.getQueryState(['me'])?.error instanceof AuthError ? 'expired' : 'active');
  function publish(phase: SessionPhase) {
    const next = read(phase);
    if (phase === 'active' && current.phase === phase && current.owner === next.owner && current.us === next.us) return;
    current = next;
    listeners.forEach((listener) => listener());
  }
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || (event.query.queryKey as readonly unknown[])[0] !== 'me') return;
    if (event.action.type === 'success') publish('active');
    // Explicit sign-out sets the query state directly.
    if ((event.action.type === 'error' || event.action.type === 'setState') && event.query.state.error instanceof AuthError) {
      publish('expired');
    }
  });
  return {
    snapshot: () => current,
    subscribe(this: void, listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    suspend() {
      void client.cancelQueries({ queryKey: ['me'], exact: true });
      if (current.phase !== 'expired') publish('checking');
    },
  };
}

const sessions = new WeakMap<QueryClient, ReturnType<typeof observeSession>>();

export function uiSession(client: QueryClient) {
  let session = sessions.get(client);
  if (!session) {
    session = observeSession(client);
    sessions.set(client, session);
  }
  return session;
}

export function useSessionPhase() {
  const session = uiSession(useQueryClient());
  return useSyncExternalStore(session.subscribe, () => session.snapshot().phase);
}

export function useUiSession() {
  const session = uiSession(useQueryClient());
  return useSyncExternalStore(session.subscribe, session.snapshot);
}

export function captureSession(client: QueryClient, country: 'in' | 'us') {
  const session = uiSession(client);
  const start = session.snapshot();
  return () => session.snapshot() === start && start.phase === 'active' && (country !== 'us' || start.us);
}

export interface WorkspaceLinks {
  /** Validated Data workspace landing URL, or null when workspace access is hidden. */
  homeUrl: string | null;
  /** Origin/base for strict `/wiki?entry=...` links (`""` for same-origin), or null when wiki links are disallowed. */
  wikiOrigin: string | null;
}

/**
 * Single helper for all Data workspace and wiki links.
 * - `viewer`, loading, or missing `me`: always suppressed.
 * - Explicit `workspace_url: null` (or malformed explicit value): always suppressed.
 * - Absent `workspace_url` (`undefined`, older server): falls back to `role !== 'viewer'` against `configuredWorkspaceUrl`.
 * - Relative local homes (`/workspace/`, `/`): resolved against nonempty `configuredWorkspaceUrl` using its root.
 * - Canonical HTTPS origin root (`https://data.example.com/`): used verbatim, with origin (no trailing slash) for wiki links.
 */
export function resolveWorkspaceLinks(
  me: Me | undefined | null,
  configuredWorkspaceUrl: string,
): WorkspaceLinks {
  const suppressed: WorkspaceLinks = { homeUrl: null, wikiOrigin: null };
  if (!me || me.role === 'viewer') return suppressed;

  const configuredRoot = configuredWorkspaceUrl.trim().replace(/\/+$/, '');
  const rawUrl = normaliseWorkspaceUrl(me.workspace_url);

  if (rawUrl === null) return suppressed;

  if (rawUrl === undefined || rawUrl === '/workspace/' || rawUrl === '/') {
    if (configuredRoot !== '') {
      return { homeUrl: `${configuredRoot}/`, wikiOrigin: configuredRoot };
    }
    return { homeUrl: rawUrl === '/' ? '/' : '/workspace/', wikiOrigin: '' };
  }

  return { homeUrl: rawUrl, wikiOrigin: rawUrl.slice(0, -1) };
}

export const UI_AUTH_CHANNEL = 'finaimine:ui-auth';
export const UI_AUTH_EVENT_KEY = 'finaimine:ui-auth-event';
export const ACCOUNT_CHANGED_MESSAGE = 'Your account changed in another tab.';
export const US_ACCESS_DENIED_TOAST_ID = 'us-access-denied';
export const US_ACCESS_DENIED_MESSAGE = 'US stocks are not available to this account.';

const inFlightUsAccessChecks = new WeakMap<QueryClient, Promise<void>>();
const usAccessLostListeners = new Set<() => void>();

/** Registers a listener invoked synchronously whenever US access is lost and US caches are cleared. */
export function onUsAccessLost(listener: () => void): () => void {
  usAccessLostListeners.add(listener);
  return () => {
    usAccessLostListeners.delete(listener);
  };
}

let activeUiUser: string | null = null;
let activeUiAccountId: string | null = null;
let lastAccountChangedToastAt = 0;
const ACCOUNT_CHANGED_TOAST_COOLDOWN_MS = 2000;

export function setActiveUiUser(username: string | null): void {
  activeUiUser = username;
  if (username === null) activeUiAccountId = null;
}

export function getActiveUiUser(): string | null {
  return activeUiUser;
}

export function setActiveUiAccountId(accountId: string | null): void {
  activeUiAccountId = accountId;
}

export function getActiveUiAccountId(): string | null {
  return activeUiAccountId;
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
  uiSession(client).suspend();
  toast.dismiss();
  void client.invalidateQueries({ queryKey: ['me'] });
}

/**
 * A write was rejected because the UI session cookie now belongs to a different user (HTTP 412 or stale CSRF).
 * Re-fetch `/api/me` so AuthGate tears down the previous user's state and switches cleanly.
 */
export function reportAccountChanged(client: QueryClient): void {
  uiSession(client).suspend();
  toast.dismiss();
  const now = Date.now();
  if (now - lastAccountChangedToastAt > ACCOUNT_CHANGED_TOAST_COOLDOWN_MS) {
    lastAccountChangedToastAt = now;
    toast.error(ACCOUNT_CHANGED_MESSAGE);
  }
  void client.invalidateQueries({ queryKey: ['me'] });
}

function isUsChatDetailQuery(query: { queryKey: readonly unknown[]; state: { data: unknown } }): boolean {
  if (query.queryKey[0] !== 'chat' || query.queryKey[1] !== 'session') return false;
  const detail = query.state.data as ChatSessionDetail | undefined;
  return detail?.session.market === 'us';
}

function isIndiaChatQuery(query: { queryKey: readonly unknown[]; state: { data: unknown } }): boolean {
  if (query.queryKey[0] === 'in' && query.queryKey[1] === 'chat' && query.queryKey[2] === 'sessions') return true;
  if (query.queryKey[0] === 'chat' && query.queryKey[1] === 'session') {
    const detail = query.state.data as ChatSessionDetail | undefined;
    return detail?.session.market !== 'us';
  }
  return false;
}

/**
 * Cancel in-flight requests and drop all cached US data so none remains after losing US access. Answers in Indian chats
 * may have used US data, which the server now hides: the open chat is fetched again, the others are forgotten.
 */
export function clearUsCaches(client: QueryClient): void {
  const usPredicate = (query: { queryKey: readonly unknown[]; state: { data: unknown } }) =>
    query.queryKey[0] === 'us' || isUsChatDetailQuery(query);
  void client.cancelQueries({ predicate: usPredicate });
  client.removeQueries({ predicate: usPredicate });
  const mutations = client.getMutationCache();
  for (const mutation of mutations.getAll()) if (mutation.options.mutationKey?.[0] === 'us') mutations.remove(mutation);
  usAccessLostListeners.forEach((listener) => listener());
  client.removeQueries({
    predicate: (query) => query.queryKey[0] === 'chat' && query.queryKey[1] === 'session',
    type: 'inactive',
  });
  client.setQueriesData<ChatSessionDetail>(
    { queryKey: ['chat', 'session'], type: 'active' },
    (detail) => detail?.messages.some((message) => message.cross_country)
      ? { ...detail, messages: detail.messages.filter((message) => !message.cross_country) }
      : detail,
  );
  void client.invalidateQueries({ predicate: isIndiaChatQuery });
}

/**
 * A US market request returned HTTP 403 saying US stocks are unavailable to this account.
 * Refetches `/api/me` at most once while in flight; if access is gone, cancels and removes all US queries
 * and shows one error toast. If access is still granted (or `/api/me` fails transiently), leaves state alone
 * so the panel shows its normal error and nothing loops.
 */
export function reportUsAccessDenied(client: QueryClient): void {
  if (client.getQueryState(['me'])?.error instanceof AuthError) return;
  if (inFlightUsAccessChecks.has(client)) return;

  const check = client
    .refetchQueries({ queryKey: ['me'], exact: true })
    .then(() => {
      const state = client.getQueryState<Me>(['me']);
      if (state?.status !== 'success' || !state.data) return;
      const fresh = normaliseMe(state.data);
      if (!canSeeUs(fresh)) {
        clearUsCaches(client);
        toast.error(US_ACCESS_DENIED_MESSAGE, { id: US_ACCESS_DENIED_TOAST_ID });
      }
    })
    .finally(() => {
      inFlightUsAccessChecks.delete(client);
    });

  inFlightUsAccessChecks.set(client, check);
}

/** Cancel in-flight requests and drop all cached data and mutations except `['me']` (so stale responses cannot cross users). */
export function clearUiSessionCaches(client: QueryClient): void {
  void client.cancelQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
  client.getMutationCache().clear();
}

/** A query key without the country that market data and chat lists start with: `['us', 'stock', 'AAPL']` gives `['stock', 'AAPL']`. */
export function withoutCountry(queryKey: readonly unknown[]): readonly unknown[] {
  return isCountryId(queryKey[0]) ? queryKey.slice(1) : queryKey;
}

function isPermissionAffectedQuery(queryKey: readonly unknown[]): boolean {
  const rest = withoutCountry(queryKey);
  const root = rest[0];
  return (
    root === 'overview' ||
    root === 'portfolio' ||
    root === 'stocks' ||
    (root === 'stock' && rest.length === 2) ||
    root === 'chat'
  );
}

/**
 * Drop inactive affected queries and reset + refetch active ones when the same user's permissions change.
 * `includeAll` clears every non-`['me']` query (role change); otherwise only queries carrying predictions or chat.
 */
export function refreshUiPermissionCaches(client: QueryClient, includeAll: boolean): void {
  const predicate = includeAll
    ? (query: { queryKey: readonly unknown[] }) => query.queryKey[0] !== 'me'
    : (query: { queryKey: readonly unknown[] }) => isPermissionAffectedQuery(query.queryKey);
  void client.cancelQueries({ predicate });
  client.removeQueries({ predicate, type: 'inactive' });
  // Preserve the conversation and composer during a permission refresh. Restricted
  // answers are already withheld in render and removed by clearUsCaches.
  void client.resetQueries({ predicate: (query) => predicate(query) && !isIndiaChatQuery(query), type: 'active' });
  void client.invalidateQueries({ predicate: isIndiaChatQuery, type: 'active' });
}

export type UiAuthEventKind = 'pending' | 'changed';

const TAB_ID = Math.random().toString(36).slice(2, 10);

function postUiAuthEvent(kind: UiAuthEventKind): void {
  const payload = `${kind}:${Date.now()}:${TAB_ID}:${Math.random().toString(36).slice(2, 6)}`;
  if (typeof BroadcastChannel === 'function') {
    try {
      const channel = new BroadcastChannel(UI_AUTH_CHANNEL);
      channel.postMessage(payload);
      channel.close();
    } catch {
      // Ignore BroadcastChannel errors in restricted contexts.
    }
  }
  try {
    window.localStorage.setItem(UI_AUTH_EVENT_KEY, payload);
  } catch {
    // Ignore storage errors (private mode).
  }
}

function parseUiAuthEvent(raw: unknown): { kind: UiAuthEventKind; fromSelf: boolean } {
  if (typeof raw === 'string') {
    const parts = raw.split(':');
    const kind: UiAuthEventKind = parts[0] === 'pending' ? 'pending' : 'changed';
    const fromSelf = parts.length >= 3 && parts[2] === TAB_ID;
    return { kind, fromSelf };
  }
  return { kind: 'changed', fromSelf: false };
}

/** Broadcast immediately when this tab starts switching accounts or signing out (no usernames, cookies or secrets). */
export function notifyUiAuthPending(): void {
  postUiAuthEvent('pending');
}

/** Broadcast an auth transition completion (switch, sign-out, or login) to sibling dashboard tabs. */
export function notifyUiAuthChanged(): void {
  postUiAuthEvent('changed');
}

export function subscribeUiAuthChanged(listener: (kind: UiAuthEventKind) => void): () => void {
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(UI_AUTH_CHANNEL) : null;
  const onMessage = (event: MessageEvent) => {
    const parsed = parseUiAuthEvent(event.data);
    if (!parsed.fromSelf) listener(parsed.kind);
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== UI_AUTH_EVENT_KEY) return;
    const parsed = parseUiAuthEvent(event.newValue);
    if (!parsed.fromSelf) listener(parsed.kind);
  };
  channel?.addEventListener('message', onMessage);
  window.addEventListener('storage', onStorage);
  return () => {
    channel?.removeEventListener('message', onMessage);
    channel?.close();
    window.removeEventListener('storage', onStorage);
  };
}
