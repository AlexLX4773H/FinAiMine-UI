import { Link, Outlet } from 'react-router-dom';
import { useShortcut } from '../../lib/keys';
import { usePref } from '../../lib/prefs/usePref';
import styles from './AppShell.module.css';
import { effectiveDock, effectiveSidebar, useBand } from './bands';
import { BottomBar } from './BottomBar';
import { Dock } from './Dock';
import { DockProvider } from './DockContext';
import { Sidebar } from './Sidebar';

/** The frame every page lives in: top bar, sidebar (or bottom bar on mobile), the page, and the dock. */
export function AppShell() {
  const band = useBand();
  const [prefs, updatePrefs] = usePref('prefs');
  const sidebar = effectiveSidebar(band, prefs.sidebar[band]);
  const dock = effectiveDock(band, prefs.dock[band]);
  const mobile = band === 'mobile';

  // A manual toggle is saved for this band only, as the opposite of what is showing now.
  const toggleSidebar = () => {
    if (mobile) return;
    const next = sidebar === 'expanded' ? 'rail' : 'expanded';
    updatePrefs((prev) => ({ ...prev, sidebar: { ...prev.sidebar, [band]: next } }));
  };
  const setDockOpen = (open: boolean) => {
    if (mobile) return;
    const next = open ? 'open' : 'closed';
    updatePrefs((prev) => ({ ...prev, dock: { ...prev.dock, [band]: next } }));
  };
  const toggleDock = () => setDockOpen(dock === 'closed');

  useShortcut('mod+b', toggleSidebar);
  useShortcut('mod+.', toggleDock);

  return (
    <DockProvider>
      <div className={styles.shell}>
        <header className={styles.topbar}>
          <Link to="/" className={styles.wordmark}>
            <svg className={styles.diamond} viewBox="9 9 46 46" aria-hidden>
              <path d="M32 9 L55 32 L32 55 L9 32 Z" fill="currentColor" />
            </svg>
            FINAIMINE
          </Link>
          {/* Search, the data freshness pill and the user menu go here, after the wordmark. */}
          <div className={styles.topbarRest} />
        </header>
        {/* The sample-data ribbon sits here, between the top bar and the body. */}
        <div className={styles.body} data-sidebar={sidebar} data-dock={dock}>
          {sidebar !== 'hidden' && <Sidebar state={sidebar} onToggle={toggleSidebar} />}
          <main className={styles.main}>
            <Outlet />
          </main>
          {dock !== 'page' && <Dock state={dock} onSetOpen={setDockOpen} />}
        </div>
        {mobile && <BottomBar />}
      </div>
    </DockProvider>
  );
}
