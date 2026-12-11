import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnavailableError } from '../../data/errors';
import { env } from '../../env';
import { createPrefsController, type PrefsController } from '../../lib/prefs/controller';
import type { PrefsStore } from '../../lib/prefs/store';
import { renderApp, setWidth } from '../../test/harness';
import { TopBar } from './TopBar';

const source = vi.hoisted(() => ({ me: vi.fn(), overview: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source }));

const emptyStore: PrefsStore = {
  get: async () => ({ value: null, version: 0 }),
  put: async (_key, _value, version) => version + 1,
};

const ME = { username: 'alex', role: 'admin' };
const prefs = (c: PrefsController) => c.snapshot('prefs').value;

let controller: PrefsController | null = null;

async function mount(width = 1500, options: { palette?: { open: () => void }; controller?: PrefsController } = {}) {
  setWidth(width);
  controller = options.controller ?? createPrefsController(emptyStore);
  return renderApp(<TopBar />, { controller, palette: options.palette });
}

beforeEach(() => {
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
    expect(button).toHaveAttribute('aria-keyshortcuts', 'Control+K');
    expect(button).toHaveTextContent('Ctrl K');
    await user.click(button);
    expect(open).toHaveBeenCalledTimes(1);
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
  it('normal: the NSE close date', async () => {
    await mount();
    expect(screen.getByRole('status')).toHaveTextContent('NSE close \u00b7 Wed 9 Dec');
    expect(screen.getByRole('status')).toHaveAttribute('data-state', 'fresh');
  });

  it('stale: names the data date and says the update has not run, with a tooltip about holidays', async () => {
    const user = userEvent.setup();
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z')); // Fri: Thursday has no data
    await mount();
    const pill = screen.getByRole('status');
    expect(pill).toHaveTextContent("Data from Wed 9 Dec \u00b7 update hasn't run");
    expect(pill).toHaveAttribute('data-state', 'stale');

    await user.hover(pill);
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent(/NSE holidays/);
    expect(tip).toHaveTextContent(/a day early/);
  });

  it('is stale by the IST date, not the UTC one', async () => {
    // 19:00 UTC on Thu 10 Dec is already Fri 11 Dec in India.
    vi.setSystemTime(new Date('2026-12-10T19:00:00Z'));
    await mount();
    expect(screen.getByRole('status')).toHaveAttribute('data-state', 'stale');
  });

  it('loading: a quiet placeholder', async () => {
    source.overview.mockReturnValue(new Promise(() => undefined));
    await mount();
    expect(screen.getByRole('status')).toHaveTextContent('Checking data date\u2026');
    expect(screen.getByRole('status')).toHaveAttribute('data-state', 'loading');
  });

  it('error: the date is unknown, never hidden', async () => {
    source.overview.mockRejectedValue(new UnavailableError());
    await mount();
    expect(screen.getByRole('status')).toHaveTextContent('Data date unknown');
    expect(screen.getByRole('status')).toHaveAttribute('data-state', 'unknown');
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
    expect(screen.getByRole('status')).toHaveAttribute('data-state', 'fresh');

    await act(async () => {
      vi.setSystemTime(new Date('2026-12-10T18:45:00Z')); // Fri 00:15 IST
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.getByRole('status')).toHaveAttribute('data-state', 'stale');
  });
});

describe('TopBar user menu', () => {
  const open = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: /alex/ }));
    return screen.getByRole('menu');
  };

  it('shows name and role, and the five actions', async () => {
    const user = userEvent.setup();
    await mount();
    const menu = await open(user);
    expect(within(menu).getByText('alex \u00b7 admin')).toBeInTheDocument();
    for (const name of ['Open Data workspace', 'Reset layout', 'Account', 'Sign out']) {
      expect(within(menu).getByRole('menuitem', { name })).toBeInTheDocument();
    }
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Show explanations' })).toBeInTheDocument();
  });

  it('Open Data workspace and Account open the workspace in a new tab', async () => {
    const user = userEvent.setup();
    await mount();
    const menu = await open(user);
    const workspace = within(menu).getByRole('menuitem', { name: 'Open Data workspace' });
    expect(workspace).toHaveAttribute('href', env.workspaceUrl);
    expect(workspace).toHaveAttribute('target', '_blank');
    expect(workspace).toHaveAttribute('rel', 'noopener');
    const account = within(menu).getByRole('menuitem', { name: 'Account' });
    expect(account).toHaveAttribute('href', `${env.workspaceUrl}/account`);
    expect(account).toHaveAttribute('target', '_blank');
    expect(account).toHaveAttribute('rel', 'noopener');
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

  it('Reset layout writes "auto" to every band of sidebar and dock, and nothing else', async () => {
    const user = userEvent.setup();
    const seeded = createPrefsController(emptyStore);
    seeded.update('prefs', (p) => ({
      ...p,
      explanations: false,
      sidebar: { wide: 'rail', desktop: 'expanded', compact: 'rail', mobile: 'auto' },
      dock: { wide: 'closed', desktop: 'open', compact: 'open', mobile: 'closed' },
    }));
    await mount(1500, { controller: seeded });
    const menu = await open(user);
    await user.click(within(menu).getByRole('menuitem', { name: 'Reset layout' }));
    const all = { wide: 'auto', desktop: 'auto', compact: 'auto', mobile: 'auto' };
    expect(prefs(seeded).sidebar).toEqual(all);
    expect(prefs(seeded).dock).toEqual(all);
    expect(prefs(seeded).explanations).toBe(false);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  describe('Sign out', () => {
    const assign = vi.fn();
    beforeEach(() => {
      assign.mockReset();
      vi.stubGlobal('location', { ...window.location, assign });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('waits for pending saves, then opens the workspace account page in this tab', async () => {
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
      await user.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));
      expect(spy.flushAll).toHaveBeenCalledTimes(1);
      expect(assign).not.toHaveBeenCalled();

      await act(async () => finish());
      expect(assign).toHaveBeenCalledTimes(1);
      expect(assign).toHaveBeenCalledWith(`${env.workspaceUrl}/account`);
      expect(order).toEqual(['flush started', 'flush done', 'navigated']);
      real.dispose();
    });

    it('still leaves when there is no saved state to wait for', async () => {
      const user = userEvent.setup();
      await mount(1500, { controller: undefined });
      const menu = await open(user);
      await user.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));
      expect(assign).toHaveBeenCalledWith(`${env.workspaceUrl}/account`);
    });
  });
});

