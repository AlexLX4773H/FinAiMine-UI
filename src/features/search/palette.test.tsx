import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TopBar } from '../../app/layout/TopBar';
import type { FundsResponse, SearchResponse, StocksResponse } from '../../data/contract';
import { createSampleSource } from '../../data/sample/generate';
import { createPrefsController, type PrefsController } from '../../lib/prefs/controller';
import { DEFAULTS, type WatchItem } from '../../lib/prefs/schema';
import type { PrefsStore } from '../../lib/prefs/store';
import { PrefsContext } from '../../lib/prefs/usePref';
import NotFound from '../../pages/NotFound';
import type { ChatSource } from '../../data/chat/types';
import { MODEL_OFFLINE_SHORT } from '../assistant/copy';
import { resetChatRuns } from '../assistant/ChatRunProvider';
import { spySource } from '../assistant/assistantTestKit';
import { renderApp, setWidth } from '../../test/harness';
import { WatchlistPanel } from '../watchlist/WatchlistPanel';
import { useRecordRecent } from './useRecordRecent';

const source = vi.hoisted(() => ({
  me: vi.fn(),
  overview: vi.fn(),
  stocks: vi.fn(),
  funds: vi.fn(),
  search: vi.fn(),
}));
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

const stock = (id: string): WatchItem => ({ kind: 'stock', id });
const fund = (id: string): WatchItem => ({ kind: 'fund', id });

const GO_PLACEHOLDER = 'Search stocks, funds and pages';
const ADD_PLACEHOLDER = 'Add to watchlist…';
const NIFTY_FUND = '900103';

let stocksData: StocksResponse;
let fundsData: FundsResponse;
let sampleSource: ReturnType<typeof createSampleSource>;

beforeAll(async () => {
  sampleSource = createSampleSource();
  [stocksData, fundsData] = await Promise.all([sampleSource.stocks(), sampleSource.funds()]);
});

let controller: PrefsController | null = null;

/** Saved state: the given watchlist and recent list, defaults for everything else. */
function storeWith(watch: WatchItem[], recent: WatchItem[]): PrefsStore {
  return {
    get: async (key) => {
      if (key === 'watchlist') return { value: { items: watch }, version: 1 } as never;
      if (key === 'prefs') return { value: { ...DEFAULTS.prefs, recent }, version: 1 } as never;
      return { value: null, version: 0 };
    },
    put: async (_key, _value, version) => version + 1,
  };
}

function Where() {
  const { pathname, search } = useLocation();
  return <output aria-label="Location">{pathname + search}</output>;
}

interface MountOptions {
  width?: number;
  path?: string;
  watch?: WatchItem[];
  recent?: WatchItem[];
  ui?: ReactNode;
  chatSource?: ChatSource;
}

async function mount({ width = 1500, path = '/', watch = [], recent = [], ui, chatSource }: MountOptions = {}) {
  setWidth(width);
  controller = createPrefsController(storeWith(watch, recent));
  const view = await renderApp(
    <>
      <TopBar />
      <input aria-label="Notes" />
      {ui}
      <Where />
    </>,
    { controller, path, chatSource },
  );
  return { ...view, user: userEvent.setup() };
}

const saved = () => controller!.snapshot('watchlist').value.items;
const pathname = () => screen.getByLabelText('Location').textContent;
const openWithKeys = (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Control>}k{/Control}');
const palette = () => screen.getByRole('dialog');
const searchBox = () => screen.getByRole('combobox');
const ctrlEnter = (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Control>}{Enter}{/Control}');
const option = (name: RegExp | string) => screen.findByRole('option', { name });
const noPalette = () => expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

beforeEach(() => {
  env.dataMode = 'api';
  source.me.mockReset().mockResolvedValue({ username: 'alex', role: 'admin', predictions: true });
  source.overview.mockReset().mockResolvedValue({ as_of: '2026-12-09' });
  source.stocks.mockReset().mockImplementation(async () => stocksData);
  source.funds.mockReset().mockImplementation(async () => fundsData);
  source.search.mockReset().mockImplementation((q: string) => sampleSource.search(q));
});

afterEach(() => {
  act(() => {
    resetChatRuns();
  });
  controller?.dispose();
  controller = null;
});

