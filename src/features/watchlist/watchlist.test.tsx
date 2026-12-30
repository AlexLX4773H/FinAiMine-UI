import { act, createEvent, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dock } from '../../app/layout/Dock';
import { DockProvider } from '../../app/layout/DockContext';
import skeletonStyles from '../../components/Skeleton.module.css';
import { Star } from '../../components/Star';
import { ConflictError } from '../../data/errors';
import type { FundsResponse, MarketOverview, StocksResponse } from '../../data/contract';
import { createSampleSource } from '../../data/sample/generate';
import { createPrefsController, type PrefsController } from '../../lib/prefs/controller';
import type { WatchItem } from '../../lib/prefs/schema';
import type { PrefsStore } from '../../lib/prefs/store';
import { PrefsContext } from '../../lib/prefs/usePref';
import Watchlist from '../../pages/Watchlist';
import { renderApp, setWidth } from '../../test/harness';
import { useWatchlist } from './useWatchlist';
import { WatchlistPanel } from './WatchlistPanel';

const source = vi.hoisted(() => ({ stocks: vi.fn(), funds: vi.fn(), overview: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const DASH = '—';
const EMPTY_COPY = 'Your watchlist is empty. Star any stock or fund to keep it here.';

const stock = (id: string): WatchItem => ({ kind: 'stock', id });
const fund = (id: string): WatchItem => ({ kind: 'fund', id });

let stocksData: StocksResponse;
let fundsData: FundsResponse;
let overviewData: MarketOverview;

beforeAll(async () => {
  const sample = createSampleSource();
  [stocksData, fundsData, overviewData] = await Promise.all([sample.stocks(), sample.funds(), sample.overview()]);
});

let controller: PrefsController | null = null;

/** A store holding the given list (or nothing saved), whose first read can be held back. */
function storeWith(items: WatchItem[] | null, hold?: Promise<void>): PrefsStore {
  return {
    get: async () => {
      await hold;
      return (items === null ? { value: null, version: 0 } : { value: { items }, version: 1 }) as never;
    },
    put: async (_key, _value, version) => version + 1,
  };
}

async function mount(items: WatchItem[] | null, options: { variant?: 'dock' | 'page'; palette?: { open: () => void } } = {}) {
  controller = createPrefsController(storeWith(items));
  const view = await renderApp(<WatchlistPanel variant={options.variant} />, { controller, palette: options.palette });
  return { ...view, user: userEvent.setup() };
}

const saved = () => controller!.snapshot('watchlist').value.items;
const list = () => screen.getByRole('list', { name: 'Watchlist' });
const rows = () => within(list()).getAllByRole('listitem');
const labelOf = (li: HTMLElement) => li.querySelector('[data-part="label"]')?.textContent;
const labels = () => rows().map(labelOf);
const rowFor = (label: string) => rows().find((li) => labelOf(li) === label)!;
const status = () => screen.getByRole('status', { name: 'Watchlist changes' });

beforeEach(() => {
  setWidth(1500);
  source.stocks.mockReset().mockImplementation(async () => stocksData);
  source.funds.mockReset().mockImplementation(async () => fundsData);
  source.overview.mockReset().mockImplementation(async () => overviewData);
});

afterEach(() => {
  controller?.dispose();
  controller = null;
});

describe('useWatchlist', () => {
  function hookWith(items: WatchItem[] | null) {
    controller = createPrefsController(storeWith(items));
    const wrapper = ({ children }: { children: ReactNode }) => (
      <PrefsContext.Provider value={controller}>{children}</PrefsContext.Provider>
    );
    return renderHook(() => useWatchlist(), { wrapper });
  }
  const settle = () => act(async () => void (await Promise.resolve()));

  it('add then remove', async () => {
    const { result } = hookWith(null);
    await settle();
    expect(result.current.items).toEqual([]);

    act(() => {
      expect(result.current.add('stock', 'TCS')).toBe(true);
    });
    expect(result.current.items).toEqual([stock('TCS')]);
    expect(result.current.has('stock', 'TCS')).toBe(true);
    // A fund with the same id is a different item.
    expect(result.current.has('fund', 'TCS')).toBe(false);
    expect(saved()).toEqual([stock('TCS')]);

    act(() => {
      expect(result.current.remove('stock', 'TCS')).toBe(true);
    });
    expect(result.current.items).toEqual([]);
    expect(result.current.has('stock', 'TCS')).toBe(false);
  });

  it('reports whether a call changed the list', async () => {
    const { result } = hookWith([stock('A'), stock('B')]);
    await settle();
    act(() => {
      expect(result.current.add('stock', 'A')).toBe(false);
      expect(result.current.remove('stock', 'Z')).toBe(false);
      expect(result.current.move(0, -1)).toBe(false);
      expect(result.current.move(9, 1)).toBe(false);
      expect(result.current.move(0, 1)).toBe(true);
    });
  });

  it('add and remove can be repeated without changing the result', async () => {
    const { result } = hookWith([stock('TCS')]);
    await settle();
    act(() => {
      result.current.add('stock', 'TCS');
      result.current.add('stock', 'INFY');
      result.current.add('stock', 'INFY');
    });
    expect(result.current.items).toEqual([stock('TCS'), stock('INFY')]);
    act(() => {
      result.current.remove('stock', 'INFY');
      result.current.remove('stock', 'INFY');
      result.current.remove('fund', 'NOPE');
    });
    expect(result.current.items).toEqual([stock('TCS')]);
  });

  it('move shifts by the delta and clamps at both ends', async () => {
    const { result } = hookWith([stock('A'), stock('B'), stock('C')]);
    await settle();
    act(() => void result.current.move(0, 1));
    expect(result.current.items.map((i) => i.id)).toEqual(['B', 'A', 'C']);
    act(() => void result.current.move(1, 5));
    expect(result.current.items.map((i) => i.id)).toEqual(['B', 'C', 'A']);
    act(() => void result.current.move(2, -9));
    expect(result.current.items.map((i) => i.id)).toEqual(['A', 'B', 'C']);
    act(() => void result.current.move(0, -1));
    expect(result.current.items.map((i) => i.id)).toEqual(['A', 'B', 'C']);
  });

  it('move ignores an index that is not in the list', async () => {
    const { result } = hookWith([stock('A'), stock('B')]);
    await settle();
    act(() => {
      result.current.move(-1, 1);
      result.current.move(2, -1);
      result.current.move(0.5, 1);
    });
    expect(result.current.items.map((i) => i.id)).toEqual(['A', 'B']);
  });

  it('shows each saved item once and drops anything that is not an item', async () => {
    controller = createPrefsController({
      get: async () => ({
        value: { items: [stock('TCS'), stock('TCS'), { kind: 'bond', id: 'X' }, { kind: 'fund' }, null, fund('119')] },
        version: 1,
      }),
      put: async (_k: unknown, _v: unknown, version: number) => version + 1,
    } as unknown as PrefsStore);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <PrefsContext.Provider value={controller}>{children}</PrefsContext.Provider>
    );
    const { result } = renderHook(() => useWatchlist(), { wrapper });
    await settle();
    expect(result.current.items).toEqual([stock('TCS'), fund('119')]);
  });

  it('does nothing before the user is known', () => {
    const { result } = renderHook(() => useWatchlist());
    act(() => void result.current.add('stock', 'TCS'));
    expect(result.current.items).toEqual([]);
    expect(result.current.status).toBe('loading');
  });
});

describe('WatchlistPanel rows', () => {
  it('nifty row always first and not removable', async () => {
    const { user } = await mount([stock('TCS'), stock('INFY')]);
    expect(labels()).toEqual(['Nifty 50', 'TCS', 'INFY']);

    const nifty = rows()[0];
    expect(within(nifty).getByText('26,746.05')).toBeInTheDocument();
    expect(within(nifty).getByText('+0.83%')).toBeInTheDocument();
    // No menu, no link, not draggable: nothing on it can move or remove it.
    expect(within(nifty).queryByRole('button')).toBeNull();
    expect(within(nifty).queryByRole('link')).toBeNull();
    expect(nifty).not.toHaveAttribute('draggable', 'true');

    // The first item can't move up, so nothing can go above the Nifty.
    await user.click(screen.getByRole('button', { name: 'Actions for TCS' }));
    expect(screen.getByRole('menuitem', { name: 'Move up' })).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Escape}');

    // A move that would pass the top is clamped, and every route to it keeps the Nifty first.
    await user.click(screen.getByRole('button', { name: 'Actions for INFY' }));
    await user.click(screen.getByRole('menuitem', { name: 'Move up' }));
    await user.click(screen.getByRole('button', { name: 'Actions for INFY' }));
    expect(screen.getByRole('menuitem', { name: 'Move up' })).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Escape}');
    expect(labels()).toEqual(['Nifty 50', 'INFY', 'TCS']);
    expect(saved()).toEqual([stock('INFY'), stock('TCS')]);
  });

  it('shows name, last value and the day change as a link to the page', async () => {
    await mount([stock('TCS'), fund('900101')]);
    const tcs = stocksData.stocks.find((s) => s.symbol === 'TCS')!;
    const row = rowFor('TCS');
    expect(within(row).getByText(tcs.name)).toBeInTheDocument();
    expect(within(row).getByText(`₹${tcs.close!.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`)).toBeInTheDocument();
    expect(within(row).getByText(/^[+−]\d+\.\d\d%$/)).toHaveAttribute('data-direction');
    expect(within(row).getByRole('link')).toHaveAttribute('href', '/stocks/TCS');

    const axis = fundsData.funds.find((f) => f.code === '900101')!;
    const fundRow = rowFor(axis.name);
    expect(within(fundRow).getByText('₹49.9218')).toBeInTheDocument();
    expect(within(fundRow).getByRole('link')).toHaveAttribute('href', '/funds/900101');
  });

  it('encodes a symbol that is not URL-safe', async () => {
    await mount([stock('M&M')]);
    expect(within(rowFor('M&M')).getByRole('link')).toHaveAttribute('href', '/stocks/M%26M');
  });

  it('row shows — for null close', async () => {
    stocksData = {
      ...stocksData,
      stocks: stocksData.stocks.map((s) => (s.symbol === 'TCS' ? { ...s, close: null, ret_1d_pct: null } : s)),
    };
    await mount([stock('TCS'), stock('INFY')]);
    const row = rowFor('TCS');
    expect(within(row).getAllByText(DASH)).toHaveLength(2);
    expect(row).not.toHaveTextContent('₹0');
    expect(row).not.toHaveTextContent('0.00');
    expect(within(row).getAllByText(/^Not available:/).length).toBeGreaterThan(0);
    // A neighbour with data is unaffected.
    expect(within(rowFor('INFY')).queryByText(DASH)).toBeNull();
    // The dash is never a tab stop inside the link.
    expect(row.querySelector('[tabindex]')).toBeNull();
  });

  it('keeps an item the data no longer returns, with its id, dashes and a way to remove it', async () => {
    const { user } = await mount([stock('GONE'), stock('TCS')]);
    const row = rowFor('GONE');
    expect(within(row).getAllByText(DASH)).toHaveLength(2);
    expect(within(row).getByText(/no longer available/i)).toBeInTheDocument();
    expect(within(row).queryByRole('link')).toBeNull();

    await user.click(within(row).getByRole('button', { name: 'Actions for GONE' }));
    await user.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(labels()).toEqual(['Nifty 50', 'TCS']);
    expect(saved()).toEqual([stock('TCS')]);
  });

  it('draws the Nifty line under a stock only when the row is wide enough', async () => {
    const dock = await mount([stock('TCS')], { variant: 'dock' });
    expect(rowFor('TCS').querySelector('[data-series="stock"]')).not.toBeNull();
    expect(rowFor('TCS').querySelector('[data-series="nifty"]')).toBeNull();
    dock.unmount();

    await mount([stock('TCS')], { variant: 'page' });
    expect(rowFor('TCS').querySelector('[data-series="nifty"]')).not.toBeNull();
  });
});

