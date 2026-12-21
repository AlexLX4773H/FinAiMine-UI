import * as Tabs from '@radix-ui/react-tabs';
import { ChevronsLeft, ChevronsRight, Info, MessagesSquare, Newspaper, Star, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CHATS_TAB } from '../../features/assistant/copy';
import { WatchlistPanel } from '../../features/watchlist/WatchlistPanel';
import { useShortcut } from '../../lib/keys';
import { useFocusTrap } from '../../lib/useFocusTrap';
import type { DockState } from './bands';
import { useDockSlotValue, type DockTab } from './DockContext';
import styles from './Dock.module.css';
import { Tip } from './Tip';

interface DockProps {
  state: Exclude<DockState, 'page'>;
  /** Writes the choice to the saved layout for the current band. */
  onSetOpen: (open: boolean) => void;
}

const TAB_META: Record<DockTab, { label: string; Icon: LucideIcon }> = {
  watchlist: { label: 'Watchlist', Icon: Star },
  details: { label: 'Details', Icon: Info },
  news: { label: 'News', Icon: Newspaper },
  chats: { label: CHATS_TAB, Icon: MessagesSquare },
};

const ICON_SIZE = 18;
const ICON_STROKE = 1.5;

/**
 * The right-hand dock: tabs when open, a 36px strip of tab icons when collapsed, and on compact windows a drawer over
 * the content. The shell reserves the column; this fills it.
 */
export function Dock({ state, onSetOpen }: DockProps) {
  const slot = useDockSlotValue();
  const available: DockTab[] = ['watchlist'];
  if (slot.details) available.push('details');
  if (slot.news) available.push('news');
  if (slot.chats) available.push('chats');

  // The tab the user picked; a new page (a new default) starts over from its own default.
  const [chosen, setChosen] = useState<DockTab | null>(null);
  useEffect(() => setChosen(null), [slot.defaultTab]);
  const fallback = slot.defaultTab && available.includes(slot.defaultTab) ? slot.defaultTab : 'watchlist';
  const active = chosen && available.includes(chosen) ? chosen : fallback;

  const overlay = state === 'overlay';
  const toggleRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(drawerRef, overlay);
  // Esc closes the drawer from anywhere, not only from inside it (focus can be anywhere once the user clicked or tabbed).
  useShortcut('escape', () => onSetOpen(false), { allowInFields: true, enabled: overlay });
  // Closing the drawer always hands focus back to the strip's toggle, however it was opened (a tab icon, Ctrl .).
  useEffect(() => {
    if (!overlay) return;
    // The toggle stays mounted while the drawer is over it, so the node read now is the one to focus on closing.
    const toggle = toggleRef.current;
    return () => toggle?.focus();
  }, [overlay]);

  const openTo = (tab: DockTab) => {
    setChosen(tab);
    onSetOpen(true);
  };

  const panel = (
    <Tabs.Root className={styles.panel} value={active} onValueChange={(tab) => setChosen(tab as DockTab)}>
      <div className={styles.header}>
        <Tabs.List className={styles.tabs} aria-label="Dock tabs">
          {available.map((tab) => (
            <Tabs.Trigger key={tab} value={tab} className={styles.tab}>
              {TAB_META[tab].label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tip label="Collapse dock (Ctrl .)" side="bottom">
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Collapse dock"
            aria-keyshortcuts="Control+."
            onClick={() => onSetOpen(false)}
          >
            <ChevronsRight size={ICON_SIZE} strokeWidth={ICON_STROKE} aria-hidden />
          </button>
        </Tip>
      </div>
      <Tabs.Content value="watchlist" className={styles.content}>
        <WatchlistPanel variant="dock" />
      </Tabs.Content>
      {slot.details && (
        <Tabs.Content value="details" className={styles.content}>
          {slot.details}
        </Tabs.Content>
      )}
      {slot.news && (
        <Tabs.Content value="news" className={styles.content}>
          {slot.news}
        </Tabs.Content>
      )}
      {slot.chats && (
        <Tabs.Content value="chats" className={styles.content}>
          {slot.chats}
        </Tabs.Content>
      )}
    </Tabs.Root>
  );

  return (
    <>
      <div className={styles.dock} data-state={state === 'open' ? 'open' : 'closed'}>
        {state === 'open' ? (
          <aside aria-label="Dock" className={styles.panelWrap}>
            {panel}
          </aside>
        ) : (
          <div className={styles.strip}>
            <Tip label="Open dock (Ctrl .)" side="left">
              <button
                ref={toggleRef}
                type="button"
                className={styles.iconButton}
                aria-label="Open dock"
                aria-keyshortcuts="Control+."
                aria-expanded={overlay}
                onClick={() => onSetOpen(true)}
              >
                <ChevronsLeft size={ICON_SIZE} strokeWidth={ICON_STROKE} aria-hidden />
              </button>
            </Tip>
            <span className={styles.rule} aria-hidden />
            {available.map((tab) => {
              const { label, Icon } = TAB_META[tab];
              return (
                <Tip key={tab} label={label} side="left">
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={`Open ${label}`}
                    onClick={() => openTo(tab)}
                  >
                    <Icon size={ICON_SIZE} strokeWidth={ICON_STROKE} aria-hidden />
                  </button>
                </Tip>
              );
            })}
          </div>
        )}
      </div>
      {overlay && (
        <>
          <div data-testid="dock-scrim" className={styles.scrim} onClick={() => onSetOpen(false)} aria-hidden />
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Dock"
            tabIndex={-1}
            className={styles.drawer}
          >
            {panel}
          </div>
        </>
      )}
    </>
  );
}
