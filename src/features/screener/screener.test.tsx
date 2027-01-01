import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import tableStyles from '../../components/DataTable.module.css';
import skeletonStyles from '../../components/Skeleton.module.css';
import type { StockRow, StocksResponse } from '../../data/contract';
import { createSampleSource } from '../../data/sample/generate';
import { createPrefsController, type PrefsController } from '../../lib/prefs/controller';
import { sessionDate } from '../../lib/format';
import { DEFAULTS, type StateKey, type StateValue } from '../../lib/prefs/schema';
import Stocks from '../../pages/Stocks';
import { renderApp, setWidth } from '../../test/harness';

const source = vi.hoisted(() => ({ me: vi.fn(), stocks: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const watched = vi.hoisted(() => ({ held: new Set<string>(), add: vi.fn(), remove: vi.fn() }));
vi.mock('../watchlist/useWatchlist', () => ({
  useWatchlist: () => ({
    has: (_kind: string, id: string) => watched.held.has(id),
    add: watched.add,
    remove: watched.remove,
    items: [],
    status: 'ready',
  }),
}));

const MINUS = '\u2212';
const DASH = '\u2014';

const sample: StocksResponse = await createSampleSource().stocks();

const template = (): StockRow => sample.stocks[0];

function stock(patch: Partial<StockRow> & { symbol: string; name: string }): StockRow {
  return { ...template(), ticker: `${patch.symbol}.NS`, ...patch };
}

const ADANI = stock({
  symbol: 'ADANIENT',
  name: 'Adani Enterprises',
  close: 2314.05,
  ret_1d_pct: 1.02,
  ret_1m_pct: 5.1,
  excess_1m_pts: 3.81,
  rsi_14: 72,
  delivery_spike: true,
  above_sma_200: true,
  model: { predicted_return_pct: 0.31, implied_close: 2321, beats_baseline: true },
});
const INFY = stock({
  symbol: 'INFY',
  name: 'Infosys',
  close: null,
  ret_1d_pct: null,
  ret_1m_pct: -2,
  excess_1m_pts: null,
  rsi_14: null,
  delivery_spike: true,
  above_sma_200: null,
  model: null,
});
const RELIANCE = stock({
  symbol: 'RELIANCE',
  name: 'Reliance Industries Limited and its many subsidiaries across every sector',
  close: 2941.1,
  ret_1d_pct: -0.4,
  ret_1m_pct: 8,
  excess_1m_pts: 4.2,
  rsi_14: 55,
  delivery_spike: false,
  above_sma_200: true,
  model: { predicted_return_pct: -0.5, implied_close: 2926, beats_baseline: false },
});
const TCS = stock({
  symbol: 'TCS',
  name: 'Tata Consultancy Services',
  close: 4012.5,
  ret_1d_pct: 0.2,
  ret_1m_pct: -6,
  excess_1m_pts: -1.1,
  rsi_14: 25,
  delivery_spike: false,
  above_sma_200: false,
  model: { predicted_return_pct: 0.9, implied_close: 4048, beats_baseline: true },
});
const FOUR = [TCS, ADANI, RELIANCE, INFY];

function serve(stocks: StockRow[] = FOUR) {
  source.stocks.mockReset().mockImplementation(async () => ({ ...sample, stocks }));
}

function Where() {
  const location = useLocation();
  const type = useNavigationType();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="where" data-type={type}>
        {location.pathname + location.search}
      </output>
      <button type="button" onClick={() => void navigate(-1)}>
        history back
      </button>
    </>
  );
}

let controller: PrefsController | null = null;

async function mount(path = '/stocks', savedColumns?: string[]) {
  controller = createPrefsController({
    get: async <K extends StateKey>(key: K) =>
      key === 'prefs' && savedColumns
        ? {
            value: {
              ...DEFAULTS.prefs,
              screenerColumns: savedColumns,
            } as StateValue<K>,
            version: 1,
          }
        : { value: null, version: 0 },
    put: async (_key, _value, version) => version + 1,
  });
  const view = await renderApp(
    <>
      <Where />
      <Routes>
        <Route path="/stocks" element={<Stocks />} />
        <Route path="/stocks/:symbol" element={<p>stock page</p>} />
      </Routes>
    </>,
    { path, controller },
  );
  return { ...view, user: userEvent.setup() };
}

const where = () => screen.getByTestId('where');
const url = () => where().textContent;
const table = () => screen.getByRole('table', { name: 'Stocks' });
const bodyRows = () => within(table()).getAllByRole('row').slice(1);
const symbols = () => bodyRows().map((r) => within(r).getAllByRole('cell')[1].textContent);
/** A header by its visible text: a header with an explanation is named by its sort button too, so the role query is no use. */
const header = (text: string) => {
  const found = within(table())
    .getAllByRole('columnheader')
    .find((h) => h.textContent === text);
  if (!found) throw new Error(`No column header reads "${text}"`);
  return found;
};
/** An open menu hides the page from assistive technology, so close it before looking at the table. */
async function closeMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
}

const chip = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  setWidth(1500);
  source.me.mockReset().mockResolvedValue({ username: 'alex', role: 'reader', predictions: true });
  serve();
  watched.held = new Set();
  watched.add.mockReset();
  watched.remove.mockReset();
});

