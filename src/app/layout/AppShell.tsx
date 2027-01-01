import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useMe } from '../../data/queries';
import { env } from '../../env';
import { useShortcut } from '../../lib/keys';
import { usePref } from '../../lib/prefs/usePref';
import Unavailable from '../../pages/Unavailable';
import { DataNotice } from '../../components/DataNotice';
import { useCountry } from '../country/CountryContext';
import { useServiceStatus } from '../services/serviceStatus';
import styles from './AppShell.module.css';
import { effectiveDock, effectiveSidebar, useBand } from './bands';
import { useDocumentTitle } from './pageTitle';
import { useFocusOnRouteChange } from './routeFocus';
import { AppToaster } from './AppToaster';
import { BottomBar } from './BottomBar';
import { DataLoadingNotice } from './DataLoadingNotice';
import { Dock } from './Dock';
import { DockProvider } from './DockContext';
import { PANEL_WIDTH_LIMITS, resolvePanelWidths, withPanelWidth, type PanelSide } from './panelWidths';
import { ResizeHandle } from './ResizeHandle';
import { SampleRibbon } from './SampleRibbon';
import { SaveNotice } from './SaveNotice';
import { AppServiceBanner } from './ServiceBanner';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

const subscribeResize = (listener: () => void) => {
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
};
const readViewportWidth = () => window.innerWidth;

function useViewportWidth(): number {
  return useSyncExternalStore(subscribeResize, readViewportWidth);
}

/** The frame every page lives in: top bar, service status banner, sidebar (or bottom bar on mobile), the page, and the dock. */
export function AppShell() {
  const country = useCountry();
  const band = useBand();
  const viewportWidth = useViewportWidth();
  useDocumentTitle();
  const mainRef = useRef<HTMLElement>(null);
  useFocusOnRouteChange(mainRef);
  const me = useMe();
  const services = useServiceStatus();
  const { pathname } = useLocation();
  // The page last shown while Data and the sign-in were both confirmed. An outage leaves that one on screen under the
  // banner; any other page, or a first load, gets the notice. AuthGate remounts the shell for a different account.
  const [shownPath, setShownPath] = useState<string | null>(null);
  const confirmed = services.data === 'reachable' && !services.dataUnavailable && me.isSuccess;
  useEffect(() => {
    if (confirmed) setShownPath(pathname);
  }, [confirmed, pathname]);
  const dataOutage = (services.dataUnavailable || me.isError) && shownPath !== pathname;
  const [prefs, updatePrefs, prefsStatus] = usePref('prefs');
  // On compact windows the dock is a modal drawer; whether it is open is never saved, so a reload never opens it.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [preview, setPreview] = useState<{ side: PanelSide; width: number } | null>(null);
  const [draggingSide, setDraggingSide] = useState<PanelSide | null>(null);
  const sidebar = effectiveSidebar(band, prefs.sidebar[band]);
  const dock = effectiveDock(band, prefs.dock[band], drawerOpen);
  const effectiveDockState = dataOutage ? 'page' : dock;
  const mobile = band === 'mobile';

  const effectiveSaved = preview
    ? { ...prefs.panelWidths, [preview.side]: preview.width }
    : prefs.panelWidths;
  const { sidebarOpenWidth, dockOpenWidth, sidebarMax, dockMax } = resolvePanelWidths({
    viewportWidth,
    sidebarState: sidebar,
    dockState: effectiveDockState,
    saved: effectiveSaved,
  });

  const handlePreview = useCallback((side: PanelSide, width: number | null) => {
    setPreview((current) => {
      if (width === null) return current?.side === side ? null : current;
      return { side, width };
    });
  }, []);

  const handleDraggingChange = useCallback((side: PanelSide, dragging: boolean) => {
    setDraggingSide((current) => {
      if (dragging) return side;
      return current === side ? null : current;
    });
  }, []);

  const commitPanelWidth = (side: PanelSide, width: number) => {
    if (withPanelWidth(prefs, side, width) === prefs) return;
    updatePrefs((prev) => withPanelWidth(prev, side, width));
  };

  const bodyStyle = {
    '--sidebar-open-w': `${sidebarOpenWidth}px`,
    '--dock-open-w': `${dockOpenWidth}px`,
  } as CSSProperties;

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
  useShortcut('mod+.', toggleDock, { enabled: !mobile && !dataOutage });

  const retryData = () => {
    services.retry();
    void me.refetch();
  };

  return (
    <DockProvider>
      <div className={styles.shell} data-ribbon={env.dataMode === 'sample'}>
        {/* The first stop: past the top bar and the sidebar, to the page. (A hash link would change the route's address.) */}
        <a href="#main" className={styles.skip} onClick={skipToPage}>
          Skip to content
        </a>
        <div className={styles.head}>
          <TopBar />
          <AppServiceBanner />
          <SampleRibbon />
          <SaveNotice />
          <DataLoadingNotice />
        </div>
        <div
          className={styles.body}
          style={bodyStyle}
          data-sidebar={sidebar}
          data-dock={effectiveDockState}
          data-animate={animate}
          data-resizing={draggingSide !== null ? 'true' : undefined}
        >
          {sidebar !== 'hidden' && <Sidebar state={sidebar} onToggle={toggleSidebar} />}
          {sidebar === 'expanded' && (
            <ResizeHandle
              side="sidebar"
              label="Resize left bar"
              value={sidebarOpenWidth}
              min={PANEL_WIDTH_LIMITS.sidebar.min}
              max={sidebarMax}
              defaultValue={PANEL_WIDTH_LIMITS.sidebar.default}
              onPreview={(width) => handlePreview('sidebar', width)}
              onCommit={(width) => commitPanelWidth('sidebar', width)}
              onDraggingChange={(dragging) => handleDraggingChange('sidebar', dragging)}
            />
          )}
          <main className={styles.main} id="main" ref={mainRef} tabIndex={-1}>
            {dataOutage ? (
              <Unavailable embedded onRetry={retryData} busy={services.checking || me.isFetching} />
            ) : (
              <>
                <Outlet />
                {country.hasNotice && <DataNotice />}
              </>
            )}
          </main>
          {!dataOutage && dock === 'open' && (
            <ResizeHandle
              side="dock"
              label="Resize right bar"
              value={dockOpenWidth}
              min={PANEL_WIDTH_LIMITS.dock.min}
              max={dockMax}
              defaultValue={PANEL_WIDTH_LIMITS.dock.default}
              onPreview={(width) => handlePreview('dock', width)}
              onCommit={(width) => commitPanelWidth('dock', width)}
              onDraggingChange={(dragging) => handleDraggingChange('dock', dragging)}
            />
          )}
          {!dataOutage && dock !== 'page' && <Dock state={dock} onSetOpen={setDockOpen} />}
        </div>
        {mobile && <BottomBar />}
        <AppToaster />
      </div>
    </DockProvider>
  );
}
