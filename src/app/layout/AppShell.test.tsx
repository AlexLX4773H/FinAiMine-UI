import * as Tooltip from '@radix-ui/react-tooltip';
import { QueryClientProvider } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatSource } from '../../data/chat/types';
import { ChatRunProvider, resetChatRuns, useChatRunApi } from '../../features/assistant/ChatRunProvider';
import { COMPOSER_LABEL } from '../../features/assistant/copy';
import { spySource } from '../../features/assistant/assistantTestKit';
import Assistant from '../../pages/Assistant';
import { createPrefsController, type PrefsController } from '../../lib/prefs/controller';
import type { PrefsStore } from '../../lib/prefs/store';
import { createFakeStateServer } from '../../test/fakeStateServer';
import { createServerStore } from '../../lib/prefs/store';
import { createTestClient, renderApp, setWidth as setBand } from '../../test/harness';
import { PaletteProvider } from '../palette/PaletteContext';
import { AppShell } from './AppShell';
import bottomBarStyles from './BottomBar.module.css';
import { useDockSlot } from './DockContext';
import sidebarStyles from './Sidebar.module.css';

/** Sets the band and the real window width together: the side bars are measured against the window. */
function setWidth(width: number) {
  vi.stubGlobal('innerWidth', width);
  setBand(width);
  window.dispatchEvent(new Event('resize'));
}

// The top bar asks for the user and the data date; neither answers here, so nothing in the shell changes mid-test.
const source = vi.hoisted(() => ({ me: vi.fn(), overview: vi.fn(), stocks: vi.fn(), funds: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const emptyStore: PrefsStore = {
  get: async () => ({ value: null, version: 0 }),
  put: async (_key, _value, version) => version + 1,
};

let controller: PrefsController | null = null;

function DetailsPage() {
  useDockSlot({ details: <p>Detail body</p>, news: <p>News body</p>, defaultTab: 'details' });
  return <h1>Stock page</h1>;
}

function ChatsPage() {
  useDockSlot({ chats: <p>Chats body</p>, defaultTab: 'chats' });
  return <h1>Assistant page</h1>;
}

/** Starts a turn in a chat, and can move between the pages, so a run can be away from the chat it belongs to. */
function RunControls({ sessionId }: { sessionId: string }) {
  const { send } = useChatRunApi();
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => void send(sessionId, 'Hello', null)}>
        Start a run
      </button>
      <button type="button" onClick={() => void navigate(`/assistant/${sessionId}`)}>
        Open the chat
      </button>
      <button type="button" onClick={() => void navigate('/away')}>
        Go away
      </button>
    </>
  );
}

/** A turn that never ends by itself: it stays "working" until it is aborted. */
const endless: ChatSource['send'] = async function* (_id, _text, _context, signal) {
  yield { event: 'status', data: { phase: 'thinking' } };
  await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
};

let client: QueryClient | null = null;

async function mountShell(width: number, path = '/', seed?: (c: PrefsController) => void, chatSource?: ChatSource) {
  setWidth(width);
  controller = createPrefsController(emptyStore);
  seed?.(controller);
  const view = await renderApp(
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<h1>Markets page</h1>} />
        <Route path="stocks/:symbol" element={<DetailsPage />} />
        <Route path="assistant" element={<ChatsPage />} />
        <Route
          path="assistant/:sessionId"
          element={
            <>
              <ChatsPage />
              <RunControls sessionId="sample-chat-1" />
            </>
          }
        />
        <Route
          path="away"
          element={
            <>
              <h1>Away page</h1>
              <RunControls sessionId="sample-chat-1" />
            </>
          }
        />
        <Route path="watchlist" element={<h1>Watchlist page</h1>} />
      </Route>
    </Routes>,
    { path, controller, chatSource },
  );
  client = view.client;
  return controller;
}

const prefs = (c: PrefsController) => c.snapshot('prefs').value;

beforeEach(() => {
  source.me.mockReset().mockReturnValue(new Promise(() => undefined));
  source.overview.mockReset().mockReturnValue(new Promise(() => undefined));
  source.stocks.mockReset().mockReturnValue(new Promise(() => undefined));
  source.funds.mockReset().mockReturnValue(new Promise(() => undefined));
});

afterEach(() => {
  act(() => {
    resetChatRuns();
  });
  controller?.dispose();
  controller = null;
  client = null;
  vi.unstubAllGlobals();
});

