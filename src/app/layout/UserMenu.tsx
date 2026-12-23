import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, ExternalLink } from 'lucide-react';
import { useRef } from 'react';
import { useMe } from '../../data/queries';
import { env } from '../../env';
import type { PrefsState } from '../../lib/prefs/schema';
import { usePref, usePrefsFlush } from '../../lib/prefs/usePref';
import menu from '../../components/menu.module.css';
import { useServiceStatus } from '../services/serviceStatus';
import styles from './UserMenu.module.css';

const WORKSPACE_HOME_URL = env.workspaceUrl || '/workspace/';
const ACCOUNT_URL = `${env.workspaceUrl}/account`;

/** Longest sign-out waits for pending saves: a stuck save must never keep someone signed in. */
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
  const { dataUnavailable } = useServiceStatus();
  const [prefs, updatePrefs] = usePref('prefs');
  const flush = usePrefsFlush();
  const leaving = useRef(false);

  if (!me) return null;

  // Sign-out is the workspace's own (CSRF-protected) page, so leave for it, once pending saves have landed or had their say.
  const signOut = async () => {
    if (dataUnavailable || leaving.current) return;
    leaving.current = true;
    await waitForSaves(flush);
    window.location.assign(ACCOUNT_URL);
  };

  const name = initial ? (Array.from(me.username)[0] ?? '').toUpperCase() : me.username;

  return (
    <DropdownMenu.Root modal={false}>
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
                <ExternalLink className={styles.trailing} size={14} strokeWidth={1.5} aria-hidden />
              </span>
            ) : (
              <a className={`${menu.item} ${menu.spread}`} href={ACCOUNT_URL} target="_blank" rel="noopener">
                Account
                <ExternalLink className={styles.trailing} size={14} strokeWidth={1.5} aria-hidden />
              </a>
            )}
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
