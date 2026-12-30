import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { Link, Outlet, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrefsController, type PrefsController } from '../../lib/prefs/controller';
import { renderApp, setWidth } from '../../test/harness';
import { AppShell } from './AppShell';

const source = vi.hoisted(() => ({ me: vi.fn(), overview: vi.fn(), stocks: vi.fn(), funds: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

let controller: PrefsController | null = null;

/** A page that has its heading only once its data is in, as the stock page does for a symbol it has not seen. */
function Slow() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 200);
    return () => clearTimeout(timer);
  }, []);
  return ready ? <h1>Slow page</h1> : <p>Loading</p>;
}

/** A heading for the loading state and another element for the loaded one, as the stock page has. */
function Swapping() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 200);
    return () => clearTimeout(timer);
  }, []);
  return ready ? <h1 key="loaded">Loaded heading</h1> : <h1 key="loading">Loading heading</h1>;
}

function Home() {
  return (
    <>
      <h1>Home page</h1>
      <Link to="/other">Go to other</Link>
      <Link to="/?range=1Y">Change range</Link>
      <Link to="/slow">Go to slow</Link>
      <Link to="/swap">Go to swapping</Link>
      <Link to="/bare">Go to bare</Link>
      <Link to="/other?x=1">Other with query</Link>
    </>
  );
}

function PersistentFrame() {
  const navigate = useNavigate();
  return (
    <>
      <input aria-label="Persistent field" />
      <button type="button" onClick={() => void navigate('/other', { replace: true, state: { keepFocus: true } })}>
        Keep focus navigate
      </button>
      <Outlet />
    </>
  );
}

async function mount(path = '/') {
  setWidth(1500);
  controller = createPrefsController({ get: async () => ({ value: null, version: 0 }), put: async (_k, _v, v) => v + 1 });
  await renderApp(
    <Routes>
      <Route element={<AppShell />}>
        <Route element={<PersistentFrame />}>
          <Route index element={<Home />} />
          <Route path="other" element={<><h1>Other page</h1><Link to="/other?y=2">Same page, new query</Link><Link to="/">Back home</Link></>} />
          <Route path="slow" element={<Slow />} />
          <Route path="swap" element={<Swapping />} />
          <Route path="bare" element={<p>No heading here</p>} />
        </Route>
      </Route>
    </Routes>,
    { path, controller },
  );
}

beforeEach(() => {
  source.me.mockReset().mockReturnValue(new Promise(() => undefined));
  source.overview.mockReset().mockReturnValue(new Promise(() => undefined));
  source.stocks.mockReset().mockReturnValue(new Promise(() => undefined));
  source.funds.mockReset().mockReturnValue(new Promise(() => undefined));
});

afterEach(() => {
  controller?.dispose();
  controller = null;
});

describe('focus on a route change', () => {
  it('leaves focus alone on the first load', async () => {
    await mount();
    expect(document.body).toHaveFocus();
  });

  it("moves focus to the new page's heading, which is made focusable by code only", async () => {
    await mount();
    await userEvent.click(screen.getByRole('link', { name: 'Go to other' }));
    const heading = screen.getByRole('heading', { name: 'Other page' });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAttribute('tabindex', '-1');
  });

  it('a keyboard activation lands there too', async () => {
    await mount();
    screen.getByRole('link', { name: 'Go to other' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'Other page' })).toHaveFocus();
  });

  it('does not move focus for a change of the query alone', async () => {
    await mount();
    const link = screen.getByRole('link', { name: 'Change range' });
    await userEvent.click(link);
    expect(link).toHaveFocus();
  });

  it('does not move focus for a new query on the same page', async () => {
    await mount('/other');
    const link = screen.getByRole('link', { name: 'Same page, new query' });
    link.focus();
    await userEvent.click(link);
    expect(link).toHaveFocus();
  });

  it('waits for a heading that is not there yet, and takes focus to it when it arrives', async () => {
    await mount();
    await userEvent.click(screen.getByRole('link', { name: 'Go to slow' }));
    // Until the heading exists, the page itself has it, so the keyboard is not left behind on the old page.
    expect(screen.getByRole('main')).toHaveFocus();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(screen.getByRole('heading', { name: 'Slow page' })).toHaveFocus();
  });

  it('does not take focus from where the user put it while the heading was coming', async () => {
    await mount();
    await userEvent.click(screen.getByRole('link', { name: 'Go to slow' }));
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    skip.focus();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(skip).toHaveFocus();
  });

  it('a page with no heading gets the page itself', async () => {
    await mount();
    await userEvent.click(screen.getByRole('link', { name: 'Go to bare' }));
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('follows a heading that is swapped for another when the data arrives', async () => {
    await mount();
    await userEvent.click(screen.getByRole('link', { name: 'Go to swapping' }));
    expect(screen.getByRole('heading', { name: 'Loading heading' })).toHaveFocus();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(screen.getByRole('heading', { name: 'Loaded heading' })).toHaveFocus();
  });

  it('does not pull focus back to a new heading once the user has moved on', async () => {
    await mount();
    await userEvent.click(screen.getByRole('link', { name: 'Go to swapping' }));
    screen.getByRole('link', { name: 'Skip to content' }).focus();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveFocus();
  });

  it('keeps focus where it is when location.state.keepFocus is true, and focuses on later route changes', async () => {
    await mount();
    const field = screen.getByRole('textbox', { name: 'Persistent field' });
    field.focus();
    expect(field).toHaveFocus();

    await act(async () => {
      screen.getByRole('button', { name: 'Keep focus navigate' }).click();
    });
    expect(screen.getByRole('heading', { name: 'Other page' })).toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Other page' })).not.toHaveFocus();

    await userEvent.click(screen.getByRole('link', { name: 'Back home' }));
    expect(screen.getByRole('heading', { name: 'Home page' })).toHaveFocus();
  });
});