afterEach(() => vi.restoreAllMocks());

describe('Stocks page', () => {
  it('shows every stock by symbol, with the default columns and a count', async () => {
    await mount();
    expect(screen.getByRole('heading', { level: 1, name: 'Stocks' })).toBeInTheDocument();
    expect(symbols()).toEqual(['ADANIENT', 'INFY', 'RELIANCE', 'TCS']);
    expect(screen.getByText('4 of 4 stocks')).toBeInTheDocument();
    expect(screen.getByText(`Close of ${sessionDate(sample.as_of)}`)).toBeInTheDocument();
    expect(within(table()).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Watchlist',
      'Symbol',
      'Name',
      'Close',
      '1D',
      '1M',
      '1Y',
      'vs Nifty 1M',
      'RSI',
      'Delivery %',
      '30 sessions',
    ]);
    expect(url()).toBe('/stocks');
    expect(header('Symbol')).toHaveAttribute('aria-sort', 'ascending');
  });

  it('formats the figures with signs, glyphs and a dash for what is missing', async () => {
    await mount();
    const adani = bodyRows()[0];
    expect(within(adani).getByText('₹2,314.05')).toBeInTheDocument();
    expect(within(adani).getByText('+1.02%')).toBeInTheDocument();
    expect(within(adani).getByText('+3.81 pts')).toBeInTheDocument();
    expect(within(adani).getByText('72.0')).toBeInTheDocument();
    const infy = bodyRows()[1];
    expect(within(infy).getAllByText(/Not available/).length).toBeGreaterThan(0);
    expect(infy.textContent).toContain(DASH);
    expect(within(bodyRows()[2]).getByText(`${MINUS}0.40%`)).toBeInTheDocument();
  });

  it('puts an explanation on every header that has a glossary term, and a sort button beside it', async () => {
    await mount();
    for (const [label, sortName] of [
      ['Close', 'Sort by Close'],
      ['1D', 'Sort by 1D'],
      ['vs Nifty 1M', 'Sort by vs Nifty 1M'],
      ['RSI', 'Sort by RSI'],
      ['Delivery %', 'Sort by Delivery %'],
    ]) {
      const th = header(label);
      expect(within(th).getByRole('button', { name: label })).toBeInTheDocument();
      expect(within(th).getByRole('button', { name: sortName })).toBeInTheDocument();
      expect(th.querySelector('button button')).toBeNull();
    }
  });

  it('truncates a long name and keeps the whole of it as a title', async () => {
    await mount();
    const long = RELIANCE.name;
    expect(screen.getByText(long)).toHaveAttribute('title', long);
  });

  it('draws the 30-session line, with the Nifty line under it, decoratively', async () => {
    await mount();
    const cells = within(bodyRows()[0]).getAllByRole('cell');
    const line = cells[cells.length - 1].querySelector('svg');
    expect(line).toHaveAttribute('aria-hidden', 'true');
    expect(line?.querySelector('path[data-series="stock"]')).not.toBeNull();
    expect(line?.querySelector('path[data-series="nifty"]')).not.toBeNull();
    // The star's icon is not it.
    expect(cells[0].querySelector('path[data-series]')).toBeNull();
  });

  it('keeps the symbol at the left edge when the table scrolls', async () => {
    await mount();
    expect(header('Symbol')).toHaveClass(tableStyles.sticky);
    expect(within(bodyRows()[0]).getAllByRole('cell')[1]).toHaveClass(tableStyles.sticky);
  });

  it('draws the 30-session line at 96px, where the Nifty line shows too, never narrower', async () => {
    await mount();
    const cells = within(bodyRows()[0]).getAllByRole('cell');
    const line = cells[cells.length - 1].querySelector('svg');
    expect(line).toHaveAttribute('width', '96');
    expect(line?.querySelector('[data-series="nifty"]')).not.toBeNull();
  });

  it('gives every sortable header the sort arrows, and names the sparkline column by what it sorts', async () => {
    await mount();
    for (const th of within(table()).getAllByRole('columnheader').slice(1)) {
      expect(th.querySelector('svg.lucide-arrow-up-down, svg.lucide-arrow-up')).not.toBeNull();
    }
    expect(within(header('30 sessions')).getByRole('button', { name: 'Sort by 30 sessions change' })).toBeInTheDocument();
  });
});

