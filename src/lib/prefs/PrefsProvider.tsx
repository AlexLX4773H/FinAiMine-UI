import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMe } from '../../data/queries';
import { env, type PrefsMode } from '../../env';
import { createPrefsController, type PrefsController } from './controller';
import {
  createLocalStore,
  createServerStore,
  listLocalMigrationKeys,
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
}

/**
 * Picks the store for the signed-in user. Until `useMe` answers, every `usePref` reports "loading" with defaults.
 * In server mode the user's local state moves to the server first (once per sign-in), then reads begin.
 *
 * Leaving the page: changes still waiting for their pause (500 ms, or 1 s for `layouts`) are sent when the page is hidden or closing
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
}: PrefsProviderProps) {
  const username = useMe().data?.username;
  // Usernames whose local state has been through the migration. A late answer for a previous user can't mark this one.
  const [migrated, setMigrated] = useState<Record<string, true>>({});
  const migrationStarted = useRef<string | null>(null);

  useEffect(() => {
    if (mode !== 'server' || !username) {
      migrationStarted.current = null; // the next sign-in migrates again
      return;
    }
    if (migrationStarted.current === username) return;
    migrationStarted.current = username;
    let cancelled = false;
    const local = createLocalStore(username, storage);
    void migrateLocalToServer(
      local,
      createServerStore(apiUrl, fetchFn, username),
      listLocalMigrationKeys(username, storage),
      () => cancelled,
    )
      // It reports nothing on failure: local data stays for the next sign-in, and the hooks show their own errors.
      .catch(() => undefined)
      .then(() => {
        if (!cancelled) setMigrated((done) => ({ ...done, [username]: true }));
      });
    return () => {
      cancelled = true;
      // Allow re-running migration if this effect re-executes (e.g., StrictMode remount) before completion.
      if (migrationStarted.current === username) migrationStarted.current = null;
    };
  }, [mode, username, apiUrl, fetchFn, storage]);

  const isMigrated = username !== undefined && migrated[username] === true;
  const store = useMemo<PrefsStore | null>(() => {
    if (!username) return null;
    if (mode === 'local') return createLocalStore(username, storage);
    return isMigrated ? createServerStore(apiUrl, fetchFn, username) : null;
  }, [mode, username, isMigrated, apiUrl, fetchFn, storage]);

  // The controller is made in the effect, not memoised: a StrictMode cleanup disposes it for good, and the re-run
  // makes a fresh one. It is only handed out while it belongs to the current store.
  const authError = useRef(onAuthError);
  authError.current = onAuthError;
  const accountChanged = useRef(onAccountChanged);
  accountChanged.current = onAccountChanged;
  const [made, setMade] = useState<{ store: PrefsStore; controller: PrefsController } | null>(null);
  useEffect(() => {
    if (!store) return;
    const controller = createPrefsController(store, undefined, {
      onAuthError: () => authError.current?.(),
      onAccountChanged: () => accountChanged.current?.(),
    });
    setMade({ store, controller });
    const flush = () => void controller.flushAll();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      controller.dispose();
    };
  }, [store]);
  const controller = store !== null && made?.store === store ? made.controller : null;

  return <PrefsContext.Provider value={controller}>{children}</PrefsContext.Provider>;
}
