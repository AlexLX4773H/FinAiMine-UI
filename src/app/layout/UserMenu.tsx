import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Check, ChevronDown, ExternalLink } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import menu from '../../components/menu.module.css';
import { AuthError } from '../../data/errors';
import { useMe } from '../../data/queries';
import {
  ACCOUNT_CHANGED_MESSAGE,
  clearUiSessionCaches,
  notifyUiAuthChanged,
  notifyUiAuthPending,
  resolveWorkspaceLinks,
  setActiveUiAccountId,
  setActiveUiUser,
  uiSession,
} from '../../data/session';
import { env } from '../../env';
import { resetChatRuns } from '../../features/assistant/ChatRunProvider';
import { clearPendingDraft } from '../../features/assistant/pendingDraft';
import { clearAllLastPortfolioIds } from '../../features/portfolio/lastPortfolio';
import type { PrefsState } from '../../lib/prefs/schema';
import { usePref, usePrefsFlush } from '../../lib/prefs/usePref';
import {
  clearCachedUiCsrf,
  fetchUiCsrf,
  getCachedUiCsrf,
  getUiCsrfGeneration,
  setCachedUiCsrf,
  signOutUiSession,
  uiSwitchAccountUrl,
  type UiCsrfToken,
} from '../auth/uiAuth';
import { useServiceStatus } from '../services/serviceStatus';
import { withoutPanelWidths } from './panelWidths';
import styles from './UserMenu.module.css';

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

const resetLayout = (prev: PrefsState): PrefsState => ({ ...withoutPanelWidths(prev), sidebar: autoBands(), dock: autoBands() });

/** The signed-in user's menu. `initial` shows the first letter of the name instead of the name (mobile). */
export function UserMenu({ initial }: { initial: boolean }) {
  const me = useMe().data;
  const queryClient = useQueryClient();
  const { dataUnavailable } = useServiceStatus();
  const [prefs, updatePrefs] = usePref('prefs');
  const flush = usePrefsFlush();
  const leaving = useRef(false);
  const csrfPendingRef = useRef<{ gen: number; promise: Promise<UiCsrfToken | null> } | null>(null);

  useEffect(() => {
    return () => {
      clearCachedUiCsrf();
    };
  }, []);

  if (!me) return null;

  const { homeUrl: workspaceHomeUrl } = resolveWorkspaceLinks(me, env.workspaceUrl);

  const prefetchCsrf = () => {
    const gen = getUiCsrfGeneration();
    if (
      dataUnavailable ||
      getCachedUiCsrf(me.username) !== null ||
      (csrfPendingRef.current !== null && csrfPendingRef.current.gen === gen)
    ) {
      return;
    }
    const expected = me.username;
    const promise = fetchUiCsrf(env.workspaceUrl)
      .then((token) => {
        if (token.username === expected) setCachedUiCsrf(token, gen);
        return token;
      })
      .catch(() => null)
      .finally(() => {
        if (csrfPendingRef.current?.promise === promise) csrfPendingRef.current = null;
      });
    csrfPendingRef.current = { gen, promise };
  };

  // Switch only the UI dashboard cookie (`finaimine_ui_session`), preserving the Data workspace session.
  const switchAccount = async () => {
    if (dataUnavailable || leaving.current) return;
    leaving.current = true;
    toast.dismiss();
    notifyUiAuthPending();
    await waitForSaves(flush);
    uiSession(queryClient).suspend();
    clearPendingDraft();
    clearAllLastPortfolioIds();
    window.location.assign(uiSwitchAccountUrl(env.workspaceUrl, window.location.href));
  };

  // Sign out of the UI dashboard session (`finaimine_ui_session`) only; Data workspace stays signed in.
  const signOut = async () => {
    if (dataUnavailable || leaving.current) return;
    leaving.current = true;
    toast.dismiss();
    notifyUiAuthPending();
    await waitForSaves(flush);
    uiSession(queryClient).suspend();
    const currentGen = getUiCsrfGeneration();
    const pending = csrfPendingRef.current;
    const pendingToken = pending && pending.gen === currentGen ? await pending.promise : null;
    const afterGen = getUiCsrfGeneration();
    const cached =
      getCachedUiCsrf(me.username) ??
      (pending && pending.gen === afterGen && pendingToken?.username === me.username ? pendingToken : null);
    const result = await signOutUiSession({
      workspaceUrl: env.workspaceUrl,
      expectedUsername: me.username,
      cachedCsrf: cached,
    });
    if (result === 'signed-out') {
      toast.dismiss();
      clearCachedUiCsrf();
      clearPendingDraft();
      clearAllLastPortfolioIds();
      resetChatRuns();
      setActiveUiUser(null);
      setActiveUiAccountId(null);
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
    notifyUiAuthChanged();
    if (result === 'account-changed') {
      clearCachedUiCsrf();
      toast.error(ACCOUNT_CHANGED_MESSAGE);
      void queryClient.invalidateQueries({ queryKey: ['me'] });
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['me'] });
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
          {workspaceHomeUrl !== null && (
            <DropdownMenu.Item asChild disabled={dataUnavailable}>
              {dataUnavailable ? (
                <span className={`${menu.item} ${menu.spread}`} aria-disabled="true">
                  Open Data workspace
                  <ExternalLink className={styles.trailing} size={14} strokeWidth={1.5} aria-hidden />
                </span>
              ) : (
                <a className={`${menu.item} ${menu.spread}`} href={workspaceHomeUrl} target="_blank" rel="noopener">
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
          <DropdownMenu.Item asChild disabled={dataUnavailable}>
            {dataUnavailable ? (
              <span className={`${menu.item} ${menu.spread}`} aria-disabled="true">
                Account
              </span>
            ) : (
              <Link className={`${menu.item} ${menu.spread}`} to="/profile">
                Account
              </Link>
            )}
          </DropdownMenu.Item>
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