describe('Stocks page: search', () => {
  it('filters by symbol or name as you type, and says how many are left', async () => {
    const { user } = await mount();
    await user.type(screen.getByRole('searchbox', { name: 'Filter by name or symbol' }), 'TATA');
    await waitFor(() => expect(symbols()).toEqual(['TCS']));
    expect(screen.getByText('1 of 4 stocks')).toBeInTheDocument();
  });

  it('writes what was typed into the URL by replacing the entry, so Back is not a trail of letters', async () => {
    const { user } = await mount();
    await user.type(screen.getByRole('searchbox'), 'ad');
    await waitFor(() => expect(url()).toBe('/stocks?q=ad'));
    expect(where()).toHaveAttribute('data-type', 'REPLACE');
  });

  it('reads the search from the URL', async () => {
    await mount('/stocks?q=infy');
    expect(screen.getByRole('searchbox')).toHaveValue('infy');
    expect(symbols()).toEqual(['INFY']);
  });

  it('follows the URL when it changes under it', async () => {
    const { user } = await mount('/stocks?q=infy');
    await user.click(chip('Delivery spike'));
    await user.click(screen.getByRole('button', { name: 'history back' }));
    expect(screen.getByRole('searchbox')).toHaveValue('infy');
    await user.clear(screen.getByRole('searchbox'));
    await waitFor(() => expect(url()).toBe('/stocks'));
    expect(symbols()).toHaveLength(4);
  });
});