describe('opening', () => {
  it('Ctrl K opens from a text field; / does not', async () => {
    const { user } = await mount();
    const notes = screen.getByRole('textbox', { name: 'Notes' });

    await user.click(notes);
    await user.keyboard('/');
    noPalette();
    expect(notes).toHaveValue('/');

    await openWithKeys(user);
    expect(palette()).toBeInTheDocument();
    expect(searchBox()).toHaveAttribute('placeholder', GO_PLACEHOLDER);
    await user.keyboard('{Escape}');
    noPalette();

    // Outside a text field the slash opens it, and is not typed anywhere.
    await user.click(document.body);
    await user.keyboard('/');
    expect(palette()).toBeInTheDocument();
    expect(searchBox()).toHaveValue('');
  });

  it('opens from the top bar search button and Esc returns focus to it', async () => {
    const { user } = await mount();
    const opener = screen.getByRole('button', { name: /^Search stocks & funds/ });
    await user.click(opener);
    expect(searchBox()).toBeInTheDocument();
    expect(searchBox()).toHaveFocus();
    await user.keyboard('{Escape}');
    noPalette();
    expect(opener).toHaveFocus();
  });

  it('labels its search field and names the dialog', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    expect(screen.getByRole('combobox', { name: GO_PLACEHOLDER })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: GO_PLACEHOLDER })).toBeInTheDocument();
  });

  it('opening it again while it is open does not stack a second dialog', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    await openWithKeys(user);
    await user.keyboard('/');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(searchBox()).toHaveValue('/');
  });

  it('has a Cancel button, for screens with no Esc key', async () => {
    const { user } = await mount({ width: 390 });
    const opener = screen.getByRole('button', { name: 'Search' });
    await user.click(opener);
    // Its media query is not evaluated here, so the stylesheet counts it as hidden.
    fireEvent.click(within(palette()).getByText('Cancel'));
    noPalette();
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('clears the query when it closes', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('tcs');
    expect(searchBox()).toHaveValue('tcs');
    await user.keyboard('{Escape}');
    await openWithKeys(user);
    expect(searchBox()).toHaveValue('');
  });

  const notFoundThenStock = (
    <Routes>
      <Route path="*" element={<NotFound />} />
      <Route path="/stocks/:symbol" element={<p>Stock page</p>} />
    </Routes>
  );

  it('returns focus to the top bar search when the control that opened it has gone', async () => {
    const { user } = await mount({ path: '/nowhere', ui: notFoundThenStock });
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.keyboard('tcs');
    await option(/Tata Consultancy Services/);
    await user.keyboard('{Enter}');
    expect(screen.getByText('Stock page')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Search' })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Search stocks & funds/ })).toHaveFocus());
  });

  it('returns focus to the page when there is no top bar search either', async () => {
    setWidth(1500);
    controller = createPrefsController(storeWith([], []));
    await renderApp(<main tabIndex={-1}>{notFoundThenStock}</main>, { controller, path: '/nowhere' });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.keyboard('tcs');
    await option(/Tata Consultancy Services/);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
  });

  it("NotFound's Search button opens it in go mode", async () => {
    const { user } = await mount({ ui: <NotFound />, path: '/nowhere' });
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(searchBox()).toHaveAttribute('placeholder', GO_PLACEHOLDER);
  });
});