describe('TopBar on mobile', () => {
  it('has the wordmark, an icon-only search, the short date and the user initial', async () => {
    const open = vi.fn();
    const user = userEvent.setup();
    await mount(390, { palette: { open } });
    expect(screen.getByRole('link', { name: 'FINAIMINE' })).toBeInTheDocument();

    const search = screen.getByRole('button', { name: 'Search' });
    expect(search).toHaveAttribute('aria-keyshortcuts', 'Control+K');
    expect(screen.queryByText('Ctrl K')).toBeNull();
    await user.click(search);
    expect(open).toHaveBeenCalledTimes(1);

    expect(screen.getByRole('status')).toHaveTextContent(/^9 Dec$/);

    const menuButton = screen.getByRole('button', { name: 'User menu, alex' });
    expect(menuButton).toHaveTextContent(/^A$/);
    await user.click(menuButton);
    expect(screen.getByRole('menu')).toHaveTextContent('alex \u00b7 admin');
  });

  it('keeps a stale date visible and explained, in short form', async () => {
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'));
    await mount(390);
    const pill = screen.getByRole('status');
    expect(pill).toHaveAttribute('data-state', 'stale');
    expect(pill).toHaveTextContent(/^9 Dec$/);
    expect(pill).toHaveAccessibleName("Data from Wed 9 Dec \u00b7 update hasn't run");
  });

  it('says the date is unknown in a few words', async () => {
    source.overview.mockResolvedValue({ as_of: null });
    await mount(390);
    expect(screen.getByRole('status')).toHaveTextContent('Date unknown');
  });
});
