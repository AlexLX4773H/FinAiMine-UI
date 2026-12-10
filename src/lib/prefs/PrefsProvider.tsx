import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMe } from '../../data/queries';
import { env, type PrefsMode } from '../../env';
import { createPrefsController } from './controller';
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
}

/**
 * Picks the store for the signed-in user. Until `useMe` answers, every `usePref` reports "loading" with defaults.
 * In server mode the user's local state moves to the server first (once per sign-in), then reads begin.
 */
export function PrefsProvider({ children, mode = env.prefs, apiUrl = env.apiUrl, fetchFn, storage }: PrefsProviderProps) {
  const username = useMe().data?.username;
  const [migratedFor, setMigratedFor] = useState<string | null>(null);
  const migrationStarted = useRef<string | null>(null);

  useEffect(() => {
    if (mode !== 'server' || !username || migrationStarted.current === username) return;
    migrationStarted.current = username;
    const local = createLocalStore(username, storage);
    migrateLocalToServer(local, createServerStore(apiUrl, fetchFn), listLocalMigrationKeys(username, storage))
      // A failed move leaves local data in place for the next sign-in; the hooks report their own errors.
      .catch(() => undefined)
      .then(() => setMigratedFor(username));
  }, [mode, username, apiUrl, fetchFn, storage]);

  const store = useMemo<PrefsStore | null>(() => {
    if (!username) return null;
    if (mode === 'local') return createLocalStore(username, storage);
    return migratedFor === username ? createServerStore(apiUrl, fetchFn) : null;
  }, [mode, username, migratedFor, apiUrl, fetchFn, storage]);

  const controller = useMemo(() => (store ? createPrefsController(store) : null), [store]);

  useEffect(() => {
    if (!controller) return;
    const flush = () => controller.flushAll();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      controller.dispose();
    };
  }, [controller]);

  return <PrefsContext.Provider value={controller}>{children}</PrefsContext.Provider>;
}