describe('searching and going', () => {
  it('Enter navigates to /stocks/RELIANCE', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('rel');
    const row = await option(/Reliance Industries/);
    expect(row).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    expect(pathname()).toBe('/stocks/RELIANCE');
    noPalette();
  });

  it('shows the stock row as symbol, name, close and day change, and the fund row as name and NAV', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('nif');
    const fundRow = await option(/ICICI Prudential Nifty 50 Index Fund/);
    expect(within(fundRow).getByText(/₹655\.2567/)).toBeInTheDocument();
    expect(within(fundRow).getByText(/\+0\.82%/)).toBeInTheDocument();

    await user.clear(searchBox());
    await user.keyboard('rel');
    const stockRow = await option(/Reliance Industries/);
    expect(within(stockRow).getByText('RELIANCE')).toBeInTheDocument();
    expect(within(stockRow).getByText('Reliance Industries')).toBeInTheDocument();
    expect(within(stockRow).getByText('₹2,433.02')).toBeInTheDocument();
    expect(within(stockRow).getByText(/\+1\.84%/)).toBeInTheDocument();
  });

  it('groups results as Index, Stocks, Funds, Pages and Ask in that order', async () => {
    source.search.mockResolvedValue({
      results: [
        { kind: 'fund', id: '900103', name: 'Nifty Fund', last: 10, ret_1d_pct: 0.5 },
        { kind: 'stock', id: 'NIFTYBEES', name: 'Nifty Stock', last: 20, ret_1d_pct: 0.1 },
        { kind: 'index', id: 'nifty50', name: 'NIFTY 50', last: 26746.05, ret_1d_pct: 0.83 },
      ],
    } satisfies SearchResponse);
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('s');
    await option(/Nifty Fund/);
    const headings = Array.from(palette().querySelectorAll('[cmdk-group-heading]')).map((h) => h.textContent);
    expect(headings).toEqual(['Index', 'Stocks', 'Funds', 'Pages', 'Ask']);
  });

  it('the Index result goes to Markets, where the Nifty 50 lives', async () => {
    const { user } = await mount({ path: '/news' });
    await openWithKeys(user);
    await user.keyboard('nifty');
    const row = await option(/NIFTY 50/);
    expect(row).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    expect(pathname()).toBe('/');
  });

  it('a non-main Index result opens Markets with ?index=<id>', async () => {
    source.search.mockResolvedValue({
      results: [
        { kind: 'index', id: 'niftybank', name: 'Bank Nifty', last: 52500, ret_1d_pct: 0.96 },
        { kind: 'index', id: 'sensex', name: 'SENSEX', last: 81500, ret_1d_pct: -0.61 },
      ],
    } satisfies SearchResponse);
    const { user } = await mount({ path: '/news' });
    await openWithKeys(user);
    await user.keyboard('bank nifty');
    const bankRow = await option(/Bank Nifty/);
    expect(bankRow).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    expect(pathname()).toBe('/?index=niftybank');

    await openWithKeys(user);
    await user.keyboard('sensex');
    await user.click(await option(/SENSEX/));
    expect(pathname()).toBe('/?index=sensex');
  });

  it('lists the pages that match, Assistant among them', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('n');
    await user.click(await option('News'));
    expect(pathname()).toBe('/news');
  });

  it('offers every page for an empty query, Tracking and Assistant included and Watchlist only on mobile', async () => {
    const desktop = await mount();
    await openWithKeys(desktop.user);
    const labels = () => screen.getAllByRole('option').map((o) => o.textContent);
    expect(labels()).toEqual(['Markets', 'My Portfolio', 'Stocks', 'Funds', 'Funds Calculator', 'News', 'Tracking', 'Assistant']);
    await desktop.user.click(await option('Assistant'));
    expect(pathname()).toBe('/assistant');
    desktop.unmount();
    controller?.dispose();

    const mobile = await mount({ width: 390 });
    await openWithKeys(mobile.user);
    expect(labels()).toEqual(['Markets', 'My Portfolio', 'Stocks', 'Funds', 'Funds Calculator', 'News', 'Tracking', 'Assistant', 'Watchlist']);
  });

  it('the palette offers to ask and the ask entry sends', async () => {
    const chatSource = spySource();
    const { user } = await mount({ chatSource });
    await openWithKeys(user);
    // Nothing to ask while nothing is typed.
    expect(screen.queryByRole('option', { name: /^Ask the assistant/ })).toBeNull();

    await user.keyboard('what does delivery mean');
    const ask = await option('Ask the assistant: "what does delivery mean"');
    // It is the last row, so Enter on a typed stock still opens the stock, not the assistant.
    const rows = screen.getAllByRole('option');
    expect(rows[rows.length - 1]).toBe(ask);

    await user.click(ask);
    noPalette();
    // A new chat is made, the question goes into it as its first message, and the page follows.
    await waitFor(() => expect(pathname()).toBe('/assistant/sample-chat-1'));
    expect(chatSource.createSession).toHaveBeenCalledWith(null);
    expect(chatSource.send).toHaveBeenCalledWith('sample-chat-1', 'what does delivery mean', null, expect.any(AbortSignal));
  });

  it('Enter on a typed stock opens the stock and asks nothing', async () => {
    const chatSource = spySource();
    const { user } = await mount({ chatSource });
    await openWithKeys(user);
    await user.keyboard('rel');
    await option(/RELIANCE/);
    await option(/^Ask the assistant: "rel"$/);
    await user.keyboard('{Enter}');
    expect(pathname()).toBe('/stocks/RELIANCE');
    expect(chatSource.send).not.toHaveBeenCalled();
    expect(chatSource.createSession).not.toHaveBeenCalled();
  });

  it('keeps the no-match note when only the ask entry is left', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('zzzz');
    await option('Ask the assistant: "zzzz"');
    expect(await screen.findByText(/No stock or fund matches 'zzzz'/)).toBeInTheDocument();
  });

  it('disables the ask entry with a description when the model is offline', async () => {
    const chatSource = spySource({
      status: async () => ({ provider: 'ollama', model: 'qwen3.8:latest', available: false, loaded: false }),
    });
    const { user } = await mount({ chatSource });
    await openWithKeys(user);
    await user.keyboard('zzzz');

    const ask = await option(/Ask the assistant: "zzzz"/);
    expect(ask).toHaveAttribute('aria-disabled', 'true');
    expect(ask).toHaveAttribute('aria-selected', 'false');
    expect(within(ask).getByText(MODEL_OFFLINE_SHORT)).toBeInTheDocument();

    await user.click(ask);
    await user.keyboard('{Enter}');
    expect(chatSource.createSession).not.toHaveBeenCalled();
    expect(chatSource.send).not.toHaveBeenCalled();
    expect(palette()).toBeInTheDocument();
    expect(pathname()).toBe('/');
  });

  it('skips the disabled ask entry when moving through results with ArrowDown', async () => {
    const chatSource = spySource({
      status: async () => ({ provider: 'ollama', model: 'qwen3.8:latest', available: false, loaded: false }),
    });
    const { user } = await mount({ chatSource });
    await openWithKeys(user);
    await user.keyboard('rel');

    const stockRow = await option(/RELIANCE/);
    const ask = await option(/Ask the assistant: "rel"/);
    expect(stockRow).toHaveAttribute('aria-selected', 'true');
    expect(ask).toHaveAttribute('aria-disabled', 'true');

    await user.keyboard('{ArrowDown}');
    expect(ask).toHaveAttribute('aria-selected', 'false');
    await user.keyboard('{Enter}');
    expect(chatSource.createSession).not.toHaveBeenCalled();
    expect(chatSource.send).not.toHaveBeenCalled();
  });

  it('offers no ask in the add-to-watchlist mode', async () => {
    const { user } = await mount({ ui: <WatchlistPanel /> });
    await user.click(screen.getByRole('button', { name: 'Add to watchlist' }));
    await user.keyboard('tcs');
    await option(/Tata Consultancy Services/);
    expect(screen.queryByRole('option', { name: /^Ask the assistant/ })).toBeNull();
  });

  it('shows a quiet loading line while it searches', async () => {
    let finish!: (value: SearchResponse) => void;
    source.search.mockImplementation(() => new Promise<SearchResponse>((resolve) => (finish = resolve)));
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('rel');
    // Shown from the first keystroke, through the pause and the request.
    expect(await screen.findByText('Searching…')).toBeInTheDocument();
    await waitFor(() => expect(source.search).toHaveBeenCalledWith('rel'));
    expect(screen.getByText('Searching…')).toBeInTheDocument();
    await act(async () => finish({ results: [] }));
    await waitFor(() => expect(screen.queryByText('Searching…')).not.toBeInTheDocument());
  });

  it('says so, in fixed copy, when the search fails', async () => {
    source.search.mockRejectedValue(new Error('boom'));
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('rel');
    expect(await screen.findByText("Search isn't available right now. Try again in a moment.")).toBeInTheDocument();
    expect(screen.queryByText(/boom/)).not.toBeInTheDocument();
  });

  it('renders names as text, never as markup', async () => {
    const name = '<img src=x onerror=alert(1)> Evil Ltd';
    source.search.mockResolvedValue({ results: [{ kind: 'stock', id: 'EVIL', name, last: 1, ret_1d_pct: 0 }] });
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('evil');
    const row = await option(/Evil Ltd/);
    expect(within(row).getByText(name)).toBeInTheDocument();
    expect(document.body.querySelector('img')).toBeNull();
  });

  it('waits for a pause in typing before it asks the server', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('relia');
    await option(/Reliance Industries/);
    expect(source.search.mock.calls.map(([q]) => q)).toEqual(['relia']);
  });
});

