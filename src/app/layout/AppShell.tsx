import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Outlet } from 'react-router-dom';
import { env } from '../../env';
import { useShortcut } from '../../lib/keys';
import { usePref } from '../../lib/prefs/usePref';
import styles from './AppShell.module.css';
import { effectiveDock, effectiveSidebar, useBand } from './bands';
import { useDocumentTitle } from './pageTitle';
import { useFocusOnRouteChange } from './routeFocus';
import { AppToaster } from './AppToaster';
import { BottomBar } from './BottomBar';
import { Dock } from './Dock';
import { DockProvider } from './DockContext';
import { SampleRibbon } from './SampleRibbon';
import { SaveNotice } from './SaveNotice';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

/** The frame every page lives in: top bar, sidebar (or bottom bar on mobile), the page, and the dock. */
export function AppShell() {
  const band = useBand();
  useDocumentTitle();
  const mainRef = useRef<HTMLElement>(null);
  useFocusOnRouteChange(mainRef);
  const [prefs, updatePrefs, prefsStatus] = usePref('prefs');
  // On compact windows the dock is a modal drawer; whether it is open is never saved, so a reload never opens it.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sidebar = effectiveSidebar(band, prefs.sidebar[band]);
  const dock = effectiveDock(band, prefs.dock[band], drawerOpen);
  const mobile = band === 'mobile';

  useEffect(() => {
    if (band !== 'compact') setDrawerOpen(false);
  }, [band]);

  // Column widths animate only after the saved layout has loaded and been drawn once, so loading it never slides them.
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    setAnimate(prefsStatus !== 'loading'); // a different user loading again starts over
  }, [prefsStatus]);

  // A manual toggle is saved for this band only, as the opposite of what is showing now.
  const toggleSidebar = () => {
    if (mobile) return;
    const next = sidebar === 'expanded' ? 'rail' : 'expanded';
    updatePrefs((prev) => ({ ...prev, sidebar: { ...prev.sidebar, [band]: next } }));
  };
  const setDockOpen = (open: boolean) => {
    if (mobile) return;
    if (band === 'compact') {
      setDrawerOpen(open);
      return;
    }
    const next = open ? 'open' : 'closed';
    updatePrefs((prev) => ({ ...prev, dock: { ...prev.dock, [band]: next } }));
  };
  const toggleDock = () => setDockOpen(dock === 'closed');

  const skipToPage = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    mainRef.current?.focus();
  };

  useShortcut('mod+b', toggleSidebar, { enabled: !mobile });
  useShortcut('mod+.', toggleDock, { enabled: !mobile });

  return (
    <DockProvider>
      <div className={styles.shell} data-ribbon={env.dataMode === 'sample'}>
        {/* The first stop: past the top bar and the sidebar, to the page. (A hash link would change the route's address.) */}
        <a href="#main" className={styles.skip} onClick={skipToPage}>
          Skip to content
        </a>
        <div className={styles.head}>
          <TopBar />
          <SampleRibbon />
          <SaveNotice />
        </div>
        <div className={styles.body} data-sidebar={sidebar} data-dock={dock} data-animate={animate}>
          {sidebar !== 'hidden' && <Sidebar state={sidebar} onToggle={toggleSidebar} />}
          <main className={styles.main} id="main" ref={mainRef} tabIndex={-1}>
            <Outlet />
          </main>
          {dock !== 'page' && <Dock state={dock} onSetOpen={setDockOpen} />}
        </div>
        {mobile && <BottomBar />}
        <AppToaster />
      </div>
    </DockProvider>
  );
}