describe('AppShell', () => {
  it('has the one Toaster: a toast shows in the shell, in a polite live region', async () => {
    await mountShell(1500);
    act(() => void toast('Saved it.'));
    const message = await screen.findByText('Saved it.');
    expect(message.closest('[aria-live]')).toHaveAttribute('aria-live', 'polite');
    // It can be dismissed from the keyboard.
    expect(screen.getByRole('button', { name: 'Close toast' })).toBeInTheDocument();
    expect(document.querySelectorAll('[data-sonner-toaster]')).toHaveLength(1);
  });

  it('shows the wordmark and the sidebar sections', async () => {
    await mountShell(1500);
    expect(screen.getByRole('link', { name: 'FINAIMINE' })).toHaveAttribute('href', '/');
    expect(screen.getByText('EXPLORE')).toBeInTheDocument();
    expect(screen.getByText('ASK')).toBeInTheDocument();
    for (const name of ['Markets', 'Stocks', 'Funds', 'News']) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'Markets' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('main')).toHaveTextContent('Markets page');
  });

  it('starts with a skip link that moves focus to the page, and keeps the title in step with the route', async () => {
    const user = userEvent.setup();
    await mountShell(1500);
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(document.title).toBe('Markets \u00B7 FinAiMine');
    await user.tab();
    expect(skip).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('main')).toHaveFocus();
    expect(window.location.hash).toBe('');
  });

  it('shows the dock open on wide windows, with the Watchlist tab and its panel', async () => {
    await mountShell(1500);
    expect(screen.getByRole('tab', { name: 'Watchlist', selected: true })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Details' })).toBeNull();
    expect(within(screen.getByRole('tabpanel', { name: 'Watchlist' })).getByRole('list', { name: 'Watchlist' })).toBeInTheDocument();
  });

  it('Ctrl B writes the opposite sidebar state to prefs.sidebar for this band only', async () => {
    const user = userEvent.setup();
    const c = await mountShell(1300); // desktop: the sidebar is a rail
    expect(screen.getByRole('navigation', { name: 'Main' })).toHaveAttribute('data-state', 'rail');

    await user.keyboard('{Control>}b{/Control}');
    expect(prefs(c).sidebar).toEqual({ wide: 'auto', desktop: 'expanded', compact: 'auto', mobile: 'auto' });
    expect(screen.getByRole('navigation', { name: 'Main' })).toHaveAttribute('data-state', 'expanded');

    await user.keyboard('{Control>}b{/Control}');
    expect(prefs(c).sidebar.desktop).toBe('rail');
  });

  it('the sidebar button toggles the same preference', async () => {
    const user = userEvent.setup();
    const c = await mountShell(1500); // wide: expanded
    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(prefs(c).sidebar.wide).toBe('rail');
    await user.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(prefs(c).sidebar.wide).toBe('expanded');
  });

  it('Ctrl . and the dock buttons write open/closed to prefs.dock for this band', async () => {
    const user = userEvent.setup();
    const c = await mountShell(1300); // desktop: the dock is open
    await user.keyboard('{Control>}.{/Control}');
    expect(prefs(c).dock.desktop).toBe('closed');
    expect(screen.queryByRole('tablist')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Open Watchlist' }));
    expect(prefs(c).dock.desktop).toBe('open');
    expect(screen.getByRole('tab', { name: 'Watchlist', selected: true })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Collapse dock' }));
    expect(prefs(c).dock.desktop).toBe('closed');
  });

  it('ignores Ctrl B while typing in a field', async () => {
    const user = userEvent.setup();
    const c = await mountShell(1300);
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    await user.keyboard('{Control>}b{/Control}');
    expect(prefs(c).sidebar.desktop).toBe('auto');
    field.remove();
  });

  describe('on compact windows the dock is a drawer', () => {
    it('opens over the content, closes on Esc and returns focus to its toggle, saving nothing', async () => {
      const user = userEvent.setup();
      const c = await mountShell(1000);
      expect(screen.queryByRole('dialog')).toBeNull();

      await user.click(screen.getByRole('button', { name: 'Open dock' }));
      const drawer = screen.getByRole('dialog', { name: 'Dock' });
      expect(drawer).toContainElement(document.activeElement as HTMLElement);
      expect(prefs(c).dock.compact).toBe('auto');

      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: 'Open dock' })).toHaveFocus();
      expect(prefs(c).dock.compact).toBe('auto');
    });

    it('closes on Esc even when focus is outside the drawer', async () => {
      const user = userEvent.setup();
      await mountShell(1000);
      await user.click(screen.getByRole('button', { name: 'Open dock' }));
      screen.getByRole('link', { name: 'FINAIMINE' }).focus();
      expect(screen.getByRole('dialog')).not.toContainElement(document.activeElement as HTMLElement);

      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: 'Open dock' })).toHaveFocus();
    });

    it('Esc closes an open tooltip first and the drawer on the next press', async () => {
      const user = userEvent.setup();
      await mountShell(1000);
      await user.click(screen.getByRole('button', { name: 'Open dock' }));
      await user.tab(); // the tab trigger -> the collapse button: keyboard focus shows its tooltip
      expect(screen.getByRole('button', { name: 'Collapse dock' })).toHaveFocus();
      expect(await screen.findByRole('tooltip')).toBeInTheDocument();

      await user.keyboard('{Escape}');
      expect(screen.queryByRole('tooltip')).toBeNull();
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('Ctrl . toggles it', async () => {
      const user = userEvent.setup();
      await mountShell(1000);
      await user.keyboard('{Control>}.{/Control}');
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      await user.keyboard('{Control>}.{/Control}');
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('stays closed on load even if an "open" was saved', async () => {
      await mountShell(1000, '/', (c) =>
        c.update('prefs', (p) => ({ ...p, dock: { ...p.dock, compact: 'open' as const } })),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: 'Open dock' })).toBeInTheDocument();
    });

    it('closes when the scrim is clicked', async () => {
      const user = userEvent.setup();
      await mountShell(1000);
      await user.click(screen.getByRole('button', { name: 'Open dock' }));
      await user.click(screen.getByTestId('dock-scrim'));
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('opens with the page default tab selected and focused, not the first one', async () => {
      const user = userEvent.setup();
      await mountShell(1000, '/stocks/RELIANCE');
      await user.click(screen.getByRole('button', { name: 'Open dock' }));
      const details = screen.getByRole('tab', { name: 'Details', selected: true });
      expect(details).toHaveFocus();
      expect(screen.getByRole('tab', { name: 'Watchlist', selected: false })).toBeInTheDocument();
      expect(screen.getByText('Detail body')).toBeInTheDocument();
    });

    it('a page that registers Chats opens the dock on it, with a strip icon of its own', async () => {
      const user = userEvent.setup();
      await mountShell(1000, '/assistant');
      await user.click(screen.getByRole('button', { name: 'Open Chats' }));
      expect(screen.getByRole('tab', { name: 'Chats', selected: true })).toBeInTheDocument();
      expect(screen.getByText('Chats body')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Watchlist', selected: false })).toBeInTheDocument();
    });

    it('the strip icons open the drawer on their own tab', async () => {
      const user = userEvent.setup();
      await mountShell(1000, '/stocks/RELIANCE');
      await user.click(screen.getByRole('button', { name: 'Open News' }));
      expect(screen.getByRole('tab', { name: 'News', selected: true })).toBeInTheDocument();
      expect(screen.getByText('News body')).toBeInTheDocument();
      await user.keyboard('{Escape}');

      await user.click(screen.getByRole('button', { name: 'Open Details' }));
      expect(screen.getByRole('tab', { name: 'Details', selected: true })).toBeInTheDocument();
      expect(screen.getByText('Detail body')).toBeInTheDocument();
    });

    it('Tab wraps from the last control to the first, and Shift Tab the other way', async () => {
      const user = userEvent.setup();
      await mountShell(1000, '/stocks/RELIANCE');
      await user.click(screen.getByRole('button', { name: 'Open dock' }));
      const drawer = screen.getByRole('dialog');
      const first = screen.getByRole('tab', { name: 'Details', selected: true });
      const last = screen.getByRole('tabpanel');
      // Inactive tab triggers (tabindex -1) are not part of the cycle.
      expect(screen.getByRole('tab', { name: 'Watchlist' })).toHaveAttribute('tabindex', '-1');

      await user.tab({ shift: true });
      expect(last).toHaveFocus();
      await user.tab();
      expect(first).toHaveFocus();
      await user.tab();
      expect(screen.getByRole('button', { name: 'Collapse dock' })).toHaveFocus();
      await user.tab();
      expect(last).toHaveFocus();
      await user.tab();
      expect(first).toHaveFocus();
      expect(drawer).toContainElement(first);
    });
  });


  it('on mobile there is a bottom bar, no sidebar or dock, and the shortcuts do nothing', async () => {
    const user = userEvent.setup();
    const c = await mountShell(390);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav).not.toHaveAttribute('data-state');
    for (const name of ['Markets', 'Stocks', 'Funds', 'News', 'Watchlist']) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'Watchlist' })).toHaveAttribute('href', '/watchlist');
    expect(screen.queryByText('EXPLORE')).toBeNull();
    expect(screen.queryByRole('button', { name: /dock/i })).toBeNull();

    await user.keyboard('{Control>}b{/Control}{Control>}.{/Control}');
    expect(prefs(c).sidebar.mobile).toBe('auto');
    expect(prefs(c).dock.mobile).toBe('auto');
  });

  it('the phone bottom bar has an Assistant cell after Watchlist, current on a chat too', async () => {
    await mountShell(390, '/assistant/sample-chat-1');
    const cells = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link');
    expect(cells.map((cell) => cell.textContent)).toEqual(['Markets', 'Portfolio', 'Stocks', 'Funds', 'News', 'Watchlist', 'Assistant']);
    expect(screen.getByRole('link', { name: 'Assistant' })).toHaveAttribute('href', '/assistant');
    expect(screen.getByRole('link', { name: 'Assistant' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByTestId('assistant-working-mark')).toBeNull();
  });

  it('the phone Assistant cell says working while a run is away, and not on the chat that is running', async () => {
    const user = userEvent.setup();
    const chatSource = spySource({ send: endless });
    await chatSource.createSession(null);
    await mountShell(390, '/away', undefined, chatSource);
    expect(screen.getByRole('link', { name: 'Assistant' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Start a run' }));
    const cell = await screen.findByRole('link', { name: 'Assistant \u00b7 working' });
    expect(cell).toHaveAttribute('href', '/assistant/sample-chat-1');
    // A static mark that can be seen, built from text like the steps' own.
    expect(within(cell).getByTestId('assistant-working-mark')).toHaveTextContent('\u25CF');

    await user.click(screen.getByRole('button', { name: 'Open the chat' }));
    const onChatCell = await screen.findByRole('link', { name: 'Assistant' });
    expect(onChatCell).toHaveAttribute('href', '/assistant/sample-chat-1');
    expect(screen.queryByTestId('assistant-working-mark')).toBeNull();

    act(() => resetChatRuns());
    expect(screen.getByRole('link', { name: 'Assistant' })).toHaveAttribute('href', '/assistant');
  });

  it('on mobile Ctrl B and Ctrl . are not default-prevented', async () => {
    await mountShell(390);
    for (const key of ['b', '.']) {
      const event = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
  });

  it('the sidebar links to the assistant, with no SOON chip and no WORKING chip while nothing runs', async () => {
    await mountShell(1500);
    const assistant = screen.getByRole('link', { name: 'Assistant' });
    expect(assistant).toHaveAttribute('href', '/assistant');
    expect(assistant).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByRole('button', { name: /Assistant/ })).toBeNull();
    expect(screen.queryByText('SOON')).toBeNull();
    expect(screen.queryByText('WORKING')).toBeNull();
  });

  it('the Assistant item is current on a chat, not only on the list', async () => {
    await mountShell(1500, '/assistant/sample-chat-1');
    expect(screen.getByRole('link', { name: 'Assistant' })).toHaveAttribute('aria-current', 'page');
  });

  it('the sidebar shows WORKING while a run is away, and not on the chat that is running', async () => {
    const user = userEvent.setup();
    const chatSource = spySource({ send: endless });
    await chatSource.createSession(null);
    await mountShell(1500, '/away', undefined, chatSource);
    expect(screen.queryByText('WORKING')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Start a run' }));
    expect(await screen.findByText('WORKING')).toBeInTheDocument();
    const workingLink = screen.getByRole('link', { name: /Assistant/ });
    expect(workingLink).toHaveTextContent('WORKING');
    expect(workingLink).toHaveAttribute('href', '/assistant/sample-chat-1');

    // On the chat that is running, the page shows it, so the sidebar is quiet.
    await user.click(screen.getByRole('button', { name: 'Open the chat' }));
    expect(await screen.findByRole('heading', { name: 'Assistant page' })).toBeInTheDocument();
    expect(screen.queryByText('WORKING')).toBeNull();
    expect(screen.getByRole('link', { name: 'Assistant' })).toHaveAttribute('href', '/assistant/sample-chat-1');

    // Leaving it brings the chip back; stopping the run takes it away and restores /assistant.
    await user.click(screen.getByRole('button', { name: 'Go away' }));
    expect(await screen.findByText('WORKING')).toBeInTheDocument();
    act(() => resetChatRuns());
    expect(screen.queryByText('WORKING')).toBeNull();
    expect(screen.getByRole('link', { name: 'Assistant' })).toHaveAttribute('href', '/assistant');
  });

  it('the rail Assistant link also points at the active run', async () => {
    const user = userEvent.setup();
    const chatSource = spySource({ send: endless });
    await chatSource.createSession(null);
    await mountShell(1300, '/away', undefined, chatSource);
    expect(screen.getByRole('link', { name: 'Assistant' })).toHaveAttribute('href', '/assistant');

    await user.click(screen.getByRole('button', { name: 'Start a run' }));
    expect(await screen.findByRole('link', { name: /Assistant/ })).toHaveAttribute('href', '/assistant/sample-chat-1');
    act(() => resetChatRuns());
    expect(screen.getByRole('link', { name: 'Assistant' })).toHaveAttribute('href', '/assistant');
  });

  it('points the Assistant link at the newest active run when more than one runs', async () => {
    const user = userEvent.setup();
    const chatSource = spySource({ send: endless });
    function TwoRunControls() {
      const { send } = useChatRunApi();
      return (
        <>
          <button type="button" onClick={() => void send('chat-old', 'First', null)}>
            Start old run
          </button>
          <button type="button" onClick={() => void send('chat-new', 'Second', null)}>
            Start new run
          </button>
        </>
      );
    }
    setWidth(1500);
    controller = createPrefsController(emptyStore);
    await renderApp(
      <Routes>
        <Route element={<AppShell />}>
          <Route path="away" element={<TwoRunControls />} />
        </Route>
      </Routes>,
      { path: '/away', controller, chatSource },
    );

    await user.click(screen.getByRole('button', { name: 'Start old run' }));
    expect(await screen.findByRole('link', { name: /Assistant/ })).toHaveAttribute('href', '/assistant/chat-old');

    await new Promise((resolve) => setTimeout(resolve, 10));
    await user.click(screen.getByRole('button', { name: 'Start new run' }));
    await vi.waitFor(() =>
      expect(screen.getByRole('link', { name: /Assistant/ })).toHaveAttribute('href', '/assistant/chat-new'),
    );
  });

  it.each([
    { surface: 'sidebar', width: 1500, activeClass: sidebarStyles.active },
    { surface: 'rail', width: 1300, activeClass: sidebarStyles.active },
    { surface: 'phone bottom bar', width: 390, activeClass: bottomBarStyles.active },
  ])(
    'keeps aria-current="page" and active styling on the $surface Assistant link at /assistant and /assistant/other while a run is active',
    async ({ width, activeClass }) => {
      const user = userEvent.setup();
      const chatSource = spySource({ send: endless });
      function NavProbe() {
        const { send } = useChatRunApi();
        const navigate = useNavigate();
        return (
          <>
            <button type="button" onClick={() => void send('sample-chat-1', 'Hello', null)}>
              Start a run
            </button>
            <button type="button" onClick={() => void navigate('/assistant')}>
              Go new chat
            </button>
            <button type="button" onClick={() => void navigate('/assistant/other')}>
              Go other chat
            </button>
            <button type="button" onClick={() => void navigate('/away')}>
              Go away
            </button>
          </>
        );
      }
      setWidth(width);
      controller = createPrefsController(emptyStore);
      await renderApp(
        <Routes>
          <Route element={<AppShell />}>
            <Route path="away" element={<NavProbe />} />
            <Route path="assistant" element={<NavProbe />} />
            <Route path="assistant/:sessionId" element={<NavProbe />} />
          </Route>
        </Routes>,
        { path: '/away', controller, chatSource },
      );

      await user.click(screen.getByRole('button', { name: 'Start a run' }));
      const awayLink = await screen.findByRole('link', { name: /^Assistant/ });
      expect(awayLink).toHaveAttribute('href', '/assistant/sample-chat-1');
      expect(awayLink).not.toHaveAttribute('aria-current');
      expect(awayLink).not.toHaveClass(activeClass);

      await user.click(screen.getByRole('button', { name: 'Go new chat' }));
      const newChatLink = screen.getByRole('link', { name: /^Assistant/ });
      expect(newChatLink).toHaveAttribute('href', '/assistant/sample-chat-1');
      expect(newChatLink).toHaveAttribute('aria-current', 'page');
      expect(newChatLink).toHaveClass(activeClass);

      await user.click(screen.getByRole('button', { name: 'Go other chat' }));
      const otherChatLink = screen.getByRole('link', { name: /^Assistant/ });
      expect(otherChatLink).toHaveAttribute('href', '/assistant/sample-chat-1');
      expect(otherChatLink).toHaveAttribute('aria-current', 'page');
      expect(otherChatLink).toHaveClass(activeClass);

      await user.click(screen.getByRole('button', { name: 'Go away' }));
      const backAwayLink = screen.getByRole('link', { name: /^Assistant/ });
      expect(backAwayLink).not.toHaveAttribute('aria-current');
      expect(backAwayLink).not.toHaveClass(activeClass);
    },
  );

  it('the rail tooltip says Assistant, and Assistant \u00b7 working while a run is away', async () => {
    const user = userEvent.setup();
    const chatSource = spySource({ send: endless });
    await chatSource.createSession(null);
    await mountShell(1300, '/away', undefined, chatSource);
    const link = screen.getByRole('link', { name: 'Assistant' });
    await user.hover(link);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Assistant$/);
    await user.unhover(link);

    await user.click(screen.getByRole('button', { name: 'Start a run' }));
    await user.hover(await screen.findByRole('link', { name: /Assistant/ }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Assistant \u00b7 working');
  });

  it('page title follows the chat title, and a rename', async () => {
    const chatSource = spySource();
    await chatSource.createSession(null);
    await chatSource.renameSession('sample-chat-1', 'Delivery spikes');
    await mountShell(1500, '/assistant/sample-chat-1', undefined, chatSource);
    await screen.findByRole('heading', { name: 'Assistant page' });
    await vi.waitFor(() => expect(document.title).toBe('Delivery spikes \u00B7 Assistant \u00B7 FinAiMine'));

    // The run writes a new title into the chat's cache the same way when the first question names it.
    act(() => {
      client?.setQueryData(['chat', 'session', 'sample-chat-1'], {
        session: { id: 'sample-chat-1', title: 'Renamed chat', context: null, created_at: 'x', updated_at: 'x', message_count: 0 },
        messages: [],
      });
    });
    await vi.waitFor(() => expect(document.title).toBe('Renamed chat \u00B7 Assistant \u00B7 FinAiMine'));
  });

  it('page title says Assistant for a chat that does not exist', async () => {
    await mountShell(1500, '/assistant/gone');
    await screen.findByRole('heading', { name: 'Assistant page' });
    expect(document.title).toBe('Assistant \u00B7 FinAiMine');
  });

  it('does not animate the columns until the saved layout has loaded', async () => {
    setWidth(1300);
    const { unmount } = render(
      <QueryClientProvider client={createTestClient()}>
        <Tooltip.Provider>
          <MemoryRouter>
            <ChatRunProvider>
              <PaletteProvider>
                <Routes>
                  <Route element={<AppShell />}>
                    <Route index element={<h1>Markets page</h1>} />
                  </Route>
                </Routes>
              </PaletteProvider>
            </ChatRunProvider>
          </MemoryRouter>
        </Tooltip.Provider>
      </QueryClientProvider>,
    );
    // No prefs context: they are still loading.
    expect(screen.getByRole('main').parentElement).toHaveAttribute('data-animate', 'false');
    unmount();

    await mountShell(1300);
    expect(screen.getByRole('main').parentElement).toHaveAttribute('data-animate', 'true');
  });

  it('a page can add a Details tab, which is its default, and the tab goes when the page does', async () => {
    const user = userEvent.setup();
    await mountShell(1500, '/stocks/RELIANCE');
    expect(screen.getByRole('tab', { name: 'Details', selected: true })).toBeInTheDocument();
    expect(screen.getByText('Detail body')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Watchlist' }));
    expect(screen.queryByText('Detail body')).toBeNull();

    await user.click(screen.getByRole('link', { name: 'FINAIMINE' }));
    expect(screen.queryByRole('tab', { name: 'Details' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Watchlist', selected: true })).toBeInTheDocument();
  });

  it('says so, in the shell, when a change could not be saved', async () => {
    setWidth(1500);
    controller = createPrefsController(
      {
        get: async () => ({ value: null, version: 0 }),
        put: async () => {
          throw new Error('unreachable');
        },
      },
      0,
    );
    await renderApp(
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<h1>Markets page</h1>} />
        </Route>
      </Routes>,
      { controller },
    );
    expect(screen.queryByText('Changes not saved.')).toBeNull();
    await act(async () => {
      controller!.update('prefs', (prev) => ({ ...prev, explanations: false }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByRole('alert')).toHaveTextContent("Changes not saved.Your settings weren't saved.");
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('draws with the defaults when the server holds prefs of the wrong shape', async () => {
    setWidth(1500);
    const server = createFakeStateServer();
    server.seed('prefs', { sidebar: 'wide', dock: null, explanations: 'yes', recent: 3 }, 4);
    server.seed('formulas', 'not a library', 2);
    controller = createPrefsController(createServerStore('http://api.test', server.fetchFn));
    await renderApp(
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<h1>Markets page</h1>} />
        </Route>
      </Routes>,
      { controller },
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByRole('heading', { name: 'Markets page' })).toBeInTheDocument();
    expect(screen.getByRole('main').parentElement).toHaveAttribute('data-sidebar', 'expanded');
  });

  it('keeps focus in the composer on the first Send of a new chat, while other route changes still focus the heading', async () => {
    const user = userEvent.setup();
    const chatSource = spySource({ send: endless });
    setWidth(1500);
    controller = createPrefsController(emptyStore);
    await renderApp(
      <Routes>
        <Route element={<AppShell />}>
          <Route path="stocks" element={<h1>Stocks page</h1>} />
          <Route path="assistant" element={<Assistant />} />
          <Route path="assistant/:sessionId" element={<Assistant />} />
        </Route>
      </Routes>,
      { path: '/assistant', controller, chatSource },
    );

    const box = screen.getByLabelText(COMPOSER_LABEL);
    await user.type(box, 'First question{Enter}');

    await screen.findByRole('button', { name: 'Stop' });
    expect(box).toHaveFocus();
    expect(screen.getByRole('heading', { level: 1, name: 'Assistant' })).not.toHaveFocus();

    await user.click(screen.getByRole('link', { name: 'Stocks' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Stocks page' })).toHaveFocus();
  });

  describe('resizable side bars', () => {
    it('shows handles only when expanded/open, hides them on rail, strip, compact drawer, mobile, and hides dock handle during Data outage', async () => {
      // Wide (1500): both expanded/open -> both handles shown.
      const wide = await mountShell(1500);
      expect(screen.getByRole('separator', { name: 'Resize left bar' })).toBeInTheDocument();
      expect(screen.getByRole('separator', { name: 'Resize right bar' })).toBeInTheDocument();
      expect(screen.getByRole('separator', { name: 'Resize left bar' })).toHaveAttribute('aria-orientation', 'vertical');
      expect(screen.getByRole('separator', { name: 'Resize left bar' })).toHaveAttribute('aria-valuetext', '220 pixels wide');
      expect(screen.getByRole('separator', { name: 'Resize right bar' })).toHaveAttribute('aria-valuetext', '320 pixels wide');
      wide.dispose();
      cleanup();

      // Desktop (1300): sidebar is rail, dock is open -> only dock handle.
      const desktop = await mountShell(1300);
      expect(screen.queryByRole('separator', { name: 'Resize left bar' })).toBeNull();
      expect(screen.getByRole('separator', { name: 'Resize right bar' })).toBeInTheDocument();
      desktop.dispose();
      cleanup();

      // Compact (1000): rail + strip, and drawer stays non-resizable.
      const user = userEvent.setup();
      await mountShell(1000);
      expect(screen.queryByRole('separator')).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Open dock' }));
      expect(screen.getByRole('dialog', { name: 'Dock' })).toBeInTheDocument();
      expect(screen.queryByRole('separator')).toBeNull();
      await user.keyboard('{Escape}');
      cleanup();

      // Mobile (390): no handles.
      await mountShell(390);
      expect(screen.queryByRole('separator')).toBeNull();
      cleanup();

      // Data outage at wide (1500): sidebar expanded keeps handle; dock not rendered so no dock handle.
      setWidth(1500);
      controller = createPrefsController(emptyStore);
      await renderApp(
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<h1>Markets page</h1>} />
          </Route>
        </Routes>,
        { controller, services: { dataUnavailable: true, data: 'unreachable' } },
      );
      expect(screen.getByRole('separator', { name: 'Resize left bar' })).toBeInTheDocument();
      expect(screen.queryByRole('separator', { name: 'Resize right bar' })).toBeNull();
    });

    it('drags sidebar with rAF coalescing, disables transitions while dragging, saves once on pointerup, and cleans up', async () => {
      const put = vi.fn<PrefsStore['put']>(async (_key, _value, version) => version + 1);
      setWidth(1600);
      controller = createPrefsController({ get: async () => ({ value: null, version: 0 }), put }, 0);
      const updateSpy = vi.spyOn(controller, 'update');
      const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
      const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);

      try {
        await renderApp(
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<h1>Markets page</h1>} />
            </Route>
          </Routes>,
          { controller },
        );
        const frames: FrameRequestCallback[] = [];
        const body = screen.getByRole('main').parentElement as HTMLElement;
        const left = screen.getByRole('separator', { name: 'Resize left bar' });

        fireEvent.pointerDown(left, { button: 0, pointerId: 1, clientX: 220 });
        expect(document.documentElement).toHaveAttribute('data-panel-resizing', 'true');
        expect(body).toHaveAttribute('data-resizing', 'true');
        expect(left).toHaveAttribute('data-dragging', 'true');

        // Start spying after mount/pointerDown so only resize-move frames are counted.
        rafSpy.mockImplementation((cb) => {
          frames.push(cb);
          return frames.length;
        });

        // Multiple moves before a frame coalesce into a single rAF.
        fireEvent.pointerMove(left, { pointerId: 1, clientX: 260 });
        fireEvent.pointerMove(left, { pointerId: 1, clientX: 300 });
        expect(frames).toHaveLength(1);
        expect(updateSpy).not.toHaveBeenCalled();

        act(() => frames.shift()?.(16));
        expect(body.style.getPropertyValue('--sidebar-open-w')).toBe('300px');
        expect(updateSpy).not.toHaveBeenCalled();

        fireEvent.pointerUp(left, { pointerId: 1, clientX: 300 });
        expect(updateSpy).toHaveBeenCalledTimes(1);
        expect(prefs(controller).panelWidths).toEqual({ sidebar: 300 });
        expect(document.documentElement).not.toHaveAttribute('data-panel-resizing');
        expect(body).not.toHaveAttribute('data-resizing');
        expect(left).not.toHaveAttribute('data-dragging');
        expect(cancelSpy).not.toHaveBeenCalled();
      } finally {
        rafSpy.mockRestore();
        cancelSpy.mockRestore();
      }
    });

    it('dragging the dock left makes it wider, right-clicks are ignored, and a plain click saves nothing', async () => {
      const c = await mountShell(1600);
      const updateSpy = vi.spyOn(c, 'update');
      const right = screen.getByRole('separator', { name: 'Resize right bar' });

      // Secondary mouse button is ignored.
      fireEvent.pointerDown(right, { button: 2, pointerId: 1, clientX: 1280 });
      expect(document.documentElement).not.toHaveAttribute('data-panel-resizing');
      fireEvent.pointerMove(right, { pointerId: 1, clientX: 1180 });
      fireEvent.pointerUp(right, { pointerId: 1, clientX: 1180 });
      expect(updateSpy).not.toHaveBeenCalled();

      // Plain click without movement changes and saves nothing.
      fireEvent.pointerDown(right, { button: 0, pointerId: 2, clientX: 1280 });
      fireEvent.pointerUp(right, { pointerId: 2, clientX: 1280 });
      expect(document.documentElement).not.toHaveAttribute('data-panel-resizing');
      expect(updateSpy).not.toHaveBeenCalled();

      // Drag left by 80px -> dock widens from 320 to 400.
      fireEvent.pointerDown(right, { button: 0, pointerId: 3, clientX: 1280 });
      fireEvent.pointerMove(right, { pointerId: 3, clientX: 1200 });
      fireEvent.pointerUp(right, { pointerId: 3, clientX: 1200 });
      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(prefs(c).panelWidths).toEqual({ dock: 400 });
    });

    it('Escape cancels a drag and restores the width; pointercancel, lostpointercapture and unmount clean up', async () => {
      const c = await mountShell(1600);
      const updateSpy = vi.spyOn(c, 'update');
      const body = screen.getByRole('main').parentElement as HTMLElement;
      const left = screen.getByRole('separator', { name: 'Resize left bar' });

      const frames: FrameRequestCallback[] = [];
      const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        frames.push(cb);
        return frames.length;
      });
      try {
        // Escape during drag restores width and saves nothing.
        fireEvent.pointerDown(left, { button: 0, pointerId: 1, clientX: 220 });
        fireEvent.pointerMove(left, { pointerId: 1, clientX: 340 });
        act(() => frames.shift()?.(16));
        expect(body.style.getPropertyValue('--sidebar-open-w')).toBe('340px');
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(body.style.getPropertyValue('--sidebar-open-w')).toBe('220px');
        expect(document.documentElement).not.toHaveAttribute('data-panel-resizing');
        expect(body).not.toHaveAttribute('data-resizing');
        expect(updateSpy).not.toHaveBeenCalled();

        // pointercancel cleans up and saves nothing.
        fireEvent.pointerDown(left, { button: 0, pointerId: 2, clientX: 220 });
        fireEvent.pointerMove(left, { pointerId: 2, clientX: 300 });
        fireEvent.pointerCancel(left, { pointerId: 2 });
        expect(document.documentElement).not.toHaveAttribute('data-panel-resizing');
        expect(updateSpy).not.toHaveBeenCalled();

        // lostpointercapture cleans up and saves nothing.
        fireEvent.pointerDown(left, { button: 0, pointerId: 3, clientX: 220 });
        fireEvent.pointerMove(left, { pointerId: 3, clientX: 300 });
        fireEvent.lostPointerCapture(left, { pointerId: 3 });
        expect(document.documentElement).not.toHaveAttribute('data-panel-resizing');
        expect(updateSpy).not.toHaveBeenCalled();
      } finally {
        rafSpy.mockRestore();
      }

      // Unmount while dragging cleans up document attribute.
      fireEvent.pointerDown(left, { button: 0, pointerId: 4, clientX: 220 });
      expect(document.documentElement).toHaveAttribute('data-panel-resizing', 'true');
      act(() => {
        c.update('prefs', (prev) => ({ ...prev, sidebar: { ...prev.sidebar, wide: 'rail' } }));
      });
      expect(screen.queryByRole('separator', { name: 'Resize left bar' })).toBeNull();
      expect(document.documentElement).not.toHaveAttribute('data-panel-resizing');
    });

    it('supports keyboard resizing, Home/End/Enter, double-click reset, and stops propagation of handled keys', async () => {
      const c = await mountShell(1600);
      const outerKey = vi.fn();
      document.addEventListener('keydown', outerKey);
      try {
        const left = screen.getByRole('separator', { name: 'Resize left bar' });
        fireEvent.keyDown(left, { key: 'ArrowRight' });
        expect(prefs(c).panelWidths).toEqual({ sidebar: 236 });
        fireEvent.keyDown(left, { key: 'ArrowLeft' });
        expect(prefs(c).panelWidths).toBeUndefined();
        fireEvent.keyDown(left, { key: 'End' });
        expect(prefs(c).panelWidths).toEqual({ sidebar: 400 });
        fireEvent.keyDown(left, { key: 'Home' });
        expect(prefs(c).panelWidths).toEqual({ sidebar: 180 });
        fireEvent.keyDown(left, { key: 'Enter' });
        expect(prefs(c).panelWidths).toBeUndefined();

        const right = screen.getByRole('separator', { name: 'Resize right bar' });
        // For the dock, Left makes it wider and Right makes it narrower.
        fireEvent.keyDown(right, { key: 'ArrowLeft' });
        expect(prefs(c).panelWidths).toEqual({ dock: 336 });
        fireEvent.keyDown(right, { key: 'ArrowRight' });
        expect(prefs(c).panelWidths).toBeUndefined();
        fireEvent.keyDown(right, { key: 'End' });
        expect(prefs(c).panelWidths).toEqual({ dock: 640 });
        fireEvent.doubleClick(right);
        expect(prefs(c).panelWidths).toBeUndefined();
        expect(outerKey).not.toHaveBeenCalled();
      } finally {
        document.removeEventListener('keydown', outerKey);
      }
    });

    it('updates aria-valuemax when the window shrinks without overwriting saved widths, and restores them when it grows', async () => {
      const c = await mountShell(1600, '/', (ctrl) =>
        ctrl.update('prefs', (prev) => ({
          ...prev,
          sidebar: { ...prev.sidebar, desktop: 'expanded' },
          dock: { ...prev.dock, desktop: 'open' },
          panelWidths: { sidebar: 400, dock: 640 },
        })),
      );
      expect(screen.getByRole('separator', { name: 'Resize right bar' })).toHaveAttribute('aria-valuemax', '640');
      expect(screen.getByRole('separator', { name: 'Resize right bar' })).toHaveAttribute('aria-valuenow', '640');

      act(() => setWidth(1200));
      expect(screen.getByRole('separator', { name: 'Resize right bar' })).toHaveAttribute('aria-valuemax', '320');
      expect(screen.getByRole('separator', { name: 'Resize right bar' })).toHaveAttribute('aria-valuenow', '320');
      expect(prefs(c).panelWidths).toEqual({ sidebar: 400, dock: 640 });

      act(() => setWidth(1600));
      expect(screen.getByRole('separator', { name: 'Resize right bar' })).toHaveAttribute('aria-valuemax', '640');
      expect(screen.getByRole('separator', { name: 'Resize right bar' })).toHaveAttribute('aria-valuenow', '640');
    });
  });
});