describe('Stocks page: filters', () => {
  it('toggles a chip, shows it pressed, narrows the rows, and pushes a history entry', async () => {
    const { user } = await mount();
    expect(chip('Delivery spike')).toHaveAttribute('aria-pressed', 'false');
    await user.click(chip('Delivery spike'));
    expect(chip('Delivery spike')).toHaveAttribute('aria-pressed', 'true');
    expect(symbols()).toEqual(['ADANIENT', 'INFY']);
    expect(url()).toBe('/stocks?f=spike');
    expect(where()).toHaveAttribute('data-type', 'PUSH');
    await user.click(screen.getByRole('button', { name: 'history back' }));
    expect(chip('Delivery spike')).toHaveAttribute('aria-pressed', 'false');
    expect(symbols()).toHaveLength(4);
  });

  it('combines filters with AND, and a filter on a missing figure leaves the row out', async () => {
    const { user } = await mount();
    await user.click(chip('Delivery spike'));
    await user.click(chip('RSI > 70'));
    expect(symbols()).toEqual(['ADANIENT']);
    expect(url()).toBe('/stocks?f=spike,rsi70');
    expect(screen.getByText('1 of 4 stocks')).toBeInTheDocument();
  });

  it('keeps letters still waiting for their pause when a chip is pressed', async () => {
    const { user } = await mount();
    await user.type(screen.getByRole('searchbox'), 'ad');
    // No wait: the 200 ms pause has not passed.
    await user.click(chip('Delivery spike'));
    expect(url()).toBe('/stocks?q=ad&f=spike');
    expect(screen.getByRole('searchbox')).toHaveValue('ad');
    expect(symbols()).toEqual(['ADANIENT']);
  });

  it('turns a chip off again', async () => {
    const { user } = await mount('/stocks?f=spike,rsi70');
    await user.click(chip('RSI > 70'));
    expect(url()).toBe('/stocks?f=spike');
  });

  it('reads the filters from the URL and ignores ids it does not know', async () => {
    await mount('/stocks?f=rsi30,bogus');
    expect(chip('RSI < 30')).toHaveAttribute('aria-pressed', 'true');
    expect(symbols()).toEqual(['TCS']);
    for (const name of ['Delivery spike', 'RSI > 70', 'Above 200-day avg', 'Beat Nifty this month', 'In my watchlist']) {
      expect(chip(name)).toHaveAttribute('aria-pressed', 'false');
    }
  });

  it('beat Nifty and above the 200-day average use their own figures', async () => {
    const { user } = await mount();
    await user.click(chip('Beat Nifty this month'));
    expect(symbols()).toEqual(['ADANIENT', 'RELIANCE']);
    await user.click(chip('Beat Nifty this month'));
    await user.click(chip('Above 200-day avg'));
    expect(symbols()).toEqual(['ADANIENT', 'RELIANCE']);
  });

  it('keeps only the stocks on the watchlist', async () => {
    watched.held = new Set(['INFY', 'TCS']);
    const { user } = await mount();
    await user.click(chip('In my watchlist'));
    expect(symbols()).toEqual(['INFY', 'TCS']);
  });

  it('says what matched nothing, in fixed words, and clears with one button', async () => {
    const { user } = await mount('/stocks?f=rsi70,rsi30&s=close:desc');
    expect(screen.getByText('No stock matches all of: RSI > 70, RSI < 30.')).toBeInTheDocument();
    expect(screen.getByText('0 of 4 stocks')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(symbols()).toHaveLength(4);
    // The sort is not a filter: it stays.
    expect(url()).toBe('/stocks?s=close:desc');
    expect(screen.queryByText(/No stock matches/)).not.toBeInTheDocument();
  });

  it('puts focus in the search box after Clear filters, since the button it was on is gone', async () => {
    const { user } = await mount('/stocks?f=rsi70,rsi30');
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });

  it('clears the search from a button that is there in every browser, and keeps focus in the box', async () => {
    const { user } = await mount('/stocks?q=infy');
    expect(symbols()).toEqual(['INFY']);
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('searchbox')).toHaveFocus();
    await waitFor(() => expect(url()).toBe('/stocks'));
    expect(symbols()).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
  });

  it('offers no clear button while the box is empty', async () => {
    await mount();
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
  });

  it('names a search that matched nothing along with the filters', async () => {
    await mount('/stocks?q=zzz&f=spike');
    expect(screen.getByText('No stock matches all of: “zzz”, Delivery spike.')).toBeInTheDocument();
  });
});

describe('Stocks page: sorting', () => {
  it('sorts from a header, flips on a second press, and keeps nulls last', async () => {
    const { user } = await mount();
    await user.click(within(header('Close')).getByRole('button', { name: 'Sort by Close' }));
    expect(symbols()).toEqual(['TCS', 'RELIANCE', 'ADANIENT', 'INFY']);
    expect(url()).toBe('/stocks?s=close:desc');
    expect(where()).toHaveAttribute('data-type', 'PUSH');
    expect(header('Close')).toHaveAttribute('aria-sort', 'descending');
    await user.click(within(header('Close')).getByRole('button', { name: 'Sort by Close' }));
    expect(symbols()).toEqual(['ADANIENT', 'RELIANCE', 'TCS', 'INFY']);
    expect(url()).toBe('/stocks?s=close:asc');
  });

  it('sorts by a plain header with no explanation', async () => {
    const { user } = await mount();
    await user.click(within(header('Symbol')).getByRole('button'));
    expect(symbols()).toEqual(['TCS', 'RELIANCE', 'INFY', 'ADANIENT']);
    expect(url()).toBe('/stocks?s=symbol:desc');
  });

  it('reads the sort from the URL', async () => {
    await mount('/stocks?s=ret_1m_pct:desc');
    expect(symbols()).toEqual(['RELIANCE', 'ADANIENT', 'INFY', 'TCS']);
    expect(header('1M')).toHaveAttribute('aria-sort', 'descending');
  });

  it('falls back to the symbol order for a sort it does not know', async () => {
    await mount('/stocks?s=bogus:desc');
    expect(symbols()).toEqual(['ADANIENT', 'INFY', 'RELIANCE', 'TCS']);
    expect(header('Symbol')).toHaveAttribute('aria-sort', 'ascending');
  });

  it('keeps the search and filters when the sort changes', async () => {
    const { user } = await mount('/stocks?f=spike');
    await user.click(within(header('1M')).getByRole('button', { name: '1M' }));
    expect(url()).toBe('/stocks?f=spike&s=ret_1m_pct:desc');
  });
});

