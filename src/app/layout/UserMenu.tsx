import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Check, ChevronDown, ExternalLink } from 'lucide-react';
import { useRef } from 'react';
import { toast } from 'sonner';
import { AuthError } from '../../data/errors';
import { useMe } from '../../data/queries';
import {
  ACCOUNT_CHANGED_MESSAGE,
  canOpenWorkspace,
  clearUiSessionCaches,
  notifyUiAuthChanged,
  setActiveUiUser,
} from '../../data/session';
import { env } from '../../env';
import { resetChatRuns } from '../../features/assistant/ChatRunProvider';
import { clearPendingDraft } from '../../features/assistant/pendingDraft';
import type { PrefsState } from '../../lib/prefs/schema';
import { usePref, usePrefsFlush } from '../../lib/prefs/usePref';
import menu from '../../components/menu.module.css';
import { fetchUiCsrf, signOutUiSession, uiSwitchAccountUrl, type UiCsrfToken } from '../auth/uiAuth';
import { useServiceStatus } from '../services/serviceStatus';
import styles from './UserMenu.module.css';

const WORKSPACE_HOME_URL = env.workspaceUrl || '/workspace/';
const ACCOUNT_URL = `${env.workspaceUrl}/account`;
const SIGN_OUT_FAILED_MESSAGE = "Couldn't sign out right now. Try again.";

/** Longest sign-out or switch waits for pending saves: a stuck save must never block leaving. */
const SAVE_WAIT_MS = 2500;