describe('what Enter means while results are on the way', () => {
  it('opens the top result, not a Page that matched sooner', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('fu');
    const top = (await sampleSource.search('fu')).results[0];
    expect(top.kind).toBe('fund');
    await option(new RegExp(top.name));
    // The Page matching "fu" comes after the results, then the ask row; the highlight is on the first row.
    const rows = screen.getAllByRole('option');
    expect(rows[0]).toHaveAttribute('aria-selected', 'true');
    expect(rows[rows.length - 2]).toHaveTextContent('Funds');
    expect(rows[rows.length - 1]).toHaveTextContent('Ask the assistant: "fu"');
    await user.keyboard('{Enter}');
    expect(pathname()).toBe(`/funds/${top.id}`);
  });

  it('does nothing on Enter while the search is still waiting out the pause', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    // The pause is a timer, so it is held still: Enter comes while it is running, however slow this machine is.
    // (Events are fired directly: user-event waits on a real timer, which a held clock never gives it.)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.change(searchBox(), { target: { value: 'fu' } });
      fireEvent.keyDown(searchBox(), { key: 'Enter', code: 'Enter' });
      expect(pathname()).toBe('/');
      expect(palette()).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: 'Funds' })).not.toBeInTheDocument();
      // The pause ends and the answer comes, on the same held clock.
      for (let step = 0; step < 20 && screen.queryAllByRole('option', { name: /Fund/ }).length === 0; step++) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(100);
        });
      }
      expect(screen.getAllByRole('option', { name: /Fund/ }).length).toBeGreaterThan(0);
      expect(pathname()).toBe('/');
    } finally {
      vi.useRealTimers();
    }
  });

  it('never shows a slow answer for words that have since changed', async () => {
    const answers = new Map<string, (value: SearchResponse) => void>();
    source.search.mockImplementation((q: string) => new Promise<SearchResponse>((resolve) => answers.set(q, resolve)));
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('r');
    await waitFor(() => expect(answers.has('r')).toBe(true));
    await user.keyboard('e');
    await waitFor(() => expect(answers.has('re')).toBe(true));
    await act(async () => answers.get('re')!(await sampleSource.search('re')));
    await option(/Reliance Industries/);
    // The answer for "r" lands last.
    await act(async () =>
      answers.get('r')!({ results: [{ kind: 'stock', id: 'RSTOCK', name: 'Late Answer Ltd', last: 1, ret_1d_pct: 0 }] }),
    );
    expect(screen.queryByText('Late Answer Ltd')).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Reliance Industries/ })).toBeInTheDocument();
  });

  it('opens a symbol with an ampersand by its encoded address', async () => {
    source.search.mockResolvedValue({ results: [{ kind: 'stock', id: 'M&M', name: 'Mahindra', last: 1, ret_1d_pct: 0 }] });
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('m');
    await option(/Mahindra/);
    await user.keyboard('{Enter}');
    expect(pathname()).toBe('/stocks/M%26M');
  });
});