describe('Stocks page: rows', () => {
  it('opens the stock on a click', async () => {
    const { user } = await mount();
    await user.click(within(bodyRows()[3]).getByText('TCS'));
    expect(url()).toBe('/stocks/TCS');
  });

  it('opens the stock from the keyboard', async () => {
    const { user } = await mount();
    bodyRows()[0].focus();
    await user.keyboard('{Enter}');
    expect(url()).toBe('/stocks/ADANIENT');
  });

  it('encodes a symbol that is not URL-safe', async () => {
    serve([stock({ symbol: 'M&M', name: 'Mahindra and Mahindra' })]);
    const { user } = await mount();
    await user.click(screen.getByText('Mahindra and Mahindra'));
    expect(url()).toBe('/stocks/M%26M');
  });

  it('stars a stock without opening it', async () => {
    const { user } = await mount();
    await user.click(within(bodyRows()[0]).getByRole('button', { name: 'Add ADANIENT to watchlist' }));
    expect(watched.add).toHaveBeenCalledWith('stock', 'ADANIENT');
    expect(url()).toBe('/stocks');
  });

  it('gives the star column no cap, and a name only a screen reader sees', async () => {
    await mount();
    const th = header('Watchlist');
    expect(th.style.width).toBe('');
    const star = bodyRows()[0].querySelector('td');
    expect(star?.style.maxWidth).toBe('');
  });
});