/** Resolves when the saves have landed, failed, or SAVE_WAIT_MS has passed, whichever is first. Never rejects. */
async function waitForSaves(flush: () => Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, SAVE_WAIT_MS);
  });
  try {
    await Promise.race([Promise.resolve().then(flush).catch(() => undefined), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** A fresh object each time: saved state is never shared between keys. */
const autoBands = () => ({ wide: 'auto', desktop: 'auto', compact: 'auto', mobile: 'auto' }) as const;

const resetLayout = (prev: PrefsState): PrefsState => ({ ...prev, sidebar: autoBands(), dock: autoBands() });

/** The signed-in user's menu. `initial` shows the first letter of the name instead of the name (mobile). */
export function UserMenu({ initial }: { initial: boolean }) {
  const me = useMe().data;
  const queryClient = useQueryClient();
  const { dataUnavailable } = useServiceStatus();
  const [prefs, updatePrefs] = usePref('prefs');
  const flush = usePrefsFlush();
  const leaving = useRef(false);
  const csrfRef = useRef<UiCsrfToken | null>(null);
  const csrfPendingRef = useRef<Promise<UiCsrfToken | null> | null>(null);

  if (!me) return null;

  const showWorkspaceLinks = canOpenWorkspace(me);

  const prefetchCsrf = () => {
    if (dataUnavailable || csrfRef.current?.username === me.username || csrfPendingRef.current) return;
    const expected = me.username;
    const pending = fetchUiCsrf(env.workspaceUrl)
      .then((token) => {
        if (token.username === expected) csrfRef.current = token;
        return token;
      })
      .catch(() => null)
      .finally(() => {
        if (csrfPendingRef.current === pending) csrfPendingRef.current = null;
      });
    csrfPendingRef.current = pending;
  };

  // Switch only the UI dashboard cookie (`finaimine_ui_session`), preserving the Data workspace session.
  const switchAccount = async () => {
    if (dataUnavailable || leaving.current) return;
    leaving.current = true;
    await waitForSaves(flush);
    clearPendingDraft();
    window.location.assign(uiSwitchAccountUrl(env.workspaceUrl, window.location.href));
  };

  // Sign out of the UI dashboard session (`finaimine_ui_session`) only; Data workspace stays signed in.
  const signOut = async () => {
    if (dataUnavailable || leaving.current) return;
    leaving.current = true;
    await waitForSaves(flush);
    const pendingToken = csrfPendingRef.current ? await csrfPendingRef.current : null;
    const cached =
      csrfRef.current?.username === me.username
        ? csrfRef.current
        : pendingToken?.username === me.username
          ? pendingToken
          : null;
    const result = await signOutUiSession({
      workspaceUrl: env.workspaceUrl,
      expectedUsername: me.username,
      cachedCsrf: cached,
    });
    if (result === 'signed-out') {
      csrfRef.current = null;
      clearPendingDraft();
      resetChatRuns();
      setActiveUiUser(null);
      notifyUiAuthChanged();
      await queryClient.cancelQueries({ queryKey: ['me'] });
      clearUiSessionCaches(queryClient);
      queryClient.getQueryCache().build(queryClient, { queryKey: ['me'] }).setState({
        data: undefined,
        dataUpdatedAt: 0,
        error: new AuthError(),
        errorUpdatedAt: Date.now(),
        status: 'error',
        fetchStatus: 'idle',
        errorUpdateCount: 1,
      });
      leaving.current = false;
      return;
    }
    leaving.current = false;
    if (result === 'account-changed') {
      csrfRef.current = null;
      toast.error(ACCOUNT_CHANGED_MESSAGE);
      void queryClient.invalidateQueries({ queryKey: ['me'] });
      return;
    }
    toast.error(SIGN_OUT_FAILED_MESSAGE);
  };

  const name = initial ? (Array.from(me.username)[0] ?? '').toUpperCase() : me.username;

  return (
    <DropdownMenu.Root modal={false} onOpenChange={(open) => open && prefetchCsrf()}>
      <DropdownMenu.Trigger className={styles.trigger} data-initial={initial} aria-label={`User menu, ${me.username}`}>
        <span className={styles.name}>{name}</span>
        {!initial && <ChevronDown size={14} strokeWidth={1.5} aria-hidden />}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={`${menu.menu} ${styles.menu}`} align="end" sideOffset={8}>
          <DropdownMenu.Label className={menu.label}>
            {me.username} &middot; {me.role}
          </DropdownMenu.Label>
          <DropdownMenu.Separator className={menu.separator} />
          {showWorkspaceLinks && (
            <DropdownMenu.Item asChild disabled={dataUnavailable}>
              {dataUnavailable ? (
                <span className={`${menu.item} ${menu.spread}`} aria-disabled="true">
                  Open Data workspace
                  <ExternalLink className={styles.trailing} size={14} strokeWidth={1.5} aria-hidden />
                </span>
              ) : (
                <a className={`${menu.item} ${menu.spread}`} href={WORKSPACE_HOME_URL} target="_blank" rel="noopener">
                  Open Data workspace
                  <ExternalLink className={styles.trailing} size={14} strokeWidth={1.5} aria-hidden />
                </a>
              )}
            </DropdownMenu.Item>
          )}
          <DropdownMenu.CheckboxItem
            className={`${menu.item} ${menu.spread}`}
            disabled={dataUnavailable}
            checked={prefs.explanations}
            onCheckedChange={(checked) => updatePrefs((prev) => ({ ...prev, explanations: checked }))}
            // A switch: stay open so the new state is seen.
            onSelect={(event) => event.preventDefault()}
          >
            Show explanations
            <DropdownMenu.ItemIndicator className={menu.check}>
              <Check size={14} strokeWidth={1.5} aria-hidden />
            </DropdownMenu.ItemIndicator>
          </DropdownMenu.CheckboxItem>
          <DropdownMenu.Item
            className={`${menu.item} ${menu.spread}`}
            disabled={dataUnavailable}
            onSelect={() => updatePrefs(resetLayout)}
          >
            Reset layout
          </DropdownMenu.Item>
          <DropdownMenu.Separator className={menu.separator} />
          {showWorkspaceLinks && (
            <DropdownMenu.Item asChild disabled={dataUnavailable}>
              {dataUnavailable ? (
                <span className={`${menu.item} ${menu.spread}`} aria-disabled="true">
                  Account
                  <ExternalLink className={styles.trailing} size={14} strokeWidth={1.5} aria-hidden />
                </span>
              ) : (
                <a className={`${menu.item} ${menu.spread}`} href={ACCOUNT_URL} target="_blank" rel="noopener">
                  Account
                  <ExternalLink className={styles.trailing} size={14} strokeWidth={1.5} aria-hidden />
                </a>
              )}
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item
            className={`${menu.item} ${menu.spread}`}
            disabled={dataUnavailable}
            onSelect={() => void switchAccount()}
          >
            Switch account
            <ArrowLeftRight className={styles.trailing} size={14} strokeWidth={1.5} aria-hidden />
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={`${menu.item} ${menu.spread}`}
            disabled={dataUnavailable}
            onSelect={() => void signOut()}
          >
            Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
