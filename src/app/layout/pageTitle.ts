import { useEffect } from 'react';
import { useLocation, useMatch } from 'react-router-dom';
import { useChatSession } from '../../features/assistant/queries';
import { stripCountryPrefix } from '../country/country';

const APP = 'FinAiMine';

const NAMED: Record<string, string> = {
  '/': 'Markets',
  '/portfolio': 'My Portfolio',
  '/stocks': 'Stocks',
  '/funds': 'Funds',
  '/funds/calculator': 'Funds Calculator',
  '/news': 'News',
  '/predictions': 'Predictions',
  '/tracking': 'Tracking',
  '/assistant': 'Assistant',
  '/watchlist': 'Watchlist',
  '/profile': 'Account',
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

/**
 * What the browser tab and a screen reader's page announcement say for a route (WCAG 2.4.2): the page first, then the app.
 * An open chat is named by its title once that is known, and by `Assistant` alone until then.
 */
export function pageTitle(pathname: string, chatTitle?: string | null): string {
  const stripped = stripCountryPrefix(pathname);
  const path = stripped.length > 1 ? stripped.replace(/\/+$/, '') : stripped;
  const named = NAMED[path];
  if (named) return `${named} \u00B7 ${APP}`;
  const stock = /^\/stocks\/([^/]+)$/.exec(path);
  if (stock) return `${decode(stock[1]).toUpperCase()} \u00B7 Stocks \u00B7 ${APP}`;
  if (/^\/assistant\/[^/]+$/.test(path)) {
    const title = chatTitle?.trim();
    return title ? `${title} \u00B7 Assistant \u00B7 ${APP}` : `Assistant \u00B7 ${APP}`;
  }
  const fund = /^\/funds\/([^/]+)$/.exec(path);
  if (fund) return `Fund ${decode(fund[1])} \u00B7 Funds \u00B7 ${APP}`;
  return `Page not found \u00B7 ${APP}`;
}

/** Keeps `document.title` in step with the route. */
export function useDocumentTitle(): void {
  const { pathname } = useLocation();
  // The same query the chat page reads, so a chat's first question or a rename reaches the tab at once and nothing is fetched twice.
  const inChatId = useMatch('/assistant/:sessionId')?.params.sessionId;
  const usChatId = useMatch('/us/assistant/:sessionId')?.params.sessionId;
  const chatId = inChatId ?? usChatId;
  const chatTitle = useChatSession(chatId).data?.session.title;
  useEffect(() => {
    document.title = pageTitle(pathname, chatTitle);
  }, [pathname, chatTitle]);
}