describe('Stocks page: columns', () => {
  it('lists the columns that can be chosen, with the shown ones ticked and the symbol not among them', async () => {
    const { user } = await mount();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    const menu = screen.getByRole('menu');
    const items = within(menu).getAllByRole('menuitemcheckbox');
    expect(items.map((i) => i.textContent)).toEqual([
      'Name',
      'Close',
      '1D',
      '1W',
      '1M',
      '1Y',
      'vs Nifty 1M',
      'RSI',
      'Delivery %',
      'Sentiment 7D',
      'Model estimate',
      'P/E',
      'Market cap',
      'Volatility 20D',
      '52-week position',
      'F-score',
      'Magic rank',
      '30 sessions',
    ]);
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Close' })).toHaveAttribute('aria-checked', 'true');
    expect(within(menu).getByRole('menuitemcheckbox', { name: '1W' })).toHaveAttribute('aria-checked', 'false');
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'F-score' })).toHaveAttribute('aria-checked', 'false');
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Magic rank' })).toHaveAttribute('aria-checked', 'false');
    expect(within(menu).queryByRole('menuitemcheckbox', { name: 'Symbol' })).not.toBeInTheDocument();
  });

  it('shows F-score and Magic rank when chosen, displays missing dashes, and sorts empty ones last', async () => {
    serve([
      stock({ symbol: 'ALPHA', name: 'Alpha Co', f_score: 8, magic_rank: 5, magic_ranked: 40 }),
      stock({ symbol: 'BETA', name: 'Beta Co', f_score: null, magic_rank: null, magic_ranked: null }),
      stock({ symbol: 'GAMMA', name: 'Gamma Co', f_score: 4, magic_rank: 12, magic_ranked: 40 }),
      stock({ symbol: 'DELTA', name: 'Delta Co', f_score: undefined, magic_rank: undefined, magic_ranked: undefined }),
    ]);
    const { user } = await mount();
    expect(within(table()).queryByRole('columnheader', { name: /F-score/ })).not.toBeInTheDocument();
    expect(within(table()).queryByRole('columnheader', { name: /Magic rank/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Columns' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'F-score' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Magic rank' }));
    await closeMenu(user);

    expect(header('F-score')).toBeInTheDocument();
    expect(header('Magic rank')).toBeInTheDocument();
    expect(within(bodyRows()[0]).getByText('8 of 9')).toBeInTheDocument();
    expect(within(bodyRows()[0]).getByText('5 of 40')).toBeInTheDocument();
    expect(within(bodyRows()[1]).getAllByText(/Not available/).length).toBeGreaterThanOrEqual(2);

    // Sort F-score desc then asc: empty ones stay last both ways.
    await user.click(within(header('F-score')).getByRole('button', { name: 'Sort by F-score' }));
    expect(symbols()).toEqual(['ALPHA', 'GAMMA', 'BETA', 'DELTA']);
    await user.click(within(header('F-score')).getByRole('button', { name: 'Sort by F-score' }));
    expect(symbols()).toEqual(['GAMMA', 'ALPHA', 'BETA', 'DELTA']);

    // Sort Magic rank best (lowest) first, then the other way: empty ones stay last both ways.
    await user.click(within(header('Magic rank')).getByRole('button', { name: 'Sort by Magic rank' }));
    expect(symbols()).toEqual(['ALPHA', 'GAMMA', 'BETA', 'DELTA']);
    await user.click(within(header('Magic rank')).getByRole('button', { name: 'Sort by Magic rank' }));
    expect(symbols()).toEqual(['GAMMA', 'ALPHA', 'BETA', 'DELTA']);
  });

  it('adds an optional column, keeps the menu open, and saves the choice in table order', async () => {
    const { user } = await mount();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'P/E' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await closeMenu(user);
    expect(header('P/E')).toBeInTheDocument();
    expect(controller!.snapshot('prefs').value.screenerColumns).toEqual([
      'symbol',
      'name',
      'close',
      'ret_1d_pct',
      'ret_1m_pct',
      'ret_1y_pct',
      'excess_1m_pts',
      'rsi_14',
      'delivery_pct',
      'pe',
      'spark_30',
    ]);
  });

  it('turns a column off', async () => {
    const { user } = await mount();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Name' }));
    await closeMenu(user);
    expect(within(table()).queryByRole('columnheader', { name: 'Name' })).not.toBeInTheDocument();
    expect(controller!.snapshot('prefs').value.screenerColumns).not.toContain('name');
  });

  it('lets every optional column go, and the symbol stays', async () => {
    const { user } = await mount();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    for (const item of screen.getAllByRole('menuitemcheckbox')) {
      if (item.getAttribute('aria-checked') === 'true') await user.click(item);
    }
    await closeMenu(user);
    expect(within(table()).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Watchlist', 'Symbol']);
    expect(controller!.snapshot('prefs').value.screenerColumns).toEqual(['symbol']);
  });

  it('sorts a hidden column back to the symbol order, as the URL says nothing it can show', async () => {
    await mount('/stocks?s=pe:desc');
    expect(header('Symbol')).toHaveAttribute('aria-sort', 'ascending');
    expect(symbols()).toEqual(['ADANIENT', 'INFY', 'RELIANCE', 'TCS']);
  });

  it('shows the model estimate only where it beats its baseline, and says why elsewhere', async () => {
    const { user } = await mount();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Model estimate' }));
    await closeMenu(user);
    const cells = bodyRows().map((r) => within(r).getAllByRole('cell')[10]);
    expect(within(cells[0]).getByText('+0.31%')).toBeInTheDocument();
    // INFY has no model at all.
    expect(within(cells[1]).getByText('Not available: No model estimate for this stock yet')).toBeInTheDocument();
    // RELIANCE's does not beat the baseline: nothing is drawn but the reason.
    expect(within(cells[2]).getByText("Not available: Model doesn't beat its baseline")).toBeInTheDocument();
    expect(within(cells[2]).queryByText(/0\.50%/)).not.toBeInTheDocument();
    expect(within(cells[3]).getByText('+0.90%')).toBeInTheDocument();
  });

  it('orders the model column by the estimates that are shown, and puts the rest last', async () => {
    const { user } = await mount('/stocks?s=model:desc');
    // Not shown yet, so the symbol order holds; show it and the order follows.
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Model estimate' }));
    await closeMenu(user);
    expect(symbols()).toEqual(['TCS', 'ADANIENT', 'RELIANCE', 'INFY']);
  });

  it('on a phone shows what was chosen, and does not offer toggles the phone layout would ignore', async () => {
    setWidth(500);
    const { user } = await mount();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText(/On a phone the name is hidden/)).toBeInTheDocument();
    const item = (name: string) => within(menu).getByRole('menuitemcheckbox', { name });
    // The saved choice includes the name; the phone hides it, so it reads as ticked but cannot be changed.
    expect(item('Name')).toHaveAttribute('aria-checked', 'true');
    expect(item('Name')).toHaveAttribute('aria-disabled', 'true');
    expect(item('Close')).toHaveAttribute('aria-checked', 'true');
    expect(item('Close')).toHaveAttribute('aria-disabled', 'true');
    expect(item('1D')).toHaveAttribute('aria-disabled', 'true');
    // The rest are ordinary choices, ticked as saved (1W is not).
    expect(item('1M')).toHaveAttribute('aria-checked', 'true');
    expect(item('1M')).not.toHaveAttribute('aria-disabled');
    expect(item('1W')).toHaveAttribute('aria-checked', 'false');
    await user.click(item('1W'));
    expect(controller!.snapshot('prefs').value.screenerColumns).toContain('ret_1w_pct');
    await user.click(item('Name'));
    expect(controller!.snapshot('prefs').value.screenerColumns).toContain('name');
  });

  it('shows the saved choice, with no note, on a desktop', async () => {
    const { user } = await mount();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).queryByText(/On a phone/)).not.toBeInTheDocument();
    for (const item of within(menu).getAllByRole('menuitemcheckbox')) expect(item).not.toHaveAttribute('aria-disabled');
  });

  it('starts from the design default set, so a user with nothing saved sees it', async () => {
    await mount();
    expect(controller!.snapshot('prefs').value.screenerColumns).toEqual(DEFAULTS.prefs.screenerColumns);
  });
});

