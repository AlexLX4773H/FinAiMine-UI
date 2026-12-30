import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import { forwardRef, type ComponentPropsWithoutRef, type MouseEvent } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useMe } from '../../data/queries';
import { canSeePredictions } from '../../data/session';
import { stripCountryPrefix } from '../country/country';
import { useCountry, useCountryPath } from '../country/CountryContext';
import { useServiceStatus } from '../services/serviceStatus';
import styles from './Sidebar.module.css';
import {
  ASSISTANT,
  FUNDS,
  FUNDS_CALCULATOR,
  MARKETS,
  NAV_ICON_SIZE,
  NAV_ICON_STROKE,
  NEWS,
  PORTFOLIO,
  PREDICTIONS,
  STOCKS,
  TRACKING,
  type NavItem,
} from './navItems';
import { Tip } from './Tip';
import { ASSISTANT_WORKING, useAssistantActive, useAssistantHref, useAssistantWorkingAway } from './useAssistantWorking';

interface SidebarProps {
  state: 'expanded' | 'rail';
  onToggle: () => void;
}

const sideClass = (isActive: boolean, disabled = false) =>
  `${styles.item} ${isActive ? styles.active : ''} ${disabled ? styles.disabled : ''}`;

// A component of its own because a tooltip trigger merges props into its child, and cannot merge NavLink's className function.
const SideLink = forwardRef<
  HTMLAnchorElement,
  Omit<ComponentPropsWithoutRef<typeof Link>, 'className'> & { end?: boolean; active?: boolean; disabled?: boolean }
>(function SideLink({ active, end, disabled = false, onClick, ...props }, ref) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (disabled) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  if (disabled) {
    return (
      <Link
        ref={ref}
        {...props}
        aria-disabled="true"
        tabIndex={-1}
        className={sideClass(false, true)}
        onClick={handleClick}
      />
    );
  }
  if (active !== undefined) {
    return (
      <Link
        ref={ref}
        {...props}
        aria-current={active ? 'page' : undefined}
        className={sideClass(active)}
        onClick={handleClick}
      />
    );
  }
  return <NavLink ref={ref} {...props} end={end} className={({ isActive }) => sideClass(isActive)} onClick={handleClick} />;
});

const WORKING = 'WORKING';

/** The left navigation: resizable open bar with labels (220px default), or a 56px icon rail with tooltips. */
export function Sidebar({ state, onToggle }: SidebarProps) {
  const showPredictions = canSeePredictions(useMe().data);
  const country = useCountry();
  const countryPath = useCountryPath();
  const explore: NavItem[] = [
    MARKETS,
    ...(country.hasPortfolio ? [PORTFOLIO] : []),
    STOCKS,
    ...(country.hasFunds ? [FUNDS, FUNDS_CALCULATOR] : []),
    NEWS,
    ...(showPredictions ? [PREDICTIONS] : []),
    TRACKING,
  ];
  const { pathname } = useLocation();
  const onCalculator = country.hasFunds && stripCountryPrefix(pathname) === FUNDS_CALCULATOR.to;
  const rail = state === 'rail';
  const labelClass = rail ? styles.srOnly : styles.label;
  const { Icon: AssistantIcon } = ASSISTANT;
  const { dataUnavailable, aiUnavailable } = useServiceStatus();
  const working = useAssistantWorkingAway();
  const assistantHref = useAssistantHref();
  const assistantActive = useAssistantActive();
  const assistantDisabled = aiUnavailable || dataUnavailable;
  const assistantTip = dataUnavailable
    ? 'Assistant is unavailable while Data is unreachable'
    : aiUnavailable
      ? 'Assistant is unavailable while AI is unreachable'
      : working
        ? ASSISTANT_WORKING
        : ASSISTANT.label;

  return (
    <nav aria-label="Main" className={styles.sidebar} data-state={state}>
      <div className={styles.groups}>
        <div role="group" aria-labelledby="nav-explore" className={styles.group}>
          <div id="nav-explore" className={rail ? styles.srOnly : styles.sectionLabel}>
            EXPLORE
          </div>
          <ul className={styles.list}>
            {explore.map(({ to, label, Icon, end }) => (
              <li key={to}>
                <Tip
                  label={dataUnavailable ? `${label} is unavailable while Data is unreachable` : label}
                  muted={!rail && !dataUnavailable}
                >
                  {/* The calculator sits under /funds in the address but has its own entry, so only one of the two is lit. */}
                  <SideLink
                    to={countryPath(to)}
                    end={end}
                    active={to === FUNDS.to && onCalculator ? false : undefined}
                    disabled={dataUnavailable}
                  >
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
              <Tip label={assistantTip} muted={!rail && !assistantDisabled}>
                <SideLink to={assistantHref} active={assistantActive} disabled={assistantDisabled}>
                  <AssistantIcon size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden className={styles.icon} />
                  <span className={labelClass}>{ASSISTANT.label}</span>
                  {/* In the rail the chip has no room, so the tooltip says it, and a reader of the link still hears it. */}
                  {working && !assistantDisabled && (
                    <span className={rail ? styles.srOnly : styles.chip}>{WORKING}</span>
                  )}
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
