import { Link, NavLink } from 'react-router-dom';
import styles from './BottomBar.module.css';
import { ASSISTANT, FUNDS, MARKETS, NAV_ICON_SIZE, NAV_ICON_STROKE, NEWS, STOCKS, WATCHLIST } from './navItems';
import { ASSISTANT_WORKING, useAssistantActive, useAssistantHref, useAssistantWorkingAway } from './useAssistantWorking';

const ITEMS = [MARKETS, STOCKS, FUNDS, NEWS, WATCHLIST];
const cellClass = ({ isActive }: { isActive: boolean }) => `${styles.item} ${isActive ? styles.active : ''}`;

/** The mobile navigation, in place of the sidebar. Assistant is the last cell, and marks it while an answer is written elsewhere. */
export function BottomBar() {
  const working = useAssistantWorkingAway();
  const assistantHref = useAssistantHref();
  const assistantActive = useAssistantActive();
  const { Icon: AssistantIcon } = ASSISTANT;
  return (
    <nav aria-label="Main" className={styles.bar}>
      <ul className={styles.list}>
        {ITEMS.map(({ to, label, Icon, end }) => (
          <li key={to} className={styles.cell}>
            <NavLink to={to} end={end} className={cellClass}>
              <Icon size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden />
              <span>{label}</span>
            </NavLink>
          </li>
        ))}
        <li className={styles.cell}>
          <Link
            to={assistantHref}
            className={cellClass({ isActive: assistantActive })}
            aria-current={assistantActive ? 'page' : undefined}
            aria-label={working ? ASSISTANT_WORKING : undefined}
          >
            <span className={styles.icon}>
              <AssistantIcon size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden />
              {/* Static, in text like the steps' own running mark: it is there or it is not. */}
              {working && (
                <span className={styles.working} data-testid="assistant-working-mark" aria-hidden="true">
                  {'\u25CF'}
                </span>
              )}
            </span>
            <span>{ASSISTANT.label}</span>
          </Link>
        </li>
      </ul>
    </nav>
  );
}