describe('Stocks page: states', () => {
  it('shows skeleton rows in the final layout while loading, and not a count', async () => {
    source.stocks.mockImplementation(() => new Promise(() => undefined));
    await mount();
    const rows = bodyRows();
    expect(rows.length).toBeGreaterThanOrEqual(8);
    expect(table()).toHaveAttribute('aria-busy', 'true');
    expect(table().querySelectorAll(`.${skeletonStyles.skeleton}`).length).toBeGreaterThan(0);
    expect(screen.queryByText(/of \d+ stocks/)).not.toBeInTheDocument();
  });

  it('counts one stock as "1 of 1 stock", and none as "0 of 0 stocks"', async () => {
    source.stocks.mockReset().mockResolvedValue({ ...sample, stocks: [ADANI] });
    await mount();
    expect(screen.getByText('1 of 1 stock')).toBeInTheDocument();
    source.stocks.mockReset().mockResolvedValue({ ...sample, stocks: [] });
    await mount();
    expect(screen.getByText('0 of 0 stocks')).toBeInTheDocument();
  });

  it('says it cannot reach FinAiMine when the first read fails, with a way to try again', async () => {
    source.stocks.mockReset().mockRejectedValue(new Error('boom: http://10.0.0.5/secret'));
    const { user } = await mount();
    expect(screen.getByRole('alert')).toHaveTextContent("Can't reach FinAiMine right now. Nothing is shown rather than old numbers.");
    expect(screen.queryByText(/secret/)).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    serve();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(symbols()).toHaveLength(4));
  });

  it('keeps the rows it has, under a dated notice, when a later read fails', async () => {
    const { user, client } = await mount();
    expect(symbols()).toHaveLength(4);
    source.stocks.mockReset().mockRejectedValue(new Error('down'));
    await act(async () => {
      await client.refetchQueries({ queryKey: ['in', 'stocks'] });
    });
    expect(await screen.findByText(/As of your last successful load, \d\d:\d\d/)).toBeInTheDocument();
    expect(symbols()).toHaveLength(4);
    serve();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText(/As of your last successful load/)).not.toBeInTheDocument());
  });

  it('is reachable by keyboard on a phone, where the table scrolls sideways', async () => {
    setWidth(500);
    await mount();
    // Rows are tab stops, and the scrolling region is named.
    expect(bodyRows()[0]).toHaveAttribute('tabindex', '0');
    expect(table()).toHaveAccessibleName('Stocks');
  });

  it('keeps the symbol, close and 1D and the star on a phone, drops the name, and keeps the rest to scroll', async () => {
    setWidth(500);
    await mount();
    const names = within(table()).getAllByRole('columnheader').map((h) => h.textContent);
    expect(names.slice(0, 4)).toEqual(['Watchlist', 'Symbol', 'Close', '1D']);
    expect(names).not.toContain('Name');
    expect(names).toHaveLength(10);
  });
});

