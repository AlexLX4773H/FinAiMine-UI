import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrefsController, type PrefsController } from '../../lib/prefs/controller';
import type { PrefsStore } from '../../lib/prefs/store';
import { renderApp, setWidth } from '../../test/harness';
import { TopBar } from '../layout/TopBar';

const source = vi.hoisted(() => ({ me: vi.fn(), overview: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const emptyStore: PrefsStore = {
  get: async () => ({ value: null, version: 0 }),
  put: async (_key, _value, version) => version + 1,
};

let controller: PrefsController | null = null;

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <div data-testid="loc">{`${pathname}${search}`}</div>;
}

async function mountTopBar(width = 1440, path = '/') {
  setWidth(width);
  controller = createPrefsController(emptyStore);
  const view = await renderApp(
    <>
      <TopBar />
      <Routes>
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </>,
    { path, controller },
  );
  return { ...view, controller };
}

beforeEach(() => {
  window.sessionStorage.clear();
  source.me.mockReset().mockResolvedValue({ username: 'alex', role: 'writer', predictions: true, us_access: true });
  source.overview.mockReset().mockResolvedValue({ as_of: '2026-12-09' });
});

afterEach(() => {
  controller?.dispose();
  controller = null;
});

describe('CountryMenu in TopBar', () => {
  it('places the dropdown right after search in tab order, opens with Enter, and names the current country', async () => {
    const user = userEvent.setup();
    await mountTopBar(1440, '/');

    const search = screen.getByRole('button', { name: /^Search stocks/ });
    const trigger = screen.getByRole('button', { name: 'Country, India' });
    expect(trigger).toHaveTextContent('India');

    search.focus();
    await user.tab();
    expect(trigger).toHaveFocus();

    await user.keyboard('{Enter}');
    const menu = screen.getByRole('menu');
    const india = within(menu).getByRole('menuitemradio', { name: 'India' });
    const us = within(menu).getByRole('menuitemradio', { name: 'United States' });
    expect(india).toHaveAttribute('aria-checked', 'true');
    expect(us).toHaveAttribute('aria-checked', 'false');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('shows IN or US on mobile', async () => {
    await mountTopBar(375, '/');
    const trigger = screen.getByRole('button', { name: 'Country, IN, India' });
    expect(trigger).toHaveTextContent(/^IN$/);

    controller?.dispose();
    controller = null;
    await mountTopBar(375, '/us/stocks');
    const usTriggers = screen.getAllByRole('button', { name: 'Country, US, United States' });
    expect(usTriggers[usTriggers.length - 1]).toHaveTextContent(/^US$/);
  });

  it('switches route, saves country preference, and does nothing when choosing the current country', async () => {
    const user = userEvent.setup();
    const { controller: c } = await mountTopBar(1440, '/stocks/TCS');
    const updateSpy = vi.spyOn(c, 'update');

    await user.click(screen.getByRole('button', { name: /Country.*India/ }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: 'India' }));
    expect(screen.getByTestId('loc')).toHaveTextContent('/stocks/TCS');
    expect(updateSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Country.*India/ }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: 'United States' }));
    expect(screen.getByTestId('loc')).toHaveTextContent('/us/stocks');
    expect(c.snapshot('prefs').value.country).toBe('us');
    expect(screen.getByRole('button', { name: /Country.*United States/ })).toHaveTextContent('United States');
    expect(screen.getByRole('link', { name: 'FINAIMINE' })).toHaveAttribute('href', '/us');
  });

  it('hides the dropdown completely when the user lacks us_access (older server or reader)', async () => {
    source.me.mockReset().mockResolvedValue({ username: 'sam', role: 'reader', predictions: true });
    await mountTopBar(1440, '/');
    expect(screen.queryByRole('button', { name: /Country/i })).toBeNull();
    expect(screen.getByRole('button', { name: /^Search stocks & funds/ })).toBeInTheDocument();
  });

  it('hides the dropdown while /api/me is loading', async () => {
    source.me.mockReset().mockReturnValue(new Promise(() => undefined));
    await mountTopBar(1440, '/');
    expect(screen.queryByRole('button', { name: /Country/i })).toBeNull();
  });
});
