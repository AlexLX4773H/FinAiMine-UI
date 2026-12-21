import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { NavLink, useMatch } from 'react-router-dom';
import { useActiveRuns } from '../../features/assistant/ChatRunProvider';
import styles from './Sidebar.module.css';
import { ASSISTANT, FUNDS, MARKETS, NAV_ICON_SIZE, NAV_ICON_STROKE, NEWS, STOCKS, type NavItem } from './navItems';
import { Tip } from './Tip';

interface SidebarProps {
  state: 'expanded' | 'rail';
  onToggle: () => void;
}

const EXPLORE: NavItem[] = [MARKETS, STOCKS, FUNDS, NEWS];

// A component of its own because a tooltip trigger merges props into its child, and cannot merge NavLink's className function.
const SideLink = forwardRef<HTMLAnchorElement, Omit<ComponentPropsWithoutRef<typeof NavLink>, 'className'>>(
  function SideLink(props, ref) {
    return <NavLink ref={ref} {...props} className={({ isActive }) => `${styles.item} ${isActive ? styles.active : ''}`} />;
  },
);

const WORKING = 'WORKING';
const ASSISTANT_WORKING_TIP = `${ASSISTANT.label} \u00b7 working`;

/** Whether an answer is being written in a chat other than the one on screen (that one shows its own steps). */
function useAssistantWorkingAway(): boolean {
  const runs = useActiveRuns();
  const open = useMatch('/assistant/:sessionId')?.params.sessionId;
  return runs.some((run) => run.sessionId !== open);
}

/** The left navigation: 220px with labels, or a 56px icon rail with tooltips. */
export function Sidebar({ state, onToggle }: SidebarProps) {
  const rail = state === 'rail';
  const labelClass = rail ? styles.srOnly : styles.label;
  const { Icon: AssistantIcon } = ASSISTANT;
  const working = useAssistantWorkingAway();

  return (
    <nav aria-label="Main" className={styles.sidebar} data-state={state}>
      <div className={styles.groups}>
        <div role="group" aria-labelledby="nav-explore" className={styles.group}>
          <div id="nav-explore" className={rail ? styles.srOnly : styles.sectionLabel}>
            EXPLORE
          </div>
          <ul className={styles.list}>
            {EXPLORE.map(({ to, label, Icon, end }) => (
              <li key={to}>
                <Tip label={label} muted={!rail}>
                  <SideLink to={to} end={end}>
                    <Icon size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden className={styles.icon} />
                    <span className={labelClass}>{label}</span>
                  </SideLink>
                </Tip>
              </li>
            ))}
          </ul>
        </div>
        <div role="group" aria-labelledby="nav-ask" className={styles.group}>
          <div id="nav-ask" className={rail ? styles.srOnly : styles.sectionLabel}>
            ASK
          </div>
          <ul className={styles.list}>
            <li>
              <Tip label={working ? ASSISTANT_WORKING_TIP : ASSISTANT.label} muted={!rail}>
                <SideLink to={ASSISTANT.to}>
                  <AssistantIcon size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden className={styles.icon} />
                  <span className={labelClass}>{ASSISTANT.label}</span>
                  {/* In the rail the chip has no room, so the tooltip says it, and a reader of the link still hears it. */}
                  {working && <span className={rail ? styles.srOnly : styles.chip}>{WORKING}</span>}
                </SideLink>
              </Tip>
            </li>
          </ul>
        </div>
      </div>
      <div className={styles.footer}>
        <Tip label={rail ? 'Expand sidebar (Ctrl B)' : 'Collapse sidebar (Ctrl B)'}>
          <button
            type="button"
            className={styles.toggle}
            aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-keyshortcuts="Control+B"
            onClick={onToggle}
          >
            {rail ? (
              <ChevronsRight size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden className={styles.icon} />
            ) : (
              <ChevronsLeft size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden className={styles.icon} />
            )}
            {!rail && <span className={styles.label}>Collapse</span>}
          </button>
        </Tip>
      </div>
    </nav>
  );
}
