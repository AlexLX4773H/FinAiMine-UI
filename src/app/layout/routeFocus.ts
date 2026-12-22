import { useEffect, useRef, type RefObject } from 'react';
import { useLocation } from 'react-router-dom';

/** How long a page may take to draw its heading before the page itself is left holding focus. */
const HEADING_WAIT_MS = 3000;

function wantsKeepFocus(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    'keepFocus' in state &&
    Boolean((state as { keepFocus?: unknown }).keepFocus)
  );
}

/**
 * A client-side route change replaces the page without a page load, so a keyboard or screen reader user would be left on a
 * link that is no longer there. On a change of path (not the first load, and not a change of the query alone) focus goes to
 * the new page's heading, so it is read out, and Tab starts from the top of the page. A page whose heading is not drawn
 * yet (it waits for its data) has the page itself hold focus until the heading is there; a page that draws a new heading
 * when its data arrives (a loading one, then the real one) gets focus on that one. All of it only while focus is where
 * this put it: once the user has moved on, it is left alone. The title is `useDocumentTitle`'s.
 */
export function useFocusOnRouteChange(main: RefObject<HTMLElement>): void {
  const location = useLocation();
  const { pathname } = location;
  const previous = useRef(pathname);
  const keepFocus = wantsKeepFocus(location.state);

  useEffect(() => {
    if (previous.current === pathname) return undefined;
    previous.current = pathname;
    if (keepFocus) return undefined;
    const page = main.current;
    if (!page) return undefined;

    // The heading this gave focus to, once there is one.
    let target: HTMLElement | null = null;
    const focusHeading = (): boolean => {
      const heading = page.querySelector('h1');
      if (!heading) return false;
      // Focusable by code only: it is not a stop for Tab.
      heading.setAttribute('tabindex', '-1');
      heading.focus();
      target = heading;
      return true;
    };
    if (!focusHeading()) page.focus();

    const watcher = new MutationObserver(() => {
      const active = document.activeElement;
      const waiting = target === null && active === page;
      // The heading it focused was swapped for another one, which drops focus to the document.
      const replaced = target !== null && !target.isConnected && (active === document.body || active === null);
      if (waiting || replaced) focusHeading();
      else if (target === null || active !== target) watcher.disconnect();
    });
    watcher.observe(page, { childList: true, subtree: true });
    const giveUp = setTimeout(() => watcher.disconnect(), HEADING_WAIT_MS);
    return () => {
      watcher.disconnect();
      clearTimeout(giveUp);
    };
  }, [pathname, keepFocus, main]);
}
