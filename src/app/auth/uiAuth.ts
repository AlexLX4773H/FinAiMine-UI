import { AuthError } from '../../data/errors';
import { EXPECTED_USER_HEADER, UI_SESSION_SCOPE_HEADER } from '../../data/http';

export interface UiCsrfToken {
  csrfToken: string;
  username: string;
}

export type UiSignOutResult = 'signed-out' | 'account-changed' | 'failed';

export function uiLoginUrl(workspaceUrl: string): string {
  return `${workspaceUrl}/ui/login`;
}

export function uiSwitchAccountUrl(workspaceUrl: string, returnHref: string): string {
  return `${uiLoginUrl(workspaceUrl)}?switch=1&next=${encodeURIComponent(returnHref)}`;
}

export async function fetchUiCsrf(workspaceUrl: string, fetchFn: typeof fetch = fetch): Promise<UiCsrfToken> {
  const res = await fetchFn(`${workspaceUrl}/ui/csrf`, {
    credentials: 'include',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      [UI_SESSION_SCOPE_HEADER]: 'ui',
    },
  });
  if (res.status === 401) throw new AuthError();
  if (!res.ok) throw new Error(`CSRF request failed (${res.status})`);
  const body = (await res.json()) as { csrf_token?: unknown; username?: unknown };
  if (typeof body.csrf_token !== 'string' || !body.csrf_token || typeof body.username !== 'string' || !body.username) {
    throw new Error('Invalid CSRF response');
  }
  return { csrfToken: body.csrf_token, username: body.username };
}

export interface SignOutUiOptions {
  workspaceUrl: string;
  expectedUsername: string;
  cachedCsrf?: UiCsrfToken | null;
  fetchFn?: typeof fetch;
}

/**
 * Signs out of the dashboard UI session (`finaimine_ui_session`) only.
 * Never clears the Data workspace session (`finaimine_session`).
 */
export async function signOutUiSession({
  workspaceUrl,
  expectedUsername,
  cachedCsrf,
  fetchFn = fetch,
}: SignOutUiOptions): Promise<UiSignOutResult> {
  let token: UiCsrfToken;
  if (cachedCsrf && cachedCsrf.username === expectedUsername) {
    token = cachedCsrf;
  } else {
    try {
      token = await fetchUiCsrf(workspaceUrl, fetchFn);
    } catch (error) {
      if (error instanceof AuthError) return 'signed-out';
      return 'failed';
    }
    if (token.username !== expectedUsername) {
      return 'account-changed';
    }
  }

  try {
    const res = await fetchFn(`${workspaceUrl}/ui/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRF-Token': token.csrfToken,
        'X-Requested-With': 'FinAiMine',
        [UI_SESSION_SCOPE_HEADER]: 'ui',
        [EXPECTED_USER_HEADER]: expectedUsername,
      },
      body: '{}',
    });
    if (res.ok || res.status === 401) return 'signed-out';
    if (res.status === 403 || res.status === 412) return 'account-changed';
    return 'failed';
  } catch {
    return 'failed';
  }
}
