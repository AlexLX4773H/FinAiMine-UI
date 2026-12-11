import { NavLink } from 'react-router-dom';
import styles from './BottomBar.module.css';
import { FUNDS, MARKETS, NAV_ICON_SIZE, NAV_ICON_STROKE, NEWS, STOCKS, WATCHLIST } from './navItems';

const ITEMS = [MARKETS, STOCKS, FUNDS, NEWS, WATCHLIST];

/** The mobile navigation, in place of the sidebar. */
export function BottomBar() {
  return (
    <nav aria-label="Main" className={styles.bar}>
      <ul className={styles.list}>
        {ITEMS.map(({ to, label, Icon, end }) => (
          <li key={to} className={styles.cell}>
            <NavLink to={to} end={end} className={({ isActive }) => `${styles.item} ${isActive ? styles.active : ''}`}>
              <Icon size={NAV_ICON_SIZE} strokeWidth={NAV_ICON_STROKE} aria-hidden />
              <span>{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
