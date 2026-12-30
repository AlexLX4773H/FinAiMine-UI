import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnavailableError } from '../../data/errors';
import { createPrefsController, type PrefsController } from '../../lib/prefs/controller';
import type { PrefsStore } from '../../lib/prefs/store';
import { renderApp, setWidth } from '../../test/harness';
import { urlOf } from '../../test/urlOf';
import { TopBar } from './TopBar';

const source = vi.hoisted(() => ({ me: vi.fn(), overview: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const env = vi.hoisted(() => ({
  dataUrl: 'http://localhost:8090',
  aiUrl: 'http://localhost:8000',
  apiUrl: 'http://localhost:8000',
  workspaceUrl: 'http://localhost:8090',
  dataHealthUrl: 'http://localhost:8090/api/health',
  aiHealthUrl: 'http://localhost:8000/api/health',
  dataMode: 'api' as 'api' | 'sample',
}));
vi.mock('../../env', () => ({ env }));

const emptyStore: PrefsStore = {
  get: async () => ({ value: null, version: 0 }),
  put: async (_key, _value, version) => version + 1,
};

const ME = { username: 'alex', role: 'admin', predictions: true };
const prefs = (c: PrefsController) => c.snapshot('prefs').value;

let controller: PrefsController | null = null;

async function mount(width = 1500, options: { palette?: { open: () => void }; controller?: PrefsController } = {}) {
  setWidth(width);
  controller = options.controller ?? createPrefsController(emptyStore);
  return renderApp(<TopBar />, { controller, palette: options.palette });
}

beforeEach(() => {
  env.dataMode = 'api';
  source.me.mockReset().mockResolvedValue(ME);
  source.overview.mockReset().mockResolvedValue({ as_of: '2026-12-09' });
  // Thu 10 Dec 2026, evening in India: one session after the data, nothing missed.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  controller?.dispose();
  controller = null;
});

describe('TopBar search', () => {
  it('has a search button with the Ctrl K hint and aria-keyshortcuts', async () => {
    const open = vi.fn();
    const user = userEvent.setup();
    await mount(1500, { palette: { open } });
    const button = screen.getByRole('button', { name: /^Search stocks & funds/ });
    expect(button).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K');
    expect(button).toHaveTextContent('Ctrl K');
    await user.click(button);
    expect(open).toHaveBeenCalledTimes(1);
    // Search for anything, not the watchlist's add mode (and never the click event, which is not a mode).
    expect(open).toHaveBeenCalledWith('go');
  });

  it('Ctrl K opens search from anywhere, including a text field', async () => {
    const open = vi.fn();
    const user = userEvent.setup();
    await mount(1500, { palette: { open } });
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    await user.keyboard('{Control>}k{/Control}');
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('go');
    field.remove();
  });

  it('/ opens search, but not while typing in a field', async () => {
    const open = vi.fn();
    const user = userEvent.setup();
    await mount(1500, { palette: { open } });
    await user.keyboard('/');
    expect(open).toHaveBeenCalledTimes(1);

    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    await user.keyboard('/');
    expect(open).toHaveBeenCalledTimes(1);
    expect(field).toHaveValue('/');
    field.remove();
  });
});

describe('TopBar freshness pill', () => {
  it('picks up a new market session while the tab stays open', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    await mount();
    source.overview.mockResolvedValue({ as_of: '2026-12-10' });
    await act(async () => vi.advanceTimersByTimeAsync(300_000).then(() => undefined));
    expect(source.overview).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(/Thu 10 Dec/)).toBeInTheDocument();
  });

  it('normal: the NSE close date', async () => {
    await mount();
    expect(screen.getByRole('status')).toHaveTextContent('NSE close \u00b7 Wed 9 Dec');
    expect(screen.getByRole('status')).toHaveAttribute('data-freshness', 'fresh');
  });

  it('is never stale in sample mode, however late the clock', async () => {
    env.dataMode = 'sample';
    vi.setSystemTime(new Date('2027-03-01T12:00:00Z'));
    await mount();
    expect(screen.getByRole('status')).toHaveTextContent('NSE close \u00b7 Wed 9 Dec');
    expect(screen.getByRole('status')).toHaveAttribute('data-freshness', 'fresh');
  });

  it('is still stale against the real API on the same late date', async () => {
    vi.setSystemTime(new Date('2027-03-01T12:00:00Z'));
    await mount();
    expect(screen.getByRole('status')).toHaveAttribute('data-freshness', 'stale');
  });

  it('stale: names the data date and says the update has not run, with a tooltip about holidays', async () => {
    const user = userEvent.setup();
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z')); // Fri: Thursday has no data
    await mount();
    const pill = screen.getByRole('status');
    expect(pill).toHaveTextContent("Data from Wed 9 Dec \u00b7 update hasn't run");
    expect(pill).toHaveAttribute('data-freshness', 'stale');

    await user.hover(pill);
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent(/NSE holidays/);
    expect(tip).toHaveTextContent(/a day early/);
  });

  it('is stale by the IST date, not the UTC one', async () => {
    // 19:00 UTC on Thu 10 Dec is already Fri 11 Dec in India.
    vi.setSystemTime(new Date('2026-12-10T19:00:00Z'));
    await mount();
    expect(screen.getByRole('status')).toHaveAttribute('data-freshness', 'stale');
  });

  it('loading: a quiet placeholder', async () => {
    source.overview.mockReturnValue(new Promise(() => undefined));
    await mount();
    expect(screen.getByRole('status')).toHaveTextContent('Checking data date\u2026');
    expect(screen.getByRole('status')).toHaveAttribute('data-freshness', 'loading');
  });

  it('error: the date is unknown, never hidden', async () => {
    source.overview.mockRejectedValue(new UnavailableError());
    await mount();
    expect(screen.getByRole('status')).toHaveTextContent('Data date unknown');
    expect(screen.getByRole('status')).toHaveAttribute('data-freshness', 'unknown');
  });

  it('a null as_of is also unknown', async () => {
    source.overview.mockResolvedValue({ as_of: null });
    await mount();
    expect(screen.getByRole('status')).toHaveTextContent('Data date unknown');
  });

  it('an as_of that is not a date is unknown too', async () => {
    source.overview.mockResolvedValue({ as_of: 'yesterday' });
    await mount();
    expect(screen.getByRole('status')).toHaveTextContent('Data date unknown');
  });

  it('moves to the next day on its own when the page stays open past midnight in India', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-10T18:00:00Z')); // Thu 23:30 IST
    await mount();
    expect(screen.getByRole('status')).toHaveAttribute('data-freshness', 'fresh');

    await act(async () => {
      vi.setSystemTime(new Date('2026-12-10T18:45:00Z')); // Fri 00:15 IST
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.getByRole('status')).toHaveAttribute('data-freshness', 'stale');
  });
});

describe('TopBar user menu', () => {
  const open = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: /alex/ }));
    return screen.getByRole('menu');
  };

  it('shows name and role, and the six actions including Switch account', async () => {
    const user = userEvent.setup();
    await mount();
    const menu = await open(user);
    expect(within(menu).getByText('alex \u00b7 admin')).toBeInTheDocument();
    for (const name of ['Open Data workspace', 'Reset layout', 'Account', 'Switch account', 'Sign out']) {
      expect(within(menu).getByRole('menuitem', { name })).toBeInTheDocument();
    }
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Show explanations' })).toBeInTheDocument();
  });

  it('hides Open Data workspace and keeps Account -> /profile for a viewer without leaving empty or doubled separators', async () => {
    const user = userEvent.setup();
    source.me.mockReset().mockResolvedValue({ username: 'guest', role: 'viewer', predictions: false, workspace_url: null });
    await mount();
    await user.click(screen.getByRole('button', { name: /guest/ }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('guest \u00b7 viewer')).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', { name: 'Open Data workspace' })).not.toBeInTheDocument();
    const account = within(menu).getByRole('menuitem', { name: 'Account' });
    expect(account).toHaveAttribute('href', '/profile');
    expect(account).not.toHaveAttribute('target');
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Show explanations' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Reset layout' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Switch account' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument();

    const kinds = Array.from(menu.children).map((el) => el.getAttribute('role') ?? 'label');
    expect(kinds).toEqual(['label', 'separator', 'menuitemcheckbox', 'menuitem', 'separator', 'menuitem', 'menuitem', 'menuitem']);
  });

  it('hides Open Data workspace when server sends workspace_url: null for a reader while keeping Account', async () => {
    const user = userEvent.setup();
    source.me.mockReset().mockResolvedValue({ username: 'sam', role: 'reader', predictions: true, workspace_url: null });
    await mount();
    await user.click(screen.getByRole('button', { name: /sam/ }));
    const menu = screen.getByRole('menu');
    expect(within(menu).queryByRole('menuitem', { name: 'Open Data workspace' })).not.toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Account' })).toHaveAttribute('href', '/profile');
  });

  it('uses explicit validated HTTPS workspace_url for a contributor on the public dashboard', async () => {
    const user = userEvent.setup();
    source.me.mockReset().mockResolvedValue({
      username: 'pat',
      role: 'contributor',
      predictions: true,
      workspace_url: 'https://data.example.com/',
    });
    await mount();
    await user.click(screen.getByRole('button', { name: /pat/ }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Open Data workspace' })).toHaveAttribute(
      'href',
      'https://data.example.com/',
    );
    expect(within(menu).getByRole('menuitem', { name: 'Account' })).toHaveAttribute('href', '/profile');
  });

  it('keeps Open Data workspace and Account for a legacy reader without workspace_url', async () => {
    const user = userEvent.setup();
    source.me.mockReset().mockResolvedValue({ username: 'sam', role: 'reader', predictions: true });
    await mount();
    await user.click(screen.getByRole('button', { name: /sam/ }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('sam \u00b7 reader')).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Open Data workspace' })).toHaveAttribute('href', `${env.workspaceUrl}/`);
    expect(within(menu).getByRole('menuitem', { name: 'Account' })).toHaveAttribute('href', '/profile');
  });

  it('hides UserMenu while /api/me is loading and keeps the workspace links if a later refetch fails', async () => {
    const user = userEvent.setup();
    source.me.mockReset().mockReturnValue(new Promise(() => undefined));
    const pending = await mount();
    expect(screen.queryByRole('button', { name: /^User menu,/ })).not.toBeInTheDocument();
    pending.unmount();

    source.me.mockReset().mockResolvedValueOnce(ME).mockRejectedValueOnce(new UnavailableError());
    const { client } = await mount();
    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
    });
    const menu = await open(user);
    expect(within(menu).getByRole('menuitem', { name: 'Open Data workspace' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Account' })).toBeInTheDocument();
  });

  it('opens from the keyboard, and Esc closes it with focus back on the trigger', async () => {
    const user = userEvent.setup();
    await mount();
    const trigger = screen.getByRole('button', { name: /alex/ });
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Open Data workspace' })).toHaveFocus();
    expect(screen.getByRole('link', { name: 'FINAIMINE' }).closest('[aria-hidden="true"]')).toBeNull();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('Open Data workspace opens the resolved root in a new tab and Account routes to /profile', async () => {
    const user = userEvent.setup();
    await mount();
    const menu = await open(user);
    const workspace = within(menu).getByRole('menuitem', { name: 'Open Data workspace' });
    expect(workspace).toHaveAttribute('href', `${env.workspaceUrl}/`);
    expect(workspace).toHaveAttribute('target', '_blank');
    expect(workspace).toHaveAttribute('rel', 'noopener');
    const account = within(menu).getByRole('menuitem', { name: 'Account' });
    expect(account).toHaveAttribute('href', '/profile');
    expect(account).not.toHaveAttribute('target');
  });

  it('Show explanations is bound to prefs.explanations', async () => {
    const user = userEvent.setup();
    const c = await mount().then(() => controller as PrefsController);
    const menu = await open(user);
    const item = within(menu).getByRole('menuitemcheckbox', { name: 'Show explanations' });
    expect(item).toHaveAttribute('aria-checked', 'true');
    await user.click(item);
    expect(prefs(c).explanations).toBe(false);
    expect(screen.getByRole('menuitemcheckbox', { name: 'Show explanations' })).toHaveAttribute('aria-checked', 'false');
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Show explanations' }));
    expect(prefs(c).explanations).toBe(true);
  });

  it('Reset layout writes "auto" to every band of sidebar and dock, clears custom widths, and nothing else', async () => {
    const user = userEvent.setup();
    const seeded = createPrefsController(emptyStore);
    seeded.update('prefs', (p) => ({
      ...p,
      explanations: false,
      sidebar: { wide: 'rail', desktop: 'expanded', compact: 'rail', mobile: 'auto' },
      dock: { wide: 'closed', desktop: 'open', compact: 'open', mobile: 'closed' },
      panelWidths: { sidebar: 300, dock: 500 },
    }));
    await mount(1500, { controller: seeded });
    const menu = await open(user);
    await user.click(within(menu).getByRole('menuitem', { name: 'Reset layout' }));
    const all = { wide: 'auto', desktop: 'auto', compact: 'auto', mobile: 'auto' };
    expect(prefs(seeded).sidebar).toEqual(all);
    expect(prefs(seeded).dock).toEqual(all);
    expect(prefs(seeded).panelWidths).toBeUndefined();
    expect(prefs(seeded).explanations).toBe(false);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  describe('Switch account and Sign out', () => {
    const assign = vi.fn();
    let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
    beforeEach(() => {
      assign.mockReset();
      fetchMock = vi.fn<typeof fetch>(async (input, init) => {
        const url = urlOf(input);
        if (url === `${env.workspaceUrl}/ui/csrf`) {
          return new Response(JSON.stringify({ csrf_token: 'ui-csrf-1', username: 'alex' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === `${env.workspaceUrl}/ui/logout` && init?.method === 'POST') {
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('{}', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchMock);
      vi.stubGlobal('location', { ...window.location, href: 'http://localhost:5173/stocks/TCS', assign });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('Switch account flushes pending saves and opens /ui/login?switch=1 with next', async () => {
      const user = userEvent.setup();
      const order: string[] = [];
      let finish!: () => void;
      const gate = new Promise<void>((resolve) => (finish = resolve));
      const real = createPrefsController(emptyStore);
      const spy: PrefsController = {
        ...real,
        flushAll: vi.fn(async () => {
          order.push('flush started');
          await gate;
          order.push('flush done');
        }),
      };
      assign.mockImplementation(() => order.push('navigated'));
      await mount(1500, { controller: spy });

      const menu = await open(user);
      await user.click(within(menu).getByRole('menuitem', { name: 'Switch account' }));
      expect(spy.flushAll).toHaveBeenCalledTimes(1);
      expect(assign).not.toHaveBeenCalled();

      await act(async () => finish());
      expect(assign).toHaveBeenCalledTimes(1);
      expect(assign).toHaveBeenCalledWith(
        `${env.workspaceUrl}/ui/login?switch=1&next=${encodeURIComponent('http://localhost:5173/stocks/TCS')}`,
      );
      expect(order).toEqual(['flush started', 'flush done', 'navigated']);
      real.dispose();
    });

    it('Sign out waits for pending saves, posts to /ui/logout with UI CSRF and expected user, and does not leave for workspace /account', async () => {
      const user = userEvent.setup();
      const order: string[] = [];
      let finish!: () => void;
      const gate = new Promise<void>((resolve) => (finish = resolve));
      const real = createPrefsController(emptyStore);
      const spy: PrefsController = {
        ...real,
        flushAll: vi.fn(async () => {
          order.push('flush started');
          await gate;
          order.push('flush done');
        }),
      };
      await mount(1500, { controller: spy });

      const menu = await open(user);
      await user.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));
      expect(spy.flushAll).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls.some(([u]) => urlOf(u).endsWith('/ui/logout'))).toBe(false);

      await act(async () => finish());
      await vi.waitFor(() => {
        expect(fetchMock.mock.calls.some(([u]) => urlOf(u).endsWith('/ui/logout'))).toBe(true);
      });
      const logoutCall = fetchMock.mock.calls.find(([u]) => urlOf(u).endsWith('/ui/logout'))!;
      const headers = new Headers(logoutCall[1]?.headers);
      expect(logoutCall[1]?.method).toBe('POST');
      expect(logoutCall[1]?.credentials).toBe('include');
      expect(headers.get('X-CSRF-Token')).toBe('ui-csrf-1');
      expect(headers.get('X-FinAiMine-Session-Scope')).toBe('ui');
      expect(headers.get('X-FinAiMine-Expected-User')).toBe('alex');
      expect(headers.get('X-Requested-With')).toBe('FinAiMine');
      expect(assign).not.toHaveBeenCalled();
      real.dispose();
    });

    it('Sign out leaves after 2.5 seconds even if a save never finishes', async () => {
      const user = userEvent.setup({ delay: null });
      const real = createPrefsController(emptyStore);
      const stuck: PrefsController = { ...real, flushAll: () => new Promise<void>(() => undefined) };
      await mount(1500, { controller: stuck });
      const menu = await open(user);

      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2499);
      });
      expect(fetchMock.mock.calls.some(([u]) => urlOf(u).endsWith('/ui/logout'))).toBe(false);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      await vi.waitFor(() =>
        expect(fetchMock.mock.calls.some(([u]) => urlOf(u).endsWith('/ui/logout'))).toBe(true),
      );
      real.dispose();
    });

    it('Sign out proceeds when a save fails and keeps current session if /ui/logout fails', async () => {
      const user = userEvent.setup();
      fetchMock.mockImplementation(async (input) => {
        if (urlOf(input).endsWith('/ui/csrf')) {
          return new Response(JSON.stringify({ csrf_token: 'ui-csrf-1', username: 'alex' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('{}', { status: 503 });
      });
      const real = createPrefsController(emptyStore);
      const failing: PrefsController = { ...real, flushAll: () => Promise.reject(new Error('save failed')) };
      const { client } = await mount(1500, { controller: failing });
      const menu = await open(user);
      await user.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));
      await vi.waitFor(() =>
        expect(fetchMock.mock.calls.some(([u]) => urlOf(u).endsWith('/ui/logout'))).toBe(true),
      );
      // Session state in query cache stays signed in on a failed logout.
      expect(client.getQueryState(['me'])?.error).toBeNull();
      real.dispose();
    });

    it('Sign out still posts when there is no saved state to wait for', async () => {
      const user = userEvent.setup();
      await mount(1500, { controller: undefined });
      const menu = await open(user);
      await user.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));
      await vi.waitFor(() =>
        expect(fetchMock.mock.calls.some(([u]) => urlOf(u).endsWith('/ui/logout'))).toBe(true),
      );
      expect(assign).not.toHaveBeenCalled();
    });
  });
});

describe('TopBar on mobile', () => {
  const FRESH = 'NSE close \u00b7 Wed 9 Dec';
  const STALE = "Data from Wed 9 Dec \u00b7 update hasn't run";

  it('has the wordmark, an icon-only search, the short date and the user initial', async () => {
    const open = vi.fn();
    const user = userEvent.setup();
    await mount(390, { palette: { open } });
    expect(screen.getByRole('link', { name: 'FINAIMINE' })).toBeInTheDocument();

    const search = screen.getByRole('button', { name: 'Search' });
    expect(search).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K');
    expect(screen.queryByText('Ctrl K')).toBeNull();
    await user.click(search);
    expect(open).toHaveBeenCalledTimes(1);

    expect(screen.getByRole('button', { name: FRESH })).toHaveTextContent(/^9 Dec$/);

    const menuButton = screen.getByRole('button', { name: 'User menu, alex' });
    expect(menuButton).toHaveTextContent(/^A$/);
    await user.click(menuButton);
    expect(screen.getByRole('menu')).toHaveTextContent('alex \u00b7 admin');
  });

  it('marks a stale date in the text, not only in colour, and explains it on tap', async () => {
    const user = userEvent.setup();
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'));
    await mount(390);
    const pill = screen.getByRole('button', { name: STALE });
    expect(pill).toHaveAttribute('data-freshness', 'stale');
    expect(pill).toHaveTextContent(/^! 9 Dec$/);
    expect(pill).not.toHaveTextContent(/^9 Dec$/); // the fresh short text, which differs

    await user.click(pill);
    const popover = screen.getByRole('dialog');
    expect(popover).toHaveTextContent(STALE);
    expect(popover).toHaveTextContent(/NSE holidays/);
    expect(popover).toHaveTextContent(/a day early/);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(pill).toHaveFocus();
  });

  it('a fresh date explains itself on tap too', async () => {
    const user = userEvent.setup();
    await mount(390);
    await user.click(screen.getByRole('button', { name: FRESH }));
    expect(screen.getByRole('dialog')).toHaveTextContent('The latest trading session FinAiMine has data for is Wed 9 Dec 2026.');
  });

  it('says the date is unknown with a "?"', async () => {
    source.overview.mockResolvedValue({ as_of: null });
    await mount(390);
    expect(screen.getByRole('button', { name: 'Data date unknown' })).toHaveTextContent(/^Date \?$/);
  });

  it('hides the Reset widths button on mobile', async () => {
    await mount(390);
    expect(screen.queryByRole('button', { name: 'Reset widths' })).toBeNull();
  });
});

describe('TopBar Reset widths button', () => {
  it('stays visible and aria-disabled at standard widths, with an explanatory tooltip, saving nothing', async () => {
    const user = userEvent.setup();
    await mount(1500);
    const updateSpy = vi.spyOn(controller!, 'update');
    const button = screen.getByRole('button', { name: 'Reset widths' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();

    await user.hover(button);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Side bars are at their standard width');
    await user.click(button);
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('resets both custom widths in one save and keeps keyboard focus on the button', async () => {
    const user = userEvent.setup();
    const seeded = createPrefsController(emptyStore);
    seeded.update('prefs', (p) => ({ ...p, panelWidths: { sidebar: 300, dock: 450 } }));
    await mount(1500, { controller: seeded });
    const updateSpy = vi.spyOn(seeded, 'update');

    const button = screen.getByRole('button', { name: 'Reset widths' });
    expect(button).not.toHaveAttribute('aria-disabled');
    button.focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Reset both side bars to their standard width');

    await user.keyboard('{Enter}');
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(prefs(seeded).panelWidths).toBeUndefined();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    expect(button).toHaveFocus();
  });

  it('keeps the Reset widths accessible name at compact desktop widths (960px)', async () => {
    await mount(960);
    expect(screen.getByRole('button', { name: 'Reset widths' })).toBeInTheDocument();
  });
});
