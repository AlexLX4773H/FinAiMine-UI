import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { Link, NavLink } from 'react-router-dom';
import styles from './Sidebar.module.css';
import { ASSISTANT, FUNDS, MARKETS, NAV_ICON_SIZE, NAV_ICON_STROKE, NEWS, STOCKS, type NavItem } from './navItems';
import { Tip } from './Tip';
import { ASSISTANT_WORKING, useAssistantActive, useAssistantHref, useAssistantWorkingAway } from './useAssistantWorking';

interface SidebarProps {
  state: 'expanded' | 'rail';
  onToggle: () => void;
}

const EXPLORE: NavItem[] = [MARKETS, STOCKS, FUNDS, NEWS];

const sideClass = ({ isActive }: { isActive: boolean }) => `${styles.item} ${isActive ? styles.active : ''}`;

// A component of its own because a tooltip trigger merges props into its child, and cannot merge NavLink's className function.
const SideLink = forwardRef<
  HTMLAnchorElement,
  Omit<ComponentPropsWithoutRef<typeof Link>, 'className'> & { end?: boolean; active?: boolean }
>(function SideLink({ active, end, ...props }, ref) {
  if (active !== undefined) {
    return (
      <Link
        ref={ref}
        {...props}
        aria-current={active ? 'page' : undefined}
        className={sideClass({ isActive: active })}
      />
    );
  }
  return <NavLink ref={ref} {...props} end={end} className={sideClass} />;
});

const WORKING = 'WORKING';

/** The left navigation: 220px with labels, or a 56px icon rail with tooltips. */
export function Sidebar({ state, onToggle }: SidebarProps) {
  const rail = state === 'rail';
  const labelClass = rail ? styles.srOnly : styles.label;
  const { Icon: AssistantIcon } = ASSISTANT;
  const working = useAssistantWorkingAway();
  const assistantHref = useAssistantHref();
  const assistantActive = useAssistantActive();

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
              <Tip label={working ? ASSISTANT_WORKING : ASSISTANT.label} muted={!rail}>
                <SideLink to={assistantHref} active={assistantActive}>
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