describe('no match', () => {
  it('no match copy includes counts', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('xyz');
    expect(
      await screen.findByText("No stock or fund matches 'xyz'. FinAiMine tracks the Nifty 50 and 8 funds."),
    ).toBeInTheDocument();
  });

  it('drops the numbers, rather than showing 0 funds, while the fund count loads', async () => {
    source.funds.mockImplementation(() => new Promise(() => undefined));
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('xyz');
    expect(await screen.findByText("No stock or fund matches 'xyz'.")).toBeInTheDocument();
    expect(palette()).not.toHaveTextContent(/\b0 funds/);
    expect(palette()).not.toHaveTextContent('FinAiMine tracks');
  });
});

describe('recent', () => {
  it('empty query shows recent', async () => {
    const recent = [stock('TCS'), fund(NIFTY_FUND), stock('GONE'), stock('RELIANCE'), fund('555'), stock('INFY')];
    const { user } = await mount({ recent });
    await openWithKeys(user);
    expect(screen.getByText('Recent')).toBeInTheDocument();
    const rows = within(screen.getByRole('listbox')).getAllByRole('option');
    const recents = rows.slice(0, 5);
    expect(recents[0]).toHaveTextContent('Tata Consultancy Services');
    expect(recents[1]).toHaveTextContent('ICICI Prudential Nifty 50 Index Fund - Direct Plan - Growth');
    // An id the data does not know shows as the id.
    expect(recents[2]).toHaveTextContent('GONE');
    expect(recents[3]).toHaveTextContent('Reliance Industries');
    expect(recents[4]).toHaveTextContent('555');
    expect(screen.queryByText('Infosys')).not.toBeInTheDocument();
    expect(source.search).not.toHaveBeenCalled();
  });

  it('opens a recent item', async () => {
    const { user } = await mount({ recent: [fund(NIFTY_FUND)] });
    await openWithKeys(user);
    await user.click(await option(/ICICI Prudential Nifty 50/));
    expect(pathname()).toBe(`/funds/${NIFTY_FUND}`);
  });

  describe('useRecordRecent', () => {
    function hook(initial: WatchItem[] = []) {
      controller = createPrefsController(storeWith([], initial));
      const wrapper = ({ children }: { children: ReactNode }) => (
        <PrefsContext.Provider value={controller}>{children}</PrefsContext.Provider>
      );
      return (kind: 'stock' | 'fund', id: string) => renderHook(() => useRecordRecent(kind, id), { wrapper });
    }
    const recent = () => controller!.snapshot('prefs').value.recent;
    const settle = () => act(async () => void (await Promise.resolve()));

    it('useRecordRecent keeps 5 unique items, newest first', async () => {
      const record = hook();
      for (const id of ['A', 'B', 'C', 'D', 'E', 'F']) record('stock', id);
      await settle();
      expect(recent()).toEqual([stock('F'), stock('E'), stock('D'), stock('C'), stock('B')]);

      // Seeing one again moves it to the front instead of adding it twice.
      record('stock', 'C');
      await settle();
      expect(recent()).toEqual([stock('C'), stock('F'), stock('E'), stock('D'), stock('B')]);

      // A fund with the same id is a different item.
      record('fund', 'C');
      await settle();
      expect(recent()).toEqual([fund('C'), stock('C'), stock('F'), stock('E'), stock('D')]);
    });

    it('builds on the saved list, not on the defaults it started with', async () => {
      const record = hook([stock('X'), stock('Y')]);
      record('fund', '1'); // recorded before the saved list has arrived
      await settle();
      expect(recent()).toEqual([fund('1'), stock('X'), stock('Y')]);
    });
  });
});

