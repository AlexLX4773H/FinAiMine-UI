import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMe } from '../../data/queries';
import { canSeeUs, onUsAccessLost } from '../../data/session';
import { env, type PrefsMode } from '../../env';
import { createPrefsController, type PrefsController, type UsSaving } from './controller';
import {
  createLocalStore,
  createServerStore,
  listLocalMigrationKeys,
  listUsLocalMigrationKeys,
  migrateLocalToServer,
  type PrefsStore,
} from './store';
import { PrefsContext } from './usePref';

interface PrefsProviderProps {
  children: ReactNode;
  /** Defaults to `env.prefs`. */
  mode?: PrefsMode;
  apiUrl?: string;
  fetchFn?: typeof fetch;
  storage?: Storage;
  /** A read or save was refused because the session is gone. The app shows sign-in. */
  onAuthError?: () => void;
  /** A save was refused because the active account changed in another tab. */
  onAccountChanged?: () => void;
  /** A `us:` read or save was refused with 403 (`UsAccessDeniedError`). */
  onUsAccessDenied?: () => void;
}

/**
 * Picks the store for the signed-in user. Until `useMe` answers, every `usePref` reports "loading" with defaults.
 * In server mode the user's local state moves to the server first (once per sign-in), then reads begin. US keys
 * migrate only when `us_access` is granted, before any `us:` read begins, and are never deleted when access is lost.
 *
 * Leaving the page: changes still waiting for their pause (500 ms, or 1 s for `layouts` and drawings) are sent when the page is hidden or closing
 * (`visibilitychange`, `pagehide`; those puts use `keepalive`). A deliberate exit such as sign-out should
 * `await usePrefsFlush()()` first.
 *
 * Switching user: each user gets a new controller and the old one is disposed. Changes it had not yet sent are
 * dropped, and nothing in flight is applied, so one user's edits are never written into another's state.
 */
export function PrefsProvider({
  children,
  mode = env.prefs,
  apiUrl = env.dataUrl,
  fetchFn,
  storage,
  onAuthError,
  onAccountChanged,
  onUsAccessDenied,
}: PrefsProviderProps) {
  const meQuery = useMe();
  const username = meQuery.data?.username;
  // A new account can carry an old name: everything here belongs to the account, not to the name.
  const owner = username === undefined ? null : `${username}|${meQuery.data?.account_id ?? ''}`;
  const usAccess = canSeeUs(meQuery.data);
  // Accounts whose local state has been through the migration. A late answer for a previous user can't mark this one.
  const [migrated, setMigrated] = useState<Record<string, true>>({});
  const [usMigrated, setUsMigrated] = useState<Record<string, true>>({});
  const migrationStarted = useRef<string | null>(null);
  const usMigrationStarted = useRef<string | null>(null);

  const authError = useRef(onAuthError);
  authError.current = onAuthError;
  const accountChanged = useRef(onAccountChanged);
  accountChanged.current = onAccountChanged;
  const usAccessDenied = useRef(onUsAccessDenied);
  usAccessDenied.current = onUsAccessDenied;

  useEffect(() => {
    if (mode !== 'server' || !username || !owner) {
      migrationStarted.current = null; // the next sign-in migrates again
      return;
    }
    if (migrationStarted.current === owner) return;
    migrationStarted.current = owner;
    let cancelled = false;
    const local = createLocalStore(username, storage);
    void migrateLocalToServer(
      local,
      createServerStore(apiUrl, fetchFn, username),
      listLocalMigrationKeys(username, storage, false),
      () => cancelled,
    )
      // It reports nothing on failure: local data stays for the next sign-in, and the hooks show their own errors.
      .catch(() => undefined)
      .then(() => {
        if (!cancelled) setMigrated((done) => ({ ...done, [owner]: true }));
      });
    return () => {
      cancelled = true;
      // Allow re-running migration if this effect re-executes (e.g., StrictMode remount) before completion.
      if (migrationStarted.current === owner) migrationStarted.current = null;
    };
  }, [mode, username, owner, apiUrl, fetchFn, storage]);

  const isMigrated = owner !== null && migrated[owner] === true;
  const isUsMigrated = owner !== null && usMigrated[owner] === true;

  useEffect(() => {
    if (mode !== 'server' || !username || !owner || !isMigrated || !usAccess || isUsMigrated) {
      if (!username) usMigrationStarted.current = null;
      return;
    }
    if (usMigrationStarted.current === owner) return;
    usMigrationStarted.current = owner;
    let cancelled = false;
    const local = createLocalStore(username, storage);
    void migrateLocalToServer(
      local,
      createServerStore(apiUrl, fetchFn, username),
      listUsLocalMigrationKeys(username, storage),
      () => cancelled,
      () => usAccessDenied.current?.(),
    )
      .catch(() => undefined)
      .then(() => {
        if (!cancelled) setUsMigrated((done) => ({ ...done, [owner]: true }));
      });
    return () => {
      cancelled = true;
      if (usMigrationStarted.current === owner) usMigrationStarted.current = null;
    };
  }, [mode, username, owner, isMigrated, usAccess, isUsMigrated, apiUrl, fetchFn, storage]);

  const usSaving: UsSaving = !usAccess ? 'off' : mode === 'server' && !isUsMigrated ? 'starting' : 'on';
  const usSavingRef = useRef(usSaving);
  usSavingRef.current = usSaving;

  const store = useMemo<PrefsStore | null>(() => {
    if (!username || !owner) return null;
    if (mode === 'local') return createLocalStore(username, storage);
    return isMigrated ? createServerStore(apiUrl, fetchFn, username) : null;
  }, [mode, username, owner, isMigrated, apiUrl, fetchFn, storage]);

  // The controller is made in the effect, not memoised: a StrictMode cleanup disposes it for good, and the re-run
  // makes a fresh one. It is only handed out while it belongs to the current store.
  const [made, setMade] = useState<{ store: PrefsStore; controller: PrefsController } | null>(null);
  useEffect(() => {
    if (!store) return;
    const controller = createPrefsController(store, undefined, {
      onAuthError: () => authError.current?.(),
      onAccountChanged: () => accountChanged.current?.(),
      onUsAccessDenied: () => usAccessDenied.current?.(),
      usSaving: usSavingRef.current,
    });
    setMade({ store, controller });
    const stopUsLost = onUsAccessLost(() => controller.setUsSaving('off'));
    const flush = () => void controller.flushAll();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopUsLost();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      controller.dispose();
    };
  }, [store]);

  const controller = store !== null && made?.store === store ? made.controller : null;

  useEffect(() => {
    controller?.setUsSaving(usSaving);
  }, [controller, usSaving]);

  return <PrefsContext.Provider value={controller}>{children}</PrefsContext.Provider>;
}
