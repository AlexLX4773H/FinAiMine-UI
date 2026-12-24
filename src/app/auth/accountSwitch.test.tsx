import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpChatSource } from '../../data/chat/http';
import { AccountChangedError } from '../../data/errors';
import { createHttpSource, EXPECTED_USER_HEADER, UI_SESSION_SCOPE_HEADER } from '../../data/http';
import { useOverview } from '../../data/queries';
import { getActiveUiUser, setActiveUiUser, UI_AUTH_EVENT_KEY } from '../../data/session';
import { env } from '../../env';
import { savePendingDraft, takePendingDraft, PENDING_DRAFT_KEY, PENDING_DRAFT_OWNER_KEY } from '../../features/assistant/pendingDraft';
import { createPrefsController } from '../../lib/prefs/controller';
import { createServerStore } from '../../lib/prefs/store';
import { createTestClient, renderApp } from '../../test/harness';
import { urlOf } from '../../test/urlOf';
import { TopBar } from '../layout/TopBar';
import { AuthGate } from './AuthGate';

const source = vi.hoisted(() => ({ me: vi.fn(), overview: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source }));

beforeEach(() => {
  source.me.mockReset();
  source.overview.mockReset().mockResolvedValue({ as_of: '2026-12-09' });
  setActiveUiUser(null);
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterEach(() => {
  setActiveUiUser(null);
  vi.unstubAllGlobals();
});

describe('scoped UI auth and multi-tab switching', () => {
  it('sends UI session scope and expected user headers and maps HTTP 412 to AccountChangedError', async () => {
    setActiveUiUser('alice');
    const fetchFn = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ detail: 'Account changed in another tab.' }), {
        status: 412,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const data = createHttpSource('http://data.test', fetchFn);
    await expect(data.requestTracking('TCS.NS')).rejects.toBeInstanceOf(AccountChangedError);
    const trackingHeaders = new Headers(fetchFn.mock.calls[0][1]?.headers);
    expect(trackingHeaders.get(UI_SESSION_SCOPE_HEADER)).toBe('ui');
    expect(trackingHeaders.get(EXPECTED_USER_HEADER)).toBe('alice');

    const chat = createHttpChatSource('http://ai.test', fetchFn);
    await expect(chat.createSession(null)).rejects.toBeInstanceOf(AccountChangedError);
    const chatHeaders = new Headers(fetchFn.mock.calls[1][1]?.headers);
    expect(chatHeaders.get(EXPECTED_USER_HEADER)).toBe('alice');

    const store = createServerStore('http://data.test', fetchFn, 'alice');
    await expect(store.put('prefs', { explanations: true, sidebar: { wide: 'auto', desktop: 'auto', compact: 'auto', mobile: 'auto' }, dock: { wide: 'auto', desktop: 'auto', compact: 'auto', mobile: 'auto' } } as never, 0)).rejects.toBeInstanceOf(
      AccountChangedError,
    );
    const storeHeaders = new Headers(fetchFn.mock.calls[2][1]?.headers);
    expect(storeHeaders.get(UI_SESSION_SCOPE_HEADER)).toBe('ui');
    expect(storeHeaders.get(EXPECTED_USER_HEADER)).toBe('alice');
  });

  it('drops pending prefs save and invokes onAccountChanged when server answers 412', async () => {
    const onAccountChanged = vi.fn();
    const put = vi.fn(async () => {
      throw new AccountChangedError();
    });
    const controller = createPrefsController(
      { get: async () => ({ value: null, version: 0 }), put },
      0,
      { onAccountChanged },
    );
    await act(async () => {
      controller.update('prefs', (prev) => ({ ...prev, explanations: false }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(onAccountChanged).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it('isolates pending chat drafts by owner username and holds owned drafts while user is unknown', () => {
    savePendingDraft({ sessionId: null, text: 'Alice secret question', context: null }, 'alice');
    // Unknown user neither receives nor destroys Alice's saved draft.
    expect(takePendingDraft(undefined, undefined)).toBeNull();
    expect(takePendingDraft(undefined, null)).toBeNull();
    expect(window.sessionStorage.getItem(PENDING_DRAFT_OWNER_KEY)).toBe('alice');
    // A late write without an owner cannot overwrite or strip Alice's ownership.
    savePendingDraft({ sessionId: null, text: 'Ownerless overwrite', context: null }, null);
    expect(window.sessionStorage.getItem(PENDING_DRAFT_OWNER_KEY)).toBe('alice');
    expect(JSON.parse(window.sessionStorage.getItem(PENDING_DRAFT_KEY) ?? 'null')?.text).toBe('Alice secret question');
    // Another user drops Alice's draft instead of seeing it.
    expect(takePendingDraft(undefined, 'bob')).toBeNull();
    expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(PENDING_DRAFT_OWNER_KEY)).toBeNull();

    savePendingDraft({ sessionId: null, text: 'Alice own question', context: null }, 'alice');
    expect(takePendingDraft(undefined, 'alice')?.text).toBe('Alice own question');
  });

  it('re-checks /api/me on cross-tab storage event, clears stale caches, and remounts shell for new user', async () => {
    source.me.mockResolvedValue({ username: 'alice', role: 'reader', predictions: true });
    const client = createTestClient();
    client.setQueryData(['tracking', 'requests'], [{ symbol: 'ALICE.NS' }]);
    client.setQueryData(['chat', 'sessions'], { pages: [{ sessions: [{ id: 'a1' }], next_cursor: null }], pageParams: [undefined] });
    savePendingDraft({ sessionId: null, text: 'Alice draft', context: null }, 'alice');

    let mountCount = 0;
    function Shell() {
      mountCount += 1;
      return <div data-testid="mounted">{mountCount}</div>;
    }

    await renderApp(
      <AuthGate>
        <Shell />
      </AuthGate>,
      { client },
    );
    await vi.waitFor(() => expect(getActiveUiUser()).toBe('alice'));
    const initialMounts = mountCount;

    source.me.mockResolvedValue({ username: 'bob', role: 'writer', predictions: true });
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: UI_AUTH_EVENT_KEY, newValue: String(Date.now()) }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    await vi.waitFor(() => expect(getActiveUiUser()).toBe('bob'));
    expect(mountCount).toBeGreaterThan(initialMounts);
    expect(client.getQueryData(['tracking', 'requests'])).toBeUndefined();
    expect(client.getQueryData(['chat', 'sessions'])).toBeUndefined();
    expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).toBeNull();
  });

  it('clears inactive prediction caches and refetches active overview when predictions flips for the same user', async () => {
    source.me.mockResolvedValue({ username: 'alice', role: 'viewer', predictions: true });
    source.overview.mockResolvedValue({ as_of: '2026-12-09', model: { rows_total: 10 } });
    const client = createTestClient();
    client.setQueryData(['stocks'], { as_of: '2026-12-09', stocks: [{ symbol: 'RELIANCE', model: { predicted_return_pct: 1.2 } }] });
    client.setQueryData(['stock', 'RELIANCE'], { symbol: 'RELIANCE', model: { predicted_return_pct: 1.2 } });
    client.setQueryData(['stock', 'RELIANCE', 'history'], { symbol: 'RELIANCE', bars: [] });
    client.setQueryData(['chat', 'sessions'], { pages: [{ sessions: [{ id: 'c1' }], next_cursor: null }], pageParams: [undefined] });
    client.setQueryData(['funds'], { funds: [{ code: '900101' }] });

    function OverviewReader() {
      const overview = useOverview();
      return <div data-testid="has-model">{overview.data?.model ? 'yes' : 'no'}</div>;
    }

    await renderApp(
      <AuthGate>
        <OverviewReader />
      </AuthGate>,
      { client },
    );
    await vi.waitFor(() => expect(screen.getByTestId('has-model')).toHaveTextContent('yes'));
    expect(source.overview).toHaveBeenCalledTimes(1);

    source.me.mockResolvedValue({ username: 'alice', role: 'viewer', predictions: false });
    source.overview.mockResolvedValue({ as_of: '2026-12-09', model: null });
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['me'] });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    await vi.waitFor(() => expect(screen.getByTestId('has-model')).toHaveTextContent('no'));
    expect(source.overview).toHaveBeenCalledTimes(2);
    expect(client.getQueryData(['stocks'])).toBeUndefined();
    expect(client.getQueryData(['stock', 'RELIANCE'])).toBeUndefined();
    expect(client.getQueryData(['chat', 'sessions'])).toBeUndefined();
    // Unrelated caches stay intact when only predictions flipped.
    expect(client.getQueryData(['stock', 'RELIANCE', 'history'])).toBeDefined();
    expect(client.getQueryData(['funds'])).toBeDefined();

    // Flipping false -> true refetches overview so predictions return.
    source.me.mockResolvedValue({ username: 'alice', role: 'viewer', predictions: true });
    source.overview.mockResolvedValue({ as_of: '2026-12-09', model: { rows_total: 10 } });
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['me'] });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    await vi.waitFor(() => expect(screen.getByTestId('has-model')).toHaveTextContent('yes'));
    expect(source.overview).toHaveBeenCalledTimes(3);
  });

  it('clears all non-me caches and refetches active queries when role changes for the same user', async () => {
    source.me.mockResolvedValue({ username: 'alice', role: 'reader', predictions: true });
    source.overview.mockResolvedValue({ as_of: '2026-12-09', model: { rows_total: 10 } });
    const client = createTestClient();
    client.setQueryData(['tracking', 'requests'], [{ symbol: 'TCS' }]);
    client.setQueryData(['funds'], { funds: [{ code: '900101' }] });
    client.setQueryData(['stock', 'RELIANCE', 'history'], { symbol: 'RELIANCE', bars: [] });

    function OverviewReader() {
      const overview = useOverview();
      return <div data-testid="has-model">{overview.data?.model ? 'yes' : 'no'}</div>;
    }

    await renderApp(
      <AuthGate>
        <OverviewReader />
      </AuthGate>,
      { client },
    );
    await vi.waitFor(() => expect(screen.getByTestId('has-model')).toHaveTextContent('yes'));

    source.me.mockResolvedValue({ username: 'alice', role: 'viewer', predictions: true });
    source.overview.mockResolvedValue({ as_of: '2026-12-09', model: { rows_total: 5 } });
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['me'] });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    await vi.waitFor(() => expect(source.overview).toHaveBeenCalledTimes(2));
    expect(client.getQueryData(['tracking', 'requests'])).toBeUndefined();
    expect(client.getQueryData(['funds'])).toBeUndefined();
    expect(client.getQueryData(['stock', 'RELIANCE', 'history'])).toBeUndefined();
  });

  it('does not log out the new account when Sign out gets 403/412 from a stale tab', async () => {
    const user = userEvent.setup();
    source.me
      .mockResolvedValueOnce({ username: 'alice', role: 'reader', predictions: true })
      .mockResolvedValue({ username: 'bob', role: 'writer', predictions: true });
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = urlOf(input);
      if (url === `${env.workspaceUrl}/ui/csrf`) {
        return new Response(JSON.stringify({ csrf_token: 'alice-csrf', username: 'alice' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === `${env.workspaceUrl}/ui/logout`) {
        return new Response(JSON.stringify({ detail: 'Account changed in another tab.' }), {
          status: 412,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await renderApp(<TopBar />);
    await user.click(screen.getByRole('button', { name: /alice/ }));
    const menu = screen.getByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));

    await vi.waitFor(() => expect(screen.getByRole('button', { name: /bob/ })).toBeInTheDocument());
  });
});
