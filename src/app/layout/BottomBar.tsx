import type { MouseEvent } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useCountry, useCountryPath } from '../country/CountryContext';
import { useServiceStatus } from '../services/serviceStatus';
import styles from './BottomBar.module.css';
import { ASSISTANT, FUNDS, MARKETS, NAV_ICON_SIZE, NAV_ICON_STROKE, NEWS, PORTFOLIO, STOCKS, WATCHLIST } from './navItems';
import { ASSISTANT_WORKING, useAssistantActive, useAssistantHref, useAssistantWorkingAway } from './useAssistantWorking';

const cellClass = (isActive: boolean, disabled = false) =>
  `${styles.item} ${isActive ? styles.active : ''} ${disabled ? styles.disabled : ''}`;

/** The mobile navigation, in place of the sidebar. Assistant is the last cell, and marks it while an answer is written elsewhere. */
export function BottomBar() {
  const country = useCountry();
  const countryPath = useCountryPath();
  const items = [
    MARKETS,
    ...(country.hasPortfolio ? [PORTFOLIO] : []),
    STOCKS,
    ...(country.hasFunds ? [FUNDS] : []),
    NEWS,
    WATCHLIST,
  ];
  const { dataUnavailable, aiUnavailable } = useServiceStatus();
  const working = useAssistantWorkingAway();
  const assistantHref = useAssistantHref();
  const assistantActive = useAssistantActive();
  const assistantDisabled = aiUnavailable || dataUnavailable;
  const { Icon: AssistantIcon } = ASSISTANT;
  const prevent = (event: MouseEvent<HTMLAnchorElement>) => event.preventDefault();

  return (
    <nav aria-label="Main" className={styles.bar}>
      <ul className={styles.list}>
        {items.map(({ to, label, short, Icon, end }) => (
          <li key={to} className={styles.cell}>
            {dataUnavailable ? (
              <Link
                to={countryPath(to)}
                className={cellClass(false, true)}
                aria-disabled="true"
                tabIndex={-1}
                onClick={prevent}
              >
                <Icon size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden />
                <span>{short ?? label}</span>
              </Link>
            ) : (
              <NavLink to={countryPath(to)} end={end} className={({ isActive }) => cellClass(isActive)}>
                <Icon size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden />
                <span>{short ?? label}</span>
              </NavLink>
            )}
          </li>
        ))}
        <li className={styles.cell}>
          {assistantDisabled ? (
            <Link
              to={assistantHref}
              className={cellClass(false, true)}
              aria-disabled="true"
              tabIndex={-1}
              aria-label={`${ASSISTANT.label} (unavailable)`}
              onClick={prevent}
            >
              <span className={styles.icon}>
                <AssistantIcon size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden />
              </span>
              <span>{ASSISTANT.label}</span>
            </Link>
          ) : (
            <Link
              to={assistantHref}
              className={cellClass(assistantActive)}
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
          )}
        </li>
      </ul>
    </nav>
  );
}
