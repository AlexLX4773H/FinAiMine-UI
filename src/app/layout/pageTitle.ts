import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const APP = 'FinAiMine';

const NAMED: Record<string, string> = {
  '/': 'Markets',
  '/stocks': 'Stocks',
  '/funds': 'Funds',
  '/news': 'News',
  '/assistant': 'Assistant',
  '/watchlist': 'Watchlist',
};

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** The sign-in page sits outside the shell, so it names itself. */
export const SIGN_IN_TITLE = `Sign in \u00B7 ${APP}`;

/** What the browser tab and a screen reader's page announcement say for a route (WCAG 2.4.2): the page first, then the app. */
export function pageTitle(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const named = NAMED[path];
  if (named) return `${named} \u00B7 ${APP}`;
  const stock = /^\/stocks\/([^/]+)$/.exec(path);
  if (stock) return `${decode(stock[1]).toUpperCase()} \u00B7 Stocks \u00B7 ${APP}`;
  const fund = /^\/funds\/([^/]+)$/.exec(path);
  if (fund) return `Fund ${decode(fund[1])} \u00B7 Funds \u00B7 ${APP}`;
  return `Page not found \u00B7 ${APP}`;
}

/** Keeps `document.title` in step with the route. */
export function useDocumentTitle(): void {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = pageTitle(pathname);
  }, [pathname]);
}
