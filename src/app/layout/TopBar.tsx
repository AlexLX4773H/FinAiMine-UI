import { RotateCcw, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useShortcut } from '../../lib/keys';
import { usePref } from '../../lib/prefs/usePref';
import { SEARCH_HINT } from '../../lib/shortcutHint';
import { FALLBACK_OPENER_ATTRIBUTE } from '../../features/search/CommandPalette';
import { useCountry, useCountryPath } from '../country/CountryContext';
import { CountryMenu } from '../country/CountryMenu';
import { usePalette } from '../palette/PaletteContext';
import { useServiceStatus } from '../services/serviceStatus';
import { useBand } from './bands';
import { FreshnessPill } from './FreshnessPill';
import { hasCustomPanelWidths, withoutPanelWidths } from './panelWidths';
import { Tip } from './Tip';
import styles from './TopBar.module.css';
import { UserMenu } from './UserMenu';
import { Wordmark } from './Wordmark';

const SEARCH_ICON_SIZE = 16;
const SEARCH_ICON_STROKE = 1.5;
// Ctrl and Cmd both work (`mod`), so both are announced.
const SEARCH_KEYS = 'Control+K Meta+K';
// Where the palette returns focus to if the control that opened it has gone.
const FALLBACK_OPENER = { [FALLBACK_OPENER_ATTRIBUTE]: '' };

/** The 48px bar: wordmark, search, data freshness and the user menu. On mobile the search and the user shrink to icons. */
export function TopBar() {
  const mobile = useBand() === 'mobile';
  const country = useCountry();
  const countryPath = useCountryPath();
  const { open } = usePalette();
  const { dataUnavailable } = useServiceStatus();
  const [prefs, updatePrefs] = usePref('prefs');
  const customWidths = hasCustomPanelWidths(prefs.panelWidths);
  const openSearch = () => {
    if (!dataUnavailable) open('go');
  };
  const resetWidths = () => {
    if (!customWidths) return;
    updatePrefs(withoutPanelWidths);
  };

  useShortcut('mod+k', openSearch, { allowInFields: true, enabled: !dataUnavailable });
  // `/` is matched without Shift, so on a layout where it needs Shift the shortcut does not fire; Ctrl K still does.
  useShortcut('/', openSearch, { enabled: !dataUnavailable });

  return (
    <header className={styles.topbar}>
      <Link to={countryPath('/')} className={styles.wordmarkLink}>
        <Wordmark />
      </Link>
      {mobile ? (
        <button
          type="button"
          className={styles.searchIcon}
          aria-label="Search"
          aria-keyshortcuts={SEARCH_KEYS}
          disabled={dataUnavailable}
          title={dataUnavailable ? 'Search is unavailable while Data is unreachable' : undefined}
          onClick={openSearch}
          {...FALLBACK_OPENER}
        >
          <Search size={18} strokeWidth={SEARCH_ICON_STROKE} aria-hidden />
        </button>
      ) : (
        <button
          type="button"
          className={styles.search}
          aria-keyshortcuts={SEARCH_KEYS}
          disabled={dataUnavailable}
          title={dataUnavailable ? 'Search is unavailable while Data is unreachable' : undefined}
          onClick={openSearch}
          {...FALLBACK_OPENER}
        >
          <Search size={SEARCH_ICON_SIZE} strokeWidth={SEARCH_ICON_STROKE} aria-hidden />
          <span className={styles.searchText}>{country.hasFunds ? 'Search stocks & funds\u2026' : 'Search stocks\u2026'}</span>
          <kbd className={styles.hint} aria-hidden>
            {SEARCH_HINT}
          </kbd>
        </button>
      )}
      <CountryMenu />
      <div className={styles.spacer} />
      {!mobile && (
        <Tip
          label={
            customWidths
              ? 'Reset both side bars to their standard width'
              : 'Side bars are at their standard width'
          }
          side="bottom"
        >
          <button
            type="button"
            className={styles.resetWidths}
            aria-disabled={!customWidths || undefined}
            onClick={resetWidths}
          >
            <RotateCcw size={14} strokeWidth={SEARCH_ICON_STROKE} aria-hidden />
            <span className={styles.resetLabel}>Reset widths</span>
          </button>
        </Tip>
      )}
      <FreshnessPill short={mobile} />
      <UserMenu initial={mobile} />
    </header>
  );
}
