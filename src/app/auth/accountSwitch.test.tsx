import { onlineManager } from '@tanstack/react-query';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { createHttpChatSource } from '../../data/chat/http';
import { AccountChangedError, AuthError } from '../../data/errors';
import { createHttpSource, EXPECTED_USER_HEADER, UI_SESSION_SCOPE_HEADER } from '../../data/http';
import { useOverview } from '../../data/queries';
import { getActiveUiAccountId, getActiveUiUser, setActiveUiAccountId, setActiveUiUser, UI_AUTH_EVENT_KEY } from '../../data/session';
import { env } from '../../env';
import { savePendingDraft, takePendingDraft, PENDING_DRAFT_KEY, PENDING_DRAFT_OWNER_KEY } from '../../features/assistant/pendingDraft';
import { readLastPortfolioId, writeLastPortfolioId } from '../../features/portfolio/lastPortfolio';
import { createPrefsController } from '../../lib/prefs/controller';
import { createServerStore } from '../../lib/prefs/store';
import { createTestClient, renderApp } from '../../test/harness';
import { urlOf } from '../../test/urlOf';
import { TopBar } from '../layout/TopBar';
import { usePalette } from '../palette/PaletteContext';
import { AuthGate } from './AuthGate';

const source = vi.hoisted(() => ({ me: vi.fn(), overview: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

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
    setActiveUiAccountId('acc-1');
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
    expect(trackingHeaders.get('X-FinAiMine-Expected-Account')).toBe('acc-1');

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

  it('gives a draft only to the account that wrote it, not to a new account of the same name', () => {
    savePendingDraft({ sessionId: null, text: 'Old alice question', context: null }, 'alice', 'acc-1');
    expect(takePendingDraft(undefined, 'alice', 'in', 'acc-2')).toBeNull();
    expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).toBeNull();

    savePendingDraft({ sessionId: null, text: 'My question', context: null }, 'alice', 'acc-1');
    expect(takePendingDraft(undefined, 'alice', 'in', 'acc-1')?.text).toBe('My question');
    // Written before drafts had an account id.
    savePendingDraft({ sessionId: null, text: 'Older draft', context: null }, 'alice');
    expect(takePendingDraft(undefined, 'alice', 'in', 'acc-1')?.text).toBe('Older draft');
  });

  it('forgets everything and closes the search when the session ends, though the last user is still cached', async () => {
    source.me.mockResolvedValue({ username: 'alice', account_id: 'acc-1', role: 'writer', predictions: true, us_access: true });
    const client = createTestClient();
    function OpenSearch() {
      const { open } = usePalette();
      return (
        <button type="button" onClick={() => open()}>
          Open search
        </button>
      );
    }
    await renderApp(
      <AuthGate>
        <OpenSearch />
      </AuthGate>,
      { client },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open search' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    client.setQueryData(['us', 'watchlist-marker'], { symbol: 'AAPL' });
    writeLastPortfolioId('alice', 'acc-1', 'p2');

    source.me.mockRejectedValue(new AuthError());
    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(client.getQueryData(['us', 'watchlist-marker'])).toBeUndefined();
    expect(getActiveUiUser()).toBeNull();
    // Not a sign-out: the same account finds its chosen portfolio again.
    expect(readLastPortfolioId('alice', 'acc-1')).toBe('p2');
  });

  it('re-checks /api/me on cross-tab storage event, clears stale caches, and remounts shell for new user', async () => {
    source.me.mockResolvedValue({ username: 'alice', role: 'reader', predictions: true });
    const client = createTestClient();
    client.setQueryData(['in', 'tracking', 'requests'], [{ symbol: 'ALICE.NS' }]);
    client.setQueryData(['in', 'chat', 'sessions'], { pages: [{ sessions: [{ id: 'a1' }], next_cursor: null }], pageParams: [undefined] });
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
    client.getMutationCache().build(client, {
      mutationKey: ['match'],
      mutationFn: async () => ({ secret: 'alice-only' }),
    });
    expect(client.getMutationCache().getAll().length).toBeGreaterThan(0);

    source.me.mockResolvedValue({ username: 'bob', role: 'writer', predictions: true });
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: UI_AUTH_EVENT_KEY, newValue: String(Date.now()) }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    await vi.waitFor(() => expect(getActiveUiUser()).toBe('bob'));
    expect(mountCount).toBeGreaterThan(initialMounts);
    expect(client.getQueryData(['in', 'tracking', 'requests'])).toBeUndefined();
    expect(client.getQueryData(['in', 'chat', 'sessions'])).toBeUndefined();
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).toBeNull();
  });

  it('treats the same username with a new account_id as a full account switch', async () => {
    source.me.mockResolvedValue({ username: 'alice', account_id: 'acc-1', role: 'reader', predictions: true });
    const client = createTestClient();
    client.setQueryData(['portfolios', 'acc-1'], { portfolios: [{ id: 'p1', name: 'Old' }] });
    writeLastPortfolioId('alice', 'acc-1', 'p1');
    savePendingDraft({ sessionId: null, text: 'Old alice draft', context: null }, 'alice');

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
    await vi.waitFor(() => expect(getActiveUiAccountId()).toBe('acc-1'));
    const initialMounts = mountCount;
    client.getMutationCache().build(client, { mutationKey: ['save'], mutationFn: async () => 'old' });

    source.me.mockResolvedValue({ username: 'alice', account_id: 'acc-2', role: 'reader', predictions: true });
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['me'] });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    await vi.waitFor(() => expect(getActiveUiAccountId()).toBe('acc-2'));
    expect(mountCount).toBeGreaterThan(initialMounts);
    expect(client.getQueryData(['portfolios', 'acc-1'])).toBeUndefined();
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    expect(window.sessionStorage.getItem(PENDING_DRAFT_KEY)).toBeNull();
    expect(readLastPortfolioId('alice', 'acc-1')).toBeNull();
  });

  it('clears remembered portfolio ids on sign-out', async () => {
    const user = userEvent.setup();
    source.me.mockResolvedValue({ username: 'alice', account_id: 'acc-1', role: 'reader', predictions: true });
    writeLastPortfolioId('alice', 'acc-1', 'p1');
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = urlOf(input);
      if (url === `${env.workspaceUrl}/ui/csrf`) {
        return new Response(JSON.stringify({ csrf_token: 'alice-csrf', username: 'alice' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === `${env.workspaceUrl}/ui/logout`) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await renderApp(<TopBar />);
    await user.click(screen.getByRole('button', { name: /alice/ }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Sign out' }));
    await vi.waitFor(() => expect(readLastPortfolioId('alice', 'acc-1')).toBeNull());
  });

  it('masks content and dismisses toasts on pending switch, restores same-account draft when confirmed, and clears on switch', async () => {
    const dismissSpy = vi.spyOn(toast, 'dismiss');
    let resolveMe!: (value: unknown) => void;
    source.me.mockResolvedValue({ username: 'alice', account_id: 'acc-1', role: 'reader', predictions: true });
    const client = createTestClient();

    await renderApp(
      <AuthGate>
        <input aria-label="Draft" defaultValue="Keep me" />
      </AuthGate>,
      { client },
    );
    expect(await screen.findByLabelText('Draft')).toHaveValue('Keep me');

    // Broadcast a pending switch from a sibling tab.
    source.me.mockImplementation(() => new Promise((resolve) => { resolveMe = resolve; }));
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: UI_AUTH_EVENT_KEY, newValue: `pending:${Date.now()}` }));
    });
    expect(document.documentElement.dataset.authMasked).toBe('true');
    expect(document.getElementById('root') ?? document.body.firstElementChild).toHaveAttribute('inert');
    expect(dismissSpy).toHaveBeenCalled();

    // Confirm same account from sibling tab: mask lifts and open draft remains intact.
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: UI_AUTH_EVENT_KEY, newValue: `changed:${Date.now()}:sibling` }));
    });
    await act(async () => {
      resolveMe({ username: 'alice', account_id: 'acc-1', role: 'reader', predictions: true });
    });
    await vi.waitFor(() => expect(document.documentElement.dataset.authMasked).toBeUndefined());
    expect(screen.getByLabelText('Draft')).toHaveValue('Keep me');
    dismissSpy.mockRestore();
  });

  it('stays masked and asks again when nobody could be confirmed after a pending switch', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      source.me.mockResolvedValue({ username: 'alice', account_id: 'acc-1', role: 'reader', predictions: true });
      const client = createTestClient();
      await renderApp(
        <AuthGate>
          <div>Alice private data</div>
        </AuthGate>,
        { client },
      );
      await vi.waitFor(() => expect(screen.getByText('Alice private data')).toBeInTheDocument());

      source.me.mockRejectedValue(new Error('Data is unreachable'));
      await act(async () => {
        window.dispatchEvent(new StorageEvent('storage', { key: UI_AUTH_EVENT_KEY, newValue: `pending:${Date.now()}` }));
        window.dispatchEvent(new Event('focus'));
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
      expect(client.getQueryState(['me'])?.status).toBe('error');
      expect(document.documentElement.dataset.authMasked).toBe('true');

      source.me.mockResolvedValue({ username: 'bob', account_id: 'acc-2', role: 'reader', predictions: true });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      await vi.waitFor(() => expect(document.documentElement.dataset.authMasked).toBeUndefined());
      expect(client.getQueryData<{ username: string }>(['me'])?.username).toBe('bob');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps confirmed content visible even during a slow ordinary focus check', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let resolveMe!: (value: unknown) => void;
      source.me.mockResolvedValue({ username: 'alice', account_id: 'acc-1', role: 'reader', predictions: true });
      const client = createTestClient();

      await renderApp(
        <AuthGate>
          <div>Alice private data</div>
        </AuthGate>,
        { client },
      );
      await vi.waitFor(() => expect(screen.getByText('Alice private data')).toBeInTheDocument());

      source.me.mockImplementation(() => new Promise((resolve) => { resolveMe = resolve; }));
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });
      await act(async () => {
        vi.advanceTimersByTime(800);
      });
      expect(document.documentElement.dataset.authMasked).toBeUndefined();

      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      expect(document.documentElement.dataset.authMasked).toBeUndefined();

      await act(async () => {
        resolveMe({ username: 'alice', account_id: 'acc-1', role: 'reader', predictions: true });
      });
      await vi.waitFor(() => expect(document.documentElement.dataset.authMasked).toBeUndefined());
      expect(screen.getByText('Alice private data')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears inactive prediction caches and refetches active overview when predictions flips for the same user', async () => {
    source.me.mockResolvedValue({ username: 'alice', role: 'viewer', predictions: true });
    source.overview.mockResolvedValue({ as_of: '2026-12-09', model: { rows_total: 10 } });
    const client = createTestClient();
    client.setQueryData(['in', 'stocks'], { as_of: '2026-12-09', stocks: [{ symbol: 'RELIANCE', model: { predicted_return_pct: 1.2 } }] });
    client.setQueryData(['in', 'stock', 'RELIANCE'], { symbol: 'RELIANCE', model: { predicted_return_pct: 1.2 } });
    client.setQueryData(['in', 'stock', 'RELIANCE', 'history'], { symbol: 'RELIANCE', bars: [] });
    client.setQueryData(['in', 'chat', 'sessions'], { pages: [{ sessions: [{ id: 'c1' }], next_cursor: null }], pageParams: [undefined] });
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
    expect(client.getQueryData(['in', 'stocks'])).toBeUndefined();
    expect(client.getQueryData(['in', 'stock', 'RELIANCE'])).toBeUndefined();
    expect(client.getQueryData(['in', 'chat', 'sessions'])).toBeUndefined();
    // Unrelated caches stay intact when only predictions flipped.
    expect(client.getQueryData(['in', 'stock', 'RELIANCE', 'history'])).toBeDefined();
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
    client.setQueryData(['in', 'tracking', 'requests'], [{ symbol: 'TCS' }]);
    client.setQueryData(['funds'], { funds: [{ code: '900101' }] });
    client.setQueryData(['in', 'stock', 'RELIANCE', 'history'], { symbol: 'RELIANCE', bars: [] });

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
    expect(client.getQueryData(['in', 'tracking', 'requests'])).toBeUndefined();
    expect(client.getQueryData(['funds'])).toBeUndefined();
    expect(client.getQueryData(['in', 'stock', 'RELIANCE', 'history'])).toBeUndefined();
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

it('R2 keeps a restored page masked when verification fails with a cached identity', async () => {
  source.me.mockResolvedValue({ username: 'alice', role: 'writer', us_access: true });
  const { client } = await renderApp(<AuthGate>private</AuthGate>);
  source.me.mockRejectedValue(new Error('offline'));
  await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
  expect(client.getQueryState(['me'])?.status).toBe('error');
  expect(document.documentElement.dataset.authMasked).toBe('true');
});

it('R3 rejects an older focus check and waits for the paused switch check to reconnect', async () => {
  const me = { username: 'alice', role: 'writer', us_access: true };
  source.me.mockResolvedValue(me);
  await renderApp(<AuthGate>private</AuthGate>);
  let finish!: () => void;
  source.me.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(me); }));
  const announce = (kind: string) => window.dispatchEvent(new StorageEvent('storage', { key: UI_AUTH_EVENT_KEY, newValue: kind + ':1' }));
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  await act(async () => { announce('pending'); finish(); });
  expect.soft(document.documentElement.dataset.authMasked).toBe('true');
  try {
    onlineManager.setOnline(false);
    await act(async () => { announce('pending'); announce('changed'); });
    expect(document.documentElement.dataset.authMasked).toBe('true');
  } finally {
    await act(async () => { onlineManager.setOnline(true); });
  }
  await vi.waitFor(() => expect(document.documentElement.dataset.authMasked).toBeUndefined());
});