describe('watchlist from the palette', () => {
  it('Ctrl Enter toggles watchlist', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('tcs');
    const row = await option(/Tata Consultancy Services/);
    expect(within(row).queryByText('On watchlist')).not.toBeInTheDocument();

    await ctrlEnter(user);
    expect(saved()).toEqual([stock('TCS')]);
    // The palette stays open and the row's star fills in place.
    expect(palette()).toBeInTheDocument();
    expect(within(await option(/Tata Consultancy Services/)).getByText('On watchlist')).toBeInTheDocument();
    expect(pathname()).toBe('/');

    await ctrlEnter(user);
    expect(saved()).toEqual([]);
    expect(within(await option(/Tata Consultancy Services/)).queryByText('On watchlist')).not.toBeInTheDocument();
    expect(palette()).toBeInTheDocument();
  });

  it('Ctrl Enter decides from what the row shows, not from a flip of the list', async () => {
    const { user } = await mount({ watch: [stock('TCS')] });
    await openWithKeys(user);
    await user.keyboard('tcs');
    expect(within(await option(/Tata Consultancy Services/)).getByText('On watchlist')).toBeInTheDocument();
    await ctrlEnter(user);
    expect(saved()).toEqual([]);
    // Pressing it twice quickly is add after remove; each press says what it wants.
    await ctrlEnter(user);
    await ctrlEnter(user);
    expect(saved()).toEqual([]);
  });

  it('Meta Enter adds too', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('tcs');
    await option(/Tata Consultancy Services/);
    await user.keyboard('{Meta>}{Enter}{/Meta}');
    expect(saved()).toEqual([stock('TCS')]);
    expect(palette()).toBeInTheDocument();
  });

  it('Ctrl Enter on a Page does nothing, and does not open it', async () => {
    const { user } = await mount({ path: '/news' });
    await openWithKeys(user);
    expect(await option('Markets')).toHaveAttribute('aria-selected', 'true');
    await ctrlEnter(user);
    expect(saved()).toEqual([]);
    expect(pathname()).toBe('/news');
    expect(palette()).toBeInTheDocument();
  });

  it('Ctrl Enter on a fund adds it, and does nothing on the Index or a page', async () => {
    const { user } = await mount();
    await openWithKeys(user);
    await user.keyboard('nif');
    await option(/^NIFTY 50Index/);
    await ctrlEnter(user);
    expect(saved()).toEqual([]);

    await user.keyboard('{ArrowDown}');
    expect(await option(/^Bank NiftyIndex/)).toHaveAttribute('aria-selected', 'true');
    await ctrlEnter(user);
    expect(saved()).toEqual([]);

    await user.keyboard('{ArrowDown}');
    expect(await option(/ICICI Prudential Nifty 50/)).toHaveAttribute('aria-selected', 'true');
    await ctrlEnter(user);
    expect(saved()).toEqual([fund(NIFTY_FUND)]);
    expect(palette()).toBeInTheDocument();
  });

  it('+ Add opens the palette in add mode and Enter adds instead of navigating', async () => {
    const { user } = await mount({ ui: <WatchlistPanel /> });
    await user.click(screen.getByRole('button', { name: 'Add to watchlist' }));
    expect(searchBox()).toHaveAttribute('placeholder', ADD_PLACEHOLDER);
    // Pages cannot be added, so none are offered.
    expect(within(palette()).queryByText('Pages')).not.toBeInTheDocument();
    expect(within(palette()).queryByRole('option', { name: 'Markets' })).not.toBeInTheDocument();

    await user.keyboard('tcs');
    await option(/Tata Consultancy Services/);
    await user.keyboard('{Enter}');
    expect(saved()).toEqual([stock('TCS')]);
    expect(pathname()).toBe('/');
    noPalette();
  });

  it('add mode leaves out the Index, and Enter on a stock already watched only closes', async () => {
    const { user } = await mount({ ui: <WatchlistPanel />, watch: [stock('TCS')] });
    await user.click(screen.getByRole('button', { name: 'Add to watchlist' }));
    await user.keyboard('nif');
    await option(/ICICI Prudential Nifty 50/);
    expect(screen.queryByRole('option', { name: /^NIFTY 50/ })).not.toBeInTheDocument();
    await user.clear(searchBox());

    await user.keyboard('tcs');
    expect(within(await option(/Tata Consultancy Services/)).getByText('On watchlist')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(saved()).toEqual([stock('TCS')]);
    noPalette();
  });

  it('add mode with nothing recent says what to type', async () => {
    const { user } = await mount({ ui: <WatchlistPanel /> });
    await user.click(screen.getByRole('button', { name: 'Add to watchlist' }));
    expect(screen.getByText('Type a stock or fund name to add it.')).toBeInTheDocument();
    await user.keyboard('t');
    expect(screen.queryByText('Type a stock or fund name to add it.')).not.toBeInTheDocument();
  });

  it('add mode with recent items shows them instead of the hint', async () => {
    const { user } = await mount({ ui: <WatchlistPanel />, recent: [stock('TCS')] });
    await user.click(screen.getByRole('button', { name: 'Add to watchlist' }));
    expect(await option(/Tata Consultancy Services/)).toBeInTheDocument();
    expect(screen.queryByText('Type a stock or fund name to add it.')).not.toBeInTheDocument();
  });

  it('opening it with Ctrl K while it is open in add mode switches to search', async () => {
    const { user } = await mount({ ui: <WatchlistPanel /> });
    await user.click(screen.getByRole('button', { name: 'Add to watchlist' }));
    await openWithKeys(user);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(searchBox()).toHaveAttribute('placeholder', GO_PLACEHOLDER);
  });
});