describe('WatchlistPanel reordering', () => {
  it('move up/down reorders via keyboard menu', async () => {
    const { user } = await mount([stock('TCS'), stock('RELIANCE'), stock('INFY')]);

    const trigger = screen.getByRole('button', { name: 'Actions for RELIANCE' });
    trigger.focus();
    await user.keyboard('{Enter}');
    const menu = screen.getByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Move up', 'Move down', 'Remove']);
    expect(within(menu).getByRole('menuitem', { name: 'Move up' })).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(labels()).toEqual(['Nifty 50', 'RELIANCE', 'TCS', 'INFY']);
    expect(saved()).toEqual([stock('RELIANCE'), stock('TCS'), stock('INFY')]);
    expect(status()).toHaveTextContent('RELIANCE moved to position 2');
    // Focus stays with the moved row.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actions for RELIANCE' })).toHaveFocus());
    expect(rowFor('RELIANCE')).toContainElement(document.activeElement as HTMLElement);

    // Now first: Move up is off, and the keyboard lands on Move down.
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menuitem', { name: 'Move up' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: 'Move down' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(labels()).toEqual(['Nifty 50', 'TCS', 'RELIANCE', 'INFY']);
    expect(status()).toHaveTextContent('RELIANCE moved to position 3');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actions for RELIANCE' })).toHaveFocus());
  });

  it('turns off Move down on the last row', async () => {
    const { user } = await mount([stock('TCS'), stock('INFY')]);
    await user.click(screen.getByRole('button', { name: 'Actions for INFY' }));
    expect(screen.getByRole('menuitem', { name: 'Move down' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: 'Move up' })).not.toHaveAttribute('aria-disabled');
  });

  it('Escape leaves the list alone and returns to the row menu button', async () => {
    const { user } = await mount([stock('TCS'), stock('INFY')]);
    const trigger = screen.getByRole('button', { name: 'Actions for INFY' });
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(labels()).toEqual(['Nifty 50', 'TCS', 'INFY']);
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(status()).toBeEmptyDOMElement();
  });

  it('Remove drops the row, announces it and hands focus to the next row', async () => {
    const { user } = await mount([stock('TCS'), stock('RELIANCE'), stock('INFY')]);
    await user.click(screen.getByRole('button', { name: 'Actions for RELIANCE' }));
    await user.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(labels()).toEqual(['Nifty 50', 'TCS', 'INFY']);
    expect(saved()).toEqual([stock('TCS'), stock('INFY')]);
    expect(status()).toHaveTextContent('RELIANCE removed from watchlist');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actions for INFY' })).toHaveFocus());

    // The last row hands focus to the one before it; the only row, to + Add.
    await user.click(screen.getByRole('button', { name: 'Actions for INFY' }));
    await user.click(screen.getByRole('menuitem', { name: 'Remove' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actions for TCS' })).toHaveFocus());
    await user.click(screen.getByRole('button', { name: 'Actions for TCS' }));
    await user.click(screen.getByRole('menuitem', { name: 'Remove' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add to watchlist' })).toHaveFocus());
  });

  describe('drag and drop', () => {
    function drag(from: HTMLElement, to: HTMLElement, where: 'before' | 'after' = 'before') {
      const dataTransfer = { setData: vi.fn(), getData: vi.fn(), effectAllowed: '', dropEffect: '', types: ['application/x-finaimine-watch'] };
      fireEvent.dragStart(from, { dataTransfer });
      const over = createEvent.dragOver(to, { dataTransfer });
      // jsdom has no layout: every box is at 0, so 1 is below the middle and 0 is not.
      Object.defineProperty(over, 'clientY', { value: where === 'after' ? 1 : 0 });
      fireEvent(to, over);
      return {
        dataTransfer,
        drop: () => fireEvent.drop(to, { dataTransfer }),
        end: () => fireEvent.dragEnd(from, { dataTransfer }),
        over,
      };
    }

    it('moves a row to above another', async () => {
      await mount([stock('TCS'), stock('RELIANCE'), stock('INFY')]);
      const gesture = drag(rowFor('INFY'), rowFor('TCS'), 'before');
      expect(rowFor('TCS')).toHaveAttribute('data-drop', 'before');
      expect(gesture.over.defaultPrevented).toBe(true);
      gesture.drop();
      gesture.end();
      expect(labels()).toEqual(['Nifty 50', 'INFY', 'TCS', 'RELIANCE']);
      expect(saved()).toEqual([stock('INFY'), stock('TCS'), stock('RELIANCE')]);
      expect(status()).toHaveTextContent('INFY moved to position 2');
      expect(list().querySelector('[data-drop]')).toBeNull();
    });

    it('moves a row to below another', async () => {
      await mount([stock('TCS'), stock('RELIANCE'), stock('INFY')]);
      const gesture = drag(rowFor('TCS'), rowFor('INFY'), 'after');
      expect(rowFor('INFY')).toHaveAttribute('data-drop', 'after');
      gesture.drop();
      gesture.end();
      expect(saved()).toEqual([stock('RELIANCE'), stock('INFY'), stock('TCS')]);
    });

    it('dropping on the Nifty row puts the row first, never above the Nifty', async () => {
      await mount([stock('TCS'), stock('INFY')]);
      const nifty = rows()[0];
      const gesture = drag(rowFor('INFY'), nifty, 'before');
      expect(rowFor('TCS')).toHaveAttribute('data-drop', 'before');
      gesture.drop();
      gesture.end();
      expect(labels()).toEqual(['Nifty 50', 'INFY', 'TCS']);
    });

    it('leaves the list as it was when the row is dropped where it already is', async () => {
      await mount([stock('TCS'), stock('INFY')]);
      const gesture = drag(rowFor('TCS'), rowFor('INFY'), 'before');
      expect(list().querySelector('[data-drop]')).toBeNull();
      gesture.drop();
      gesture.end();
      expect(saved()).toEqual([stock('TCS'), stock('INFY')]);
      expect(status()).toBeEmptyDOMElement();
    });

    it('makes item rows draggable, the Nifty row not, and ignores a drag that starts there', async () => {
      await mount([stock('TCS'), stock('INFY')]);
      expect(rowFor('TCS')).toHaveAttribute('draggable', 'true');
      // The link inside would otherwise start its own drag of the address.
      expect(within(rowFor('TCS')).getByRole('link')).toHaveAttribute('draggable', 'false');
      const gesture = drag(rows()[0], rowFor('TCS'), 'before');
      gesture.drop();
      gesture.end();
      expect(labels()).toEqual(['Nifty 50', 'TCS', 'INFY']);
    });

    it('a drop does not move focus', async () => {
      await mount([stock('TCS'), stock('INFY')]);
      const add = screen.getByRole('button', { name: 'Add to watchlist' });
      add.focus();
      const gesture = drag(rowFor('INFY'), rowFor('TCS'), 'before');
      gesture.drop();
      gesture.end();
      expect(labels()).toEqual(['Nifty 50', 'INFY', 'TCS']);
      expect(add).toHaveFocus();
    });

    it('a drag that ends anywhere in the document does not leave the list in drag mode', async () => {
      await mount([stock('TCS'), stock('INFY')]);
      drag(rowFor('INFY'), rowFor('TCS'), 'before');
      expect(rowFor('INFY')).toHaveAttribute('data-dragging', 'true');
      // The end arrives somewhere other than the source row (which may even be gone).
      fireEvent.dragEnd(document.body);
      expect(list().querySelector('[data-dragging]')).toBeNull();
      expect(list().querySelector('[data-drop]')).toBeNull();
    });

    it('clears the marker when the drag is cancelled', async () => {
      await mount([stock('TCS'), stock('INFY')]);
      const gesture = drag(rowFor('INFY'), rowFor('TCS'), 'before');
      expect(list().querySelector('[data-drop]')).not.toBeNull();
      gesture.end();
      expect(list().querySelector('[data-drop]')).toBeNull();
      expect(labels()).toEqual(['Nifty 50', 'TCS', 'INFY']);
    });
  });
});

describe('WatchlistPanel empty state', () => {
  it('empty state shows copy and three largest by market cap', async () => {
    await mount([]);
    const copy = screen.getByText(EMPTY_COPY);
    expect(copy).toBeInTheDocument();
    // The star in the sentence is the icon the toggle draws, not a text character; the word "Star" says it to a screen reader.
    expect(copy.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(copy.textContent).not.toMatch(/[\u2606\u2605]/);
    const suggestions = screen.getAllByRole('button', { name: /^Add .* to watchlist$/ }).filter((b) => b.getAttribute('aria-pressed') !== null);
    expect(suggestions.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Add ULTRACEMCO to watchlist',
      'Add POWERGRID to watchlist',
      'Add HCLTECH to watchlist',
    ]);
    // The Nifty stays pinned above the invitation.
    expect(labels()).toEqual(['Nifty 50']);
  });

  it('leaves out a stock with no market cap', async () => {
    stocksData = {
      ...stocksData,
      stocks: stocksData.stocks.map((s) => (s.symbol === 'ULTRACEMCO' ? { ...s, market_cap: null } : s)),
    };
    await mount([]);
    expect(screen.getByRole('button', { name: 'Add TRENT to watchlist' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add ULTRACEMCO to watchlist' })).toBeNull();
  });

  it('a suggestion adds that stock, and focus goes to its row', async () => {
    const { user } = await mount([]);
    await user.click(screen.getByRole('button', { name: 'Add POWERGRID to watchlist' }));
    expect(saved()).toEqual([stock('POWERGRID')]);
    expect(labels()).toEqual(['Nifty 50', 'POWERGRID']);
    expect(screen.queryByText(EMPTY_COPY)).toBeNull();
    expect(status()).toHaveTextContent('POWERGRID added to watchlist');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actions for POWERGRID' })).toHaveFocus());
  });

  it('does not flash the empty state while the saved list is still loading', async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => (release = resolve));
    controller = createPrefsController(storeWith([stock('TCS')], hold));
    await renderApp(<WatchlistPanel />, { controller });
    expect(screen.queryByText(EMPTY_COPY)).toBeNull();
    expect(document.querySelectorAll(`.${skeletonStyles.skeleton}`).length).toBeGreaterThan(0);
    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(labels()).toEqual(['Nifty 50', 'TCS']);
  });
});

describe('WatchlistPanel add and states', () => {
  it('+ Add opens the palette in add mode', async () => {
    const open = vi.fn();
    const { user } = await mount([stock('TCS')], { palette: { open } });
    await user.click(screen.getByRole('button', { name: 'Add to watchlist' }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('add');
  });

  it('shows skeleton rows while the prices load', async () => {
    source.stocks.mockReturnValue(new Promise(() => undefined));
    await mount([stock('TCS'), stock('INFY')]);
    expect(document.querySelectorAll(`.${skeletonStyles.skeleton}`).length).toBeGreaterThan(0);
    expect(screen.queryByText(DASH)).toBeNull();
    // The Nifty row is not held up by the stocks.
    expect(within(rows()[0]).getByText('+0.83%')).toBeInTheDocument();
  });

  it('shows the error panel when the prices cannot be loaded and nothing was loaded before', async () => {
    source.stocks.mockRejectedValue(new Error('down'));
    await mount([stock('TCS')]);
    expect(screen.getByRole('alert')).toHaveTextContent("Can't reach FinAiMine right now. Nothing is shown rather than old numbers.");
    // Without data, a row would claim the stock is gone.
    expect(screen.queryByText(/no longer available/i)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('keeps the rows it has, under a notice, when a refresh fails', async () => {
    const { client, user } = await mount([stock('TCS')]);
    expect(within(rowFor('TCS')).getByRole('link')).toBeInTheDocument();
    source.stocks.mockRejectedValue(new Error('down'));
    await act(async () => {
      await client.refetchQueries({ queryKey: ['in', 'stocks'] });
    });
    expect(await screen.findByText(/As of your last successful load/)).toBeInTheDocument();
    expect(within(rowFor('TCS')).getByRole('link')).toBeInTheDocument();

    source.stocks.mockImplementation(async () => stocksData);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText(/As of your last successful load/)).toBeNull());
  });

  it('shows a dash for the Nifty, and keeps the list, when only the Nifty fails to load', async () => {
    source.overview.mockRejectedValue(new Error('down'));
    await mount([stock('TCS')]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(labels()).toEqual(['Nifty 50', 'TCS']);
    const nifty = rows()[0];
    expect(within(nifty).getAllByText(DASH)).toHaveLength(2);
    expect(within(nifty).getAllByText(/Can't load the Nifty 50 right now/).length).toBeGreaterThan(0);
    expect(within(rowFor('TCS')).getByRole('link')).toBeInTheDocument();
  });

  it('draws the Nifty row a silver line of its own, never a gold one', async () => {
    await mount([stock('TCS')]);
    const nifty = rows()[0];
    expect(nifty.querySelector('[data-series="nifty"]')).not.toBeNull();
    expect(nifty.querySelector('[data-series="stock"]')).toBeNull();
  });

  it('a failed read is not an empty watchlist: it shows the error panel, and Try again reads again', async () => {
    let fail = true;
    controller = createPrefsController({
      get: async () => {
        if (fail) throw new Error('down');
        return { value: { items: [stock('TCS')] }, version: 1 } as never;
      },
      put: async (_key, _value, version) => version + 1,
    });
    await renderApp(<WatchlistPanel />, { controller });
    const user = userEvent.setup();
    expect(screen.queryByText(EMPTY_COPY)).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent("Can't reach FinAiMine right now. Nothing is shown rather than old numbers.");
    expect(screen.queryByRole('list', { name: 'Watchlist' })).toBeNull();

    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(labels()).toEqual(['Nifty 50', 'TCS']));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Star connected to the watchlist', () => {
  async function mountStar(items: WatchItem[], onRowClick = vi.fn()) {
    controller = createPrefsController(storeWith(items));
    await renderApp(
      <div onClick={onRowClick}>
        <Star kind="stock" id="TCS" />
      </div>,
      { controller },
    );
    return { user: userEvent.setup(), onRowClick };
  }

  it('shows whether the stock is on the watchlist and toggles it', async () => {
    const { user, onRowClick } = await mountStar([stock('INFY')]);
    const add = screen.getByRole('button', { name: 'Add TCS to watchlist' });
    expect(add).toHaveAttribute('aria-pressed', 'false');
    await user.click(add);
    expect(saved()).toEqual([stock('INFY'), stock('TCS')]);
    const remove = screen.getByRole('button', { name: 'Remove TCS from watchlist' });
    expect(remove).toHaveAttribute('aria-pressed', 'true');
    await user.click(remove);
    expect(saved()).toEqual([stock('INFY')]);
    // Still never activates the row it sits in.
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('adds when it shows unstarred even if the saved list turns out to hold the stock already', async () => {
    // The first read fails, so the star shows unstarred. By the time the add is saved the store already has TCS:
    // the conflict replays the add on top of it. A toggle would take TCS back out.
    let stored: { value: unknown; version: number } = { value: { items: [stock('TCS')] }, version: 1 };
    let reads = 0;
    controller = createPrefsController(
      {
        get: async () => {
          reads += 1;
          if (reads === 1) throw new Error('down');
          return stored as never;
        },
        put: async (_key, value, version) => {
          if (version !== stored.version) throw new ConflictError(stored.value, stored.version);
          stored = { value, version: version + 1 };
          return stored.version;
        },
      },
      0,
    );
    await renderApp(<Star kind="stock" id="TCS" />, { controller });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add TCS to watchlist' }));
    await waitFor(() => expect(stored.version).toBe(2));
    expect(stored.value).toEqual({ items: [stock('TCS')] });
    expect(saved()).toEqual([stock('TCS')]);
    expect(screen.getByRole('button', { name: 'Remove TCS from watchlist' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('does not subscribe to saved state when it is given both on and onToggle', async () => {
    controller = createPrefsController(storeWith([]));
    const subscribe = vi.spyOn(controller, 'subscribe');
    await renderApp(<Star kind="stock" id="TCS" on={false} onToggle={() => undefined} />, { controller });
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('is on when the stock is already saved', async () => {
    await mountStar([stock('TCS')]);
    expect(screen.getByRole('button', { name: 'Remove TCS from watchlist' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('explicit on and onToggle override the watchlist', async () => {
    const onToggle = vi.fn();
    controller = createPrefsController(storeWith([]));
    const { user } = { user: userEvent.setup() };
    await renderApp(<Star kind="stock" id="TCS" on onToggle={onToggle} />, { controller });
    await user.click(screen.getByRole('button', { name: 'Remove TCS from watchlist' }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(saved()).toEqual([]);
  });
});

describe('where the panel lives', () => {
  it('fills the dock Watchlist tab', async () => {
    controller = createPrefsController(storeWith([stock('TCS')]));
    await renderApp(
      <DockProvider>
        <Dock state="open" onSetOpen={() => undefined} />
      </DockProvider>,
      { controller },
    );
    const dock = screen.getByRole('complementary', { name: 'Dock' });
    expect(within(dock).getByRole('list', { name: 'Watchlist' })).toBeInTheDocument();
    expect(labels()).toEqual(['Nifty 50', 'TCS']);
  });

  it('is the whole mobile Watchlist page', async () => {
    controller = createPrefsController(storeWith([stock('TCS')]));
    await renderApp(<Watchlist />, { controller });
    expect(screen.getByRole('heading', { level: 1, name: 'Watchlist' })).toBeInTheDocument();
    expect(labels()).toEqual(['Nifty 50', 'TCS']);
    // Wide enough for the Nifty reference line.
    expect(rowFor('TCS').querySelector('[data-series="nifty"]')).not.toBeNull();
  });
});