describe('Stocks page: viewer and permission states', () => {
  const WITH_MODEL = [...DEFAULTS.prefs.screenerColumns, 'model'];

  it('hides model from the picker, ignores saved model column without deleting it, and falls back from model sort', async () => {
    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: false });
    const { user } = await mount('/stocks?s=model:desc', WITH_MODEL);
    expect(within(table()).queryByRole('columnheader', { name: /Model/i })).not.toBeInTheDocument();
    expect(header('Symbol')).toHaveAttribute('aria-sort', 'ascending');
    expect(symbols()).toEqual(['ADANIENT', 'INFY', 'RELIANCE', 'TCS']);

    await user.click(screen.getByRole('button', { name: 'Columns' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).queryByRole('menuitemcheckbox', { name: 'Model estimate' })).not.toBeInTheDocument();
    // Changing another column must preserve 'model' inside the saved preference.
    await user.click(within(menu).getByRole('menuitemcheckbox', { name: 'P/E' }));
    await closeMenu(user);
    expect(header('P/E')).toBeInTheDocument();
    expect(within(table()).queryByRole('columnheader', { name: /Model/i })).not.toBeInTheDocument();
    expect(controller!.snapshot('prefs').value.screenerColumns).toContain('model');
    expect(controller!.snapshot('prefs').value.screenerColumns).toContain('pe');
  });

  it('hides model from the picker and table on a phone for a viewer', async () => {
    setWidth(500);
    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: false });
    const { user } = await mount('/stocks?s=model:asc', WITH_MODEL);
    expect(within(table()).queryByRole('columnheader', { name: /Model/i })).not.toBeInTheDocument();
    expect(header('Symbol')).toHaveAttribute('aria-sort', 'ascending');
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    expect(within(screen.getByRole('menu')).queryByRole('menuitemcheckbox', { name: 'Model estimate' })).not.toBeInTheDocument();
  });

  it('restores saved model column and sort when the server grants predictions to a viewer', async () => {
    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: true });
    await mount('/stocks?s=model:desc', WITH_MODEL);
    expect(header('Model')).toHaveAttribute('aria-sort', 'descending');
    expect(symbols()).toEqual(['TCS', 'ADANIENT', 'RELIANCE', 'INFY']);
  });

  it('does not draw or offer the model column while /api/me is loading or has failed', async () => {
    source.me.mockReturnValue(new Promise(() => undefined));
    const pending = await mount('/stocks?s=model:desc', WITH_MODEL);
    expect(within(table()).queryByRole('columnheader', { name: /Model/i })).not.toBeInTheDocument();
    await pending.user.click(screen.getByRole('button', { name: 'Columns' }));
    expect(within(screen.getByRole('menu')).queryByRole('menuitemcheckbox', { name: 'Model estimate' })).not.toBeInTheDocument();
    await closeMenu(pending.user);
    pending.unmount();

    source.me.mockRejectedValue(new Error('down'));
    const failed = await mount('/stocks?s=model:desc', WITH_MODEL);
    expect(within(table()).queryByRole('columnheader', { name: /Model/i })).not.toBeInTheDocument();
    await failed.user.click(screen.getByRole('button', { name: 'Columns' }));
    expect(within(screen.getByRole('menu')).queryByRole('menuitemcheckbox', { name: 'Model estimate' })).not.toBeInTheDocument();
  });
});

describe('Stocks page: 503 rows windowing', () => {
  it('windows 503 stocks to at most 60 <tr> with aria-rowcount 504, and leaves 4 stocks unwindowed', async () => {
    const small = await mount();
    expect(table()).not.toHaveAttribute('aria-rowcount');
    small.unmount();

    const many = Array.from({ length: 503 }, (_, i) =>
      stock({
        symbol: `ZZ${String(i + 1).padStart(3, '0')}`,
        name: `Sample Company ${i + 1}`,
        close: 100 + i,
      }),
    );
    serve(many);
    const { container } = await mount();
    expect(table()).toHaveAttribute('aria-rowcount', '504');
    expect(container.querySelectorAll('table tr').length).toBeLessThanOrEqual(60);
    expect(screen.getByText('503 of 503 stocks')).toBeInTheDocument();
  });
});
