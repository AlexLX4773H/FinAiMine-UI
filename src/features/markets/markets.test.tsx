import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation, useNavigationType } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapTile, MarketOverview, StockRow } from '../../data/contract';
import { createSampleSource } from '../../data/sample/generate';
import Markets from '../../pages/Markets';
import marketStyles from '../../pages/Markets.module.css';
import { renderApp, setWidth } from '../../test/harness';
import { createMemoryStore } from '../../test/memoryStore';
import { Breadth } from './Breadth';
import { ModelPanel } from './ModelPanel';
import { Movers } from './Movers';
import { NiftyMap } from './NiftyMap';
import { NiftyPanel } from './NiftyPanel';
import { SentimentPanel } from './SentimentPanel';

const source = vi.hoisted(() => ({ me: vi.fn(), overview: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));
// The shell's watchlist and palette are not under test here; the star is a plain button.
vi.mock('../../features/watchlist/useWatchlist', () => ({
  useWatchlist: () => ({ has: () => false, add: () => undefined, remove: () => undefined, items: [], status: 'ready' }),
}));

const MINUS = '\u2212';
const DASH = '\u2014';
const NO_BEAT_COPY = '0 of 46 stocks beat the baseline (better direction than always guessing "up" and lower error than zero).';

let base: MarketOverview;

beforeAll(async () => {
  base = await createSampleSource().overview();
});

function serve(patch: Partial<MarketOverview>) {
  const data: MarketOverview = { ...base, ...patch };
  source.overview.mockReset().mockImplementation(async () => data);
}

beforeEach(() => {
  setWidth(1500);
  source.me.mockReset().mockResolvedValue({ username: 'reader1', role: 'reader', predictions: true });
  serve({});
});

afterEach(() => vi.restoreAllMocks());

const tile = (symbol: string, cap: number | null, ret: number | null, name = `${symbol} Ltd`): MapTile => ({
  symbol,
  name,
  market_cap: cap,
  ret_1d_pct: ret,
});

describe('ModelPanel', () => {
  it('shows the always-up comparison and keeps Not financial advice when none beat and lists are empty', async () => {
    serve({ model: { ...base.model!, rows_beating: 0, top_up: [], top_down: [] } });
    await renderApp(<ModelPanel />);
    expect(screen.getByText(NO_BEAT_COPY)).toBeInTheDocument();
    expect(screen.getByText('No stock has an estimate to list right now.')).toBeInTheDocument();
    expect(screen.getByText('Not financial advice.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('still shows estimates even when rows_beating is 0', async () => {
    serve({ model: { ...base.model!, rows_beating: 0 } });
    await renderApp(<ModelPanel />);
    expect(screen.getByText(NO_BEAT_COPY)).toBeInTheDocument();
    expect(screen.getByText(base.model!.top_up[0].symbol)).toBeInTheDocument();
    expect(screen.getByText(base.model!.top_down[0].symbol)).toBeInTheDocument();
  });

  it('shows the largest estimates, each linking to its stock, and links to Predictions', async () => {
    await renderApp(<ModelPanel />);
    const up = screen.getByRole('list', { name: 'Largest up estimates' });
    const down = screen.getByRole('list', { name: 'Largest down estimates' });
    expect(within(up).getAllByRole('listitem')).toHaveLength(base.model!.top_up.length);
    expect(within(down).getAllByRole('listitem')).toHaveLength(base.model!.top_down.length);
    const first = within(up).getAllByRole('listitem')[0];
    expect(within(first).getByRole('link', { name: base.model!.top_up[0].symbol })).toHaveAttribute(
      'href',
      `/stocks/${base.model!.top_up[0].symbol}`,
    );
    expect(screen.getByRole('link', { name: /See all predictions/ })).toHaveAttribute('href', '/predictions');
    expect(screen.getByText('Not financial advice.')).toBeInTheDocument();
  });

  it('reports the model against always guessing up', async () => {
    await renderApp(<ModelPanel />);
    expect(screen.getByText(/15 of 46 stocks beat the baseline/)).toBeInTheDocument();
    expect(screen.getByText(/49\.7% right vs 51\.4%/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'always guessing up' })).toBeInTheDocument();
    expect(screen.queryByText(/Beats its baseline/i)).not.toBeInTheDocument();
  });

  it('says so when there is no model run at all', async () => {
    serve({ model: { ...base.model!, rows_total: 0, rows_beating: 0, as_of_date: null, top_up: [], top_down: [] } });
    await renderApp(<ModelPanel />);
    expect(screen.getByText('No model estimates yet')).toBeInTheDocument();
    expect(screen.queryByText(NO_BEAT_COPY)).not.toBeInTheDocument();
  });
});

describe('Breadth', () => {
  it('breadth bar labels counts', async () => {
    serve({ breadth: { up: 31, down: 18, unchanged: 1, missing: 0, delivery_spikes: 4 } });
    await renderApp(<Breadth />);
    expect(screen.getByText('31 up · 18 down · 1 unchanged')).toBeInTheDocument();
    const bar = screen.getByRole('img', { name: '31 up, 18 down, 1 unchanged, out of 50 stocks' });
    expect(within(bar).getByText('31')).toBeInTheDocument();
    expect(within(bar).getByText('18')).toBeInTheDocument();
    // One stock in fifty is too thin a segment for its number; the line above says it.
    expect(within(bar).queryByText('1')).not.toBeInTheDocument();
    expect(screen.getByText(/Delivery spikes/)).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('excludes missing returns from the bar and reports coverage', async () => {
    serve({ breadth: { up: 1, down: 1, unchanged: 0, missing: 48, delivery_spikes: 0 } });
    await renderApp(<Breadth />);
    expect(screen.getByText('One-day returns available for 2 of 50 stocks.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '1 up, 1 down, 0 unchanged, out of 2 stocks' })).toBeInTheDocument();
  });

  it('distinguishes missing returns from an empty universe', async () => {
    serve({ breadth: { up: 0, down: 0, unchanged: 0, missing: 50, delivery_spikes: 0 } });
    await renderApp(<Breadth />);
    expect(screen.getByText('No one-day returns available')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('sizes the segments by their counts', async () => {
    serve({ breadth: { up: 30, down: 10, unchanged: 10, missing: 0, delivery_spikes: 0 } });
    const { container } = await renderApp(<Breadth />);
    const parts = Array.from(container.querySelectorAll<HTMLElement>('[data-segment]'));
    expect(parts.map((p) => [p.dataset.segment, p.style.flexGrow])).toEqual([
      ['up', '30'],
      ['down', '10'],
      ['unchanged', '10'],
    ]);
  });

  it('shows an empty state when there are no stocks in the breadth', async () => {
    serve({ breadth: { up: 0, down: 0, unchanged: 0, missing: 0, delivery_spikes: 0 } });
    await renderApp(<Breadth />);
    expect(screen.getByText('No session to count yet')).toBeInTheDocument();
  });
});

describe('Movers', () => {
  function LocationProbe() {
    return <output data-testid="at">{useLocation().pathname}</output>;
  }

  it('movers tabs switch lists', async () => {
    await renderApp(<Movers />);
    const user = userEvent.setup();
    const tabs = screen.getByRole('tablist', { name: 'Movers' });
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent?.trim())).toEqual([
      'Gainers',
      'Losers',
      'Delivery spikes',
      'Most in the news',
    ]);
    expect(within(tabs).getByRole('tab', { name: 'Gainers' })).toHaveAttribute('aria-selected', 'true');

    const gainers = base.movers.gainers.map((r) => r.symbol);
    const losers = base.movers.losers.map((r) => r.symbol);
    const shown = () => within(screen.getByRole('tabpanel')).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent);
    expect(shown()).toEqual(gainers);

    await user.click(within(tabs).getByRole('tab', { name: 'Losers' }));
    expect(shown()).toEqual(losers);
    expect(within(tabs).getByRole('tab', { name: 'Losers' })).toHaveAttribute('aria-selected', 'true');

    await user.click(within(tabs).getByRole('tab', { name: 'Delivery spikes' }));
    expect(shown()).toEqual(base.movers.delivery_spikes.map((r) => r.symbol));
    await user.click(within(tabs).getByRole('tab', { name: 'Most in the news' }));
    expect(shown()).toEqual(base.movers.most_news.map((r) => r.symbol));
  });

  it('shows the figures of a row: close, day change, vs Nifty, delivery with its spike mark', async () => {
    const row = { ...base.movers.gainers[0], symbol: 'TATAMOTORS', name: 'Tata Motors', close: 1012.4, ret_1d_pct: 4.81, excess_1d_pts: 4.39, delivery_pct: 61.2, delivery_spike: true };
    serve({ movers: { ...base.movers, gainers: [row] } });
    await renderApp(<Movers />);
    const cells = within(within(screen.getByRole('tabpanel')).getAllByRole('row')[1]).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent('TATAMOTORS');
    expect(cells[1]).toHaveTextContent('Tata Motors');
    expect(cells[2]).toHaveTextContent('₹1,012.40');
    expect(cells[3]).toHaveTextContent('+4.81%');
    expect(cells[4]).toHaveTextContent('+4.39 pts');
    expect(cells[5]).toHaveTextContent('61.2%');
    expect(within(cells[5]).getByText('Delivery spike')).toBeInTheDocument();
  });

  it('cuts a long company name in its cell, with the whole name on hover, so the figures beside it stay in view', async () => {
    const name = 'Mahindra & Mahindra Financial Services Limited - Equity Shares (Partly Paid Up Series)';
    serve({ movers: { ...base.movers, gainers: [{ ...base.movers.gainers[0], name }] } });
    await renderApp(<Movers />);
    const cells = within(within(screen.getByRole('tabpanel')).getAllByRole('row')[1]).getAllByRole('cell');
    expect(cells[1]).toHaveStyle({ maxWidth: '224px' });
    expect(within(cells[1]).getByTitle(name)).toBeInTheDocument();
  });

  it('shows a dash with a reason for a figure the data does not have', async () => {
    const row: StockRow = { ...base.movers.gainers[0], excess_1d_pts: null, delivery_pct: null, delivery_spike: false };
    serve({ movers: { ...base.movers, gainers: [row] } });
    await renderApp(<Movers />);
    const cells = within(within(screen.getByRole('tabpanel')).getAllByRole('row')[1]).getAllByRole('cell');
    expect(cells[4]).toHaveTextContent(DASH);
    expect(cells[5]).toHaveTextContent(DASH);
    expect(cells[5]).not.toHaveTextContent('0');
  });

  it('opens the stock page from a row, by click and by Enter, but not from its star', async () => {
    await renderApp(
      <>
        <Movers />
        <LocationProbe />
      </>,
    );
    const user = userEvent.setup();
    const symbol = base.movers.gainers[0].symbol;
    const row = within(screen.getByRole('tabpanel')).getAllByRole('row')[1];
    await user.click(within(row).getByRole('button', { name: `Add ${symbol} to watchlist` }));
    expect(screen.getByTestId('at')).toHaveTextContent('/');
    expect(screen.getByTestId('at').textContent).toBe('/');
    await user.click(row);
    expect(screen.getByTestId('at').textContent).toBe(`/stocks/${symbol}`);
    const second = base.movers.gainers[1].symbol;
    within(screen.getByRole('tabpanel')).getAllByRole('row')[2].focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('at').textContent).toBe(`/stocks/${second}`);
  });

  it('links to the whole list in Stocks', async () => {
    await renderApp(<Movers />);
    expect(screen.getByRole('link', { name: 'See all in Stocks' })).toHaveAttribute('href', '/stocks');
  });

  it('says so when a list has no rows', async () => {
    serve({ movers: { ...base.movers, delivery_spikes: [] } });
    await renderApp(<Movers />);
    await userEvent.click(screen.getByRole('tab', { name: 'Delivery spikes' }));
    expect(screen.getByText('No delivery spikes in the last session')).toBeInTheDocument();
  });
});

describe('NiftyMap', () => {
  const tiles = [
    tile('BIG', 1e12, 1.234, 'Big Industries'),
    tile('M&M', 8e11, -0.81),
    tile('FLAT', 5e11, null),
    tile('NOCAP', null, 0.5, 'No Cap Ltd'),
    tile('TINY', 1, 2),
  ];

  it('lays out one link per stock, largest first, each named with its symbol and signed change', async () => {
    serve({ map: tiles });
    await renderApp(<NiftyMap />);
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('aria-label'))).toEqual([
      'BIG +1.23%',
      `M&M ${MINUS}0.81%`,
      'NOCAP +0.50%',
      'FLAT, change not available',
      'TINY +2.00%',
    ]);
    // The median of the caps present (6.5e11) puts NOCAP between M&M and FLAT.
    expect(links[0]).toHaveAttribute('href', '/stocks/BIG');
    expect(links[1]).toHaveAttribute('href', '/stocks/M%26M');
  });

  it('prints the symbol and signed change on a tile that has room, and leaves the label off one that does not', async () => {
    serve({ map: tiles });
    await renderApp(<NiftyMap />);
    const big = screen.getByRole('link', { name: 'BIG +1.23%' });
    expect(big).toHaveTextContent('BIG');
    expect(big).toHaveTextContent('+1.23%');
    const tiny = screen.getByRole('link', { name: 'TINY +2.00%' });
    expect(tiny.textContent).toBe('');
  });

  it('draws a missing change as a neutral tile with a dash, and gives a missing size the median', async () => {
    serve({ map: tiles });
    await renderApp(<NiftyMap />);
    const flat = screen.getByRole('link', { name: 'FLAT, change not available' });
    expect(flat).toHaveAttribute('data-step', '0');
    expect(flat).toHaveTextContent(DASH);
    // The caps present are 1e12, 8e11, 5e11 and 1: the median is 6.5e11, so NOCAP is bigger than FLAT.
    const area = (name: string) => {
      const el = screen.getByRole('link', { name }).closest('li') as HTMLElement;
      return parseFloat(el.style.width) * parseFloat(el.style.height);
    };
    expect(area('NOCAP +0.50%')).toBeGreaterThan(area('FLAT, change not available'));
    expect(area('NOCAP +0.50%')).toBeLessThan(area('M&M ' + MINUS + '0.81%'));
  });

  it('colours a tile by the size of its move', async () => {
    serve({ map: tiles });
    await renderApp(<NiftyMap />);
    expect(screen.getByRole('link', { name: 'BIG +1.23%' })).toHaveAttribute('data-step', '2');
    expect(screen.getByRole('link', { name: 'TINY +2.00%' })).toHaveAttribute('data-step', '3');
  });

  it('explains the colours with a legend that runs to 3% either side', async () => {
    serve({ map: tiles });
    await renderApp(<NiftyMap />);
    const legend = screen.getByRole('group', { name: 'Colour scale' });
    expect(legend).toHaveTextContent(`${MINUS}3% or less`);
    expect(legend).toHaveTextContent('+3% or more');
    expect(within(legend).getAllByTestId('swatch')).toHaveLength(9);
  });

  it('points to the movers list as its text alternative', async () => {
    serve({ map: tiles });
    await renderApp(<NiftyMap />);
    const region = screen.getByRole('region', { name: /Nifty 50 map/ });
    expect(region).toHaveAccessibleDescription(/movers list/i);
  });

  it('gives a tooltip with the name, the change and the market cap', async () => {
    serve({ map: tiles });
    await renderApp(<NiftyMap />);
    await userEvent.setup().hover(screen.getByRole('link', { name: 'BIG +1.23%' }));
    const tip = await screen.findAllByText(/Big Industries/);
    expect(tip[0].textContent).toBe('Big Industries \u00B7 +1.23% \u00B7 Market cap ₹1,00,000 Cr');
  });

  it('says in the tooltip when a size is the median standing in for a missing market cap', async () => {
    serve({ map: tiles });
    await renderApp(<NiftyMap />);
    await userEvent.setup().hover(screen.getByRole('link', { name: 'NOCAP +0.50%' }));
    const tip = await screen.findAllByText(/No Cap Ltd/);
    expect(tip[0].textContent).toBe(
      `No Cap Ltd \u00B7 +0.50% \u00B7 Market cap ${DASH} (not in the warehouse yet; drawn at the median size)`,
    );
  });

  it('leaves out a stock only when it has no symbol to name it by, and says so when nothing is left', async () => {
    serve({ map: [] });
    await renderApp(<NiftyMap />);
    expect(screen.getByText('No stocks to map yet')).toBeInTheDocument();
  });
});

describe('SentimentPanel', () => {
  it('counts the last session and links each most-covered stock to its news', async () => {
    await renderApp(<SentimentPanel />);
    expect(screen.getByText('27 bullish · 15 bearish · 1 neutral')).toBeInTheDocument();
    const covered = screen.getByRole('list', { name: 'Most covered' });
    const first = within(covered).getAllByRole('listitem')[0];
    expect(first).toHaveTextContent('HDFCBANK (3)');
    expect(within(first).getByRole('link', { name: 'HDFCBANK' })).toHaveAttribute('href', '/news?symbols=HDFCBANK');
  });

  it('has a 14-day strip with a table for those who cannot see it', async () => {
    const { container } = await renderApp(<SentimentPanel />);
    expect(container.querySelectorAll('[data-day]')).toHaveLength(14);
    const table = screen.getByRole('table', { name: 'News sentiment by day' });
    expect(within(table).getAllByRole('row')).toHaveLength(15);
  });

  it('shows an empty state when no news was scored', async () => {
    serve({ sentiment: { ...base.sentiment, last_session: { bullish: 0, bearish: 0, neutral: 0 }, most_covered: [] } });
    await renderApp(<SentimentPanel />);
    expect(screen.getByText('No news scored in the last session')).toBeInTheDocument();
  });
});

describe('NiftyPanel', () => {
  it('shows the level, the move and a chart that ends on the last session', async () => {
    await renderApp(<NiftyPanel />);
    expect(screen.getByText('26,746.05')).toBeInTheDocument();
    const chart = screen.getByRole('img', { name: /^Nifty 50 close, / });
    expect(chart).toHaveAccessibleName(/to Wed 9 Dec 2026: /);
    expect(screen.getByRole('radio', { name: '3M' })).toBeChecked();
  });

  it('ends the chart on the close it reports as the level', () => {
    // The sample's last bar and its headline close are the same session; the panel relies on that.
    expect(base.nifty.bars_1y[base.nifty.bars_1y.length - 1].close).toBe(base.nifty.close);
  });

  it('has no range control when there is nothing to chart', async () => {
    serve({ nifty: { ...base.nifty, close: null, change: null, change_pct: null, bars_1y: [] } });
    await renderApp(<NiftyPanel />);
    expect(screen.getByText('No Nifty 50 data yet')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Range' })).not.toBeInTheDocument();
  });

  it('switches the range of the chart', async () => {
    await renderApp(<NiftyPanel />);
    const user = userEvent.setup();
    expect(screen.getByRole('img', { name: /^Nifty 50 close, Wed 9 Sep 2026 to / })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '1M' }));
    expect(screen.getByRole('img', { name: /^Nifty 50 close, Mon 9 Nov 2026 to / })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '1Y' }));
    expect(screen.getByRole('img', { name: /^Nifty 50 close, Tue 9 Dec 2025 to / })).toBeInTheDocument();
  });

  it('disables a range the history does not reach, and says why', async () => {
    serve({ nifty: { ...base.nifty, bars_1y: base.nifty.bars_1y.slice(-30) } });
    await renderApp(<NiftyPanel />);
    expect(screen.getByRole('radio', { name: '1M' })).toBeEnabled();
    for (const name of ['3M', '6M', '1Y']) expect(screen.getByRole('radio', { name })).toBeDisabled();
    expect(screen.getByText('Longer ranges need more history than the warehouse has so far.')).toBeInTheDocument();
    // The chart falls back to what there is rather than showing nothing.
    expect(screen.getByRole('img', { name: /^Nifty 50 close, / })).toBeInTheDocument();
  });

  it('shows a dash, not zero, for a missing level', async () => {
    serve({ nifty: { ...base.nifty, close: null, change: null, change_pct: null } });
    await renderApp(<NiftyPanel />);
    expect(screen.getAllByText(DASH).length).toBeGreaterThan(0);
    expect(screen.queryByText('0.00')).not.toBeInTheDocument();
  });
});

describe('Markets page', () => {
  it('shows the title, the as-of line and every panel in the sketch order', async () => {
    await renderApp(<Markets />);
    expect(screen.getByRole('heading', { level: 1, name: 'Markets' })).toBeInTheDocument();
    expect(screen.getByText('Close of Wed 9 Dec 2026')).toBeInTheDocument();
    const names = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(names).toEqual([
      'Nifty 50',
      'Breadth',
      'Movers',
      'Nifty 50 map · size = market cap · colour = 1-day change',
      'News sentiment · last session',
      'Market-wide · next session',
    ]);
  });

  it('shows one fixed error with a retry, and no panels, when the overview cannot be read, and never the error text', async () => {
    source.overview.mockReset().mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.7:8000'));
    await renderApp(<Markets />);
    expect(screen.getByRole('heading', { level: 1, name: 'Markets' })).toBeInTheDocument();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("Can't reach FinAiMine right now. Nothing is shown rather than old numbers.");
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText(/ECONNREFUSED/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Close of/)).not.toBeInTheDocument();
    expect(screen.queryAllByRole('heading', { level: 2 })).toHaveLength(0);
  });

  it('retries from the page error and then shows the panels', async () => {
    source.overview.mockReset().mockRejectedValueOnce(new Error('down')).mockImplementation(async () => base);
    await renderApp(<Markets />);
    const user = userEvent.setup();
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryAllByRole('alert')).toHaveLength(0));
    expect(screen.getByText('Close of Wed 9 Dec 2026')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(6);
  });

  it('shows one dated notice over the last good panels when a later read fails', async () => {
    source.overview.mockReset().mockImplementationOnce(async () => base).mockRejectedValue(new Error('down'));
    const { client } = await renderApp(<Markets />);
    await act(async () => {
      await client.refetchQueries({ queryKey: ['in', 'overview'] });
    });
    await waitFor(() => expect(screen.getAllByText(/^As of your last successful load, \d\d:\d\d$/)).toHaveLength(1));
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
    // The panels still draw what the session holds, without a notice of their own.
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(6);
    expect(screen.getByText('36 up · 12 down · 1 unchanged')).toBeInTheDocument();
    expect(screen.getByText('Close of Wed 9 Dec 2026')).toBeInTheDocument();
  });

  it('keeps the other panels when one cannot draw its data', async () => {
    // React reports a render error to the console and to the window before the boundary catches it; both are expected here.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const quiet = (event: ErrorEvent) => event.preventDefault();
    window.addEventListener('error', quiet);
    serve({ movers: null as never });
    await renderApp(<Markets />);
    window.removeEventListener('error', quiet);
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(within(screen.getByRole('region', { name: 'Movers' })).getByRole('alert')).toBe(alerts[0]);
    expect(screen.getByText('36 up · 12 down · 1 unchanged')).toBeInTheDocument();
    // The map still draws all 50 tiles.
    expect(within(screen.getByRole('region', { name: /Nifty 50 map/ })).getAllByRole('link')).toHaveLength(base.map.length);
  });

  it('shows skeletons, not a blank page, while the overview loads', async () => {
    source.overview.mockReset().mockImplementation(() => new Promise<MarketOverview>(() => undefined));
    await renderApp(<Markets />);
    expect(screen.getByRole('heading', { level: 1, name: 'Markets' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(6);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });
});

describe('ModelPanel when some beat but there is nothing to list', () => {
  it('says so in one line, with no empty headed lists', async () => {
    serve({ model: { ...base.model!, top_up: [], top_down: [] } });
    await renderApp(<ModelPanel />);
    expect(screen.getByText('No stock has an estimate to list right now.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText('Largest up')).not.toBeInTheDocument();
    expect(screen.queryByText('Largest down')).not.toBeInTheDocument();
    expect(screen.getByText('Not financial advice.')).toBeInTheDocument();
  });

  it('leaves out only the list that is empty', async () => {
    serve({ model: { ...base.model!, top_down: [] } });
    await renderApp(<ModelPanel />);
    expect(screen.getByRole('list', { name: 'Largest up estimates' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Largest down estimates' })).not.toBeInTheDocument();
  });

  it('shows the accuracy it has and a dash for the one it lacks', async () => {
    serve({ model: { ...base.model!, baseline_direction_accuracy_pct: null } });
    await renderApp(<ModelPanel />);
    const line = screen.getByText(/right vs/);
    expect(line).toHaveTextContent('49.7% right vs');
    expect(line).toHaveTextContent(DASH);
    expect(line).not.toHaveTextContent('51.4');
  });

  it('shows one dash when neither accuracy is there', async () => {
    serve({ model: { ...base.model!, test_direction_accuracy_pct: null, baseline_direction_accuracy_pct: null } });
    await renderApp(<ModelPanel />);
    expect(screen.queryByText(/right vs/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Direction accuracy' }).closest('p')).toHaveTextContent(DASH);
  });
});

describe('Markets page viewer and permission states', () => {
  it('omits ModelPanel and stretches SentimentPanel across the full row for a viewer', async () => {
    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: false });
    serve({ model: null });
    await renderApp(<Markets />);
    const names = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(names).toEqual([
      'Nifty 50',
      'Breadth',
      'Movers',
      'Nifty 50 map · size = market cap · colour = 1-day change',
      'News sentiment · last session',
    ]);
    const sentimentWrap = screen.getByRole('region', { name: /News sentiment/ }).parentElement as HTMLElement;
    expect(sentimentWrap).toHaveClass(marketStyles.wide);
    expect(sentimentWrap).not.toHaveClass(marketStyles.sentiment);
  });

  it('omits ModelPanel for a viewer even if overview.model is non-null', async () => {
    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: false });
    await renderApp(<Markets />);
    expect(screen.queryByRole('heading', { level: 2, name: 'Market-wide · next session' })).not.toBeInTheDocument();
  });

  it('shows ModelPanel when the server grants predictions to a viewer', async () => {
    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: true });
    await renderApp(<Markets />);
    expect(screen.getByRole('heading', { level: 2, name: 'Market-wide · next session' })).toBeInTheDocument();
    const sentimentWrap = screen.getByRole('region', { name: /News sentiment/ }).parentElement as HTMLElement;
    expect(sentimentWrap).toHaveClass(marketStyles.sentiment);
  });

  it('still renders ModelPanel with its empty state for a reader when overview.model is null', async () => {
    source.me.mockResolvedValue({ username: 'sam', role: 'reader', predictions: true });
    serve({ model: null });
    await renderApp(<Markets />);
    expect(screen.getByRole('heading', { level: 2, name: 'Market-wide · next session' })).toBeInTheDocument();
    expect(screen.getByText('No model estimates yet')).toBeInTheDocument();
  });

  it('does not flash ModelPanel while /api/me is loading or has failed', async () => {
    source.me.mockReturnValue(new Promise(() => undefined));
    const pending = await renderApp(<Markets />);
    expect(screen.queryByRole('heading', { level: 2, name: 'Market-wide · next session' })).not.toBeInTheDocument();
    const pendingWrap = screen.getByRole('region', { name: /News sentiment/ }).parentElement as HTMLElement;
    expect(pendingWrap).toHaveClass(marketStyles.wide);
    pending.unmount();

    source.me.mockRejectedValue(new Error('down'));
    await renderApp(<Markets />);
    expect(screen.queryByRole('heading', { level: 2, name: 'Market-wide · next session' })).not.toBeInTheDocument();
    const failedWrap = screen.getByRole('region', { name: /News sentiment/ }).parentElement as HTMLElement;
    expect(failedWrap).toHaveClass(marketStyles.wide);
  });
});

describe('Movers on a phone', () => {
  it('drops name, vs Nifty and the line, but keeps the Delivery column on the delivery-spikes list', async () => {
    setWidth(390);
    await renderApp(<Movers />);
    const headers = () => within(screen.getByRole('tabpanel')).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers()).toEqual(['Symbol', 'Close', '1D', 'Watchlist']);
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Delivery spikes' }));
    expect(headers()).toEqual(['Symbol', '1D', 'Delivery', 'Watchlist']);
    const first = within(screen.getByRole('tabpanel')).getAllByRole('row')[1];
    const spike = base.movers.delivery_spikes[0];
    expect(within(first).getAllByRole('cell')[2]).toHaveTextContent(`${spike.delivery_pct?.toFixed(1)}%`);
  });
});

describe('NiftyMap on a phone', () => {
  const links = () => within(screen.getByRole('region', { name: /Nifty 50 map/ })).getAllByRole('link');

  it('merges tiles too thin to tap into one Others tile that lists them, and leaves no other tile too thin to hit', async () => {
    setWidth(390);
    await renderApp(<NiftyMap />);
    const all = links();
    const others = all.filter((l) => l.dataset.others);
    expect(others).toHaveLength(1);
    expect(others[0]).toHaveAttribute('href', '/stocks');
    // It says what it is on the tile, not only to a screen reader.
    expect(others[0]).toHaveTextContent(/^Others \d+ stocks$/);

    const stockLinks = all.filter((l) => !l.dataset.others);
    const drawn = new Set(stockLinks.map((l) => (l.getAttribute('aria-label') as string).split(/[ ,]/)[0]));
    const merged = base.map.map((m) => m.symbol).filter((s) => !drawn.has(s));
    expect(merged.length).toBeGreaterThan(1);
    expect(others[0]).toHaveAccessibleName(`Others ${merged.length} stocks: ${[...merged].sort().join(', ')}`);

    for (const link of stockLinks) {
      const cell = link.closest('li') as HTMLElement;
      expect(Math.min(parseFloat(cell.style.width), parseFloat(cell.style.height))).toBeGreaterThanOrEqual(26);
    }
    const cell = others[0].closest('li') as HTMLElement;
    expect(Math.min(parseFloat(cell.style.width), parseFloat(cell.style.height))).toBeGreaterThanOrEqual(26);
    // Everything is accounted for: a tile or the merged one.
    expect(stockLinks.length + merged.length).toBe(base.map.length);
  });

  it('draws the merged tile neutral, and names the merged stocks in its tooltip', async () => {
    setWidth(390);
    await renderApp(<NiftyMap />);
    const others = links().find((l) => l.dataset.others) as HTMLElement;
    expect(others).toHaveAttribute('data-step', '0');
    await userEvent.setup().hover(others);
    const tip = await screen.findAllByText(/^Others \d+ stocks: /);
    expect(tip[0].textContent).toContain(others.getAttribute('aria-label'));
  });

  it('names every tile with the words it shows, in order (WCAG 2.5.3), whatever its size', async () => {
    setWidth(390);
    await renderApp(<NiftyMap />);
    const labelled = links().filter((l) => (l.textContent ?? '').trim() !== '');
    expect(labelled.length).toBeGreaterThan(0);
    for (const link of labelled) {
      expect(link.getAttribute('aria-label')).toContain((link.textContent ?? '').trim().replace(/\s+/g, ' '));
      // Words separated by a space in the markup, so the visible text reads as the name does.
      expect(link.textContent).toMatch(/\S \S/);
    }
  });

  it('marks a falling tile and the falling swatches, so a texture can back the colour up for deuteranopia', async () => {
    setWidth(390);
    await renderApp(<NiftyMap />);
    const falling = links().filter((l) => l.dataset.pole === 'down');
    const rising = links().filter((l) => l.dataset.pole === 'up');
    expect(falling.length).toBeGreaterThan(0);
    expect(rising.length).toBeGreaterThan(0);
    for (const l of falling) expect(l.getAttribute('aria-label')).toMatch(/\u2212/);
    const swatches = screen.getAllByTestId('swatch').map((s) => s.dataset.pole ?? 'neutral');
    expect(swatches).toEqual(['down', 'down', 'down', 'down', 'neutral', 'up', 'up', 'up', 'up']);
  });

  it('does not merge anything on a wide screen', async () => {
    await renderApp(<NiftyMap />);
    expect(links()).toHaveLength(base.map.length);
    expect(links().some((l) => l.dataset.others)).toBe(false);
  });

  it('states every step boundary in the legend', async () => {
    await renderApp(<NiftyMap />);
    expect(screen.getByRole('group', { name: 'Colour scale' })).toHaveTextContent('Steps at 0.25%, 1%, 2% and 3% (1-day change).');
  });

  it('hides the range picker on an older server with no returns_pct', async () => {
    serve({ map: base.map.map(({ returns_pct: _old, ...rest }) => rest) });
    await renderApp(<NiftyMap />);
    expect(screen.queryByRole('radiogroup', { name: 'Range' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Range:/ })).toBeNull();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('colour = 1-day change');
  });

  it('switches range, updates heading/legend/colours, keeps layout stable, and treats explicit null as short history', async () => {
    const tiles: MapTile[] = [
      {
        symbol: 'BIG',
        name: 'Big Industries',
        market_cap: 1e12,
        ret_1d_pct: 1.25,
        returns_pct: { '1D': 1.25, '1Y': 1234.4, '10Y': null },
      },
      {
        symbol: 'MID',
        name: 'Mid Corp',
        market_cap: 6e11,
        ret_1d_pct: -0.5,
        returns_pct: { '1D': -0.5, '1Y': 0, '10Y': null },
      },
    ];
    serve({ map: tiles });
    await renderApp(<NiftyMap />);
    const positions = () =>
      screen.getAllByRole('link').map((el) => {
        const li = el.closest('li') as HTMLElement;
        return [li.style.left, li.style.top, li.style.width, li.style.height, el.getAttribute('href')];
      });
    const before = positions();

    await userEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('colour = 1-year change');
    expect(screen.getByRole('group', { name: 'Colour scale' })).toHaveTextContent('Steps at 4%, 16%, 32% and 50% (1-year change).');
    expect(screen.getByRole('group', { name: 'Colour scale' })).toHaveTextContent('+50% or more');
    expect(screen.getByRole('link', { name: 'BIG +1,234%' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'MID 0.00%' })).toHaveAttribute('data-step', '0');
    expect(positions()).toEqual(before);

    // Explicit null never falls back to ret_1d_pct.
    await userEvent.click(screen.getByRole('radio', { name: '10Y' }));
    const big10y = screen.getByRole('link', { name: 'BIG, history too short' });
    expect(big10y).toHaveAttribute('data-step', '0');
    expect(big10y).toHaveTextContent(DASH);
    await userEvent.hover(big10y);
    expect((await screen.findAllByText(/history too short for 10-year change/))[0]).toBeInTheDocument();
    expect(positions()).toEqual(before);
  });
});

describe('SentimentPanel strip', () => {
  it('leaves out a part with no articles, so no gap is left for it', async () => {
    const days = base.sentiment.daily_14.map((d, i) => (i === 0 ? { ...d, neutral: 0, bearish: 0 } : d));
    serve({ sentiment: { ...base.sentiment, daily_14: days } });
    const { container } = await renderApp(<SentimentPanel />);
    const first = container.querySelector('[data-day]') as HTMLElement;
    expect(first.querySelectorAll('[data-tone]')).toHaveLength(1);
    expect(first.querySelector('[data-tone="up"]')).toBeInTheDocument();
  });
});

describe('a panel that cannot draw', () => {
  it('names itself in the developer console and shows only its own fixed error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const quiet = (event: ErrorEvent) => event.preventDefault();
    window.addEventListener('error', quiet);
    serve({ breadth: null as never });
    await renderApp(<Markets />);
    window.removeEventListener('error', quiet);
    expect(within(screen.getByRole('region', { name: 'Breadth' })).getByRole('alert')).toBeInTheDocument();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(log.mock.calls.some((c) => String(c[0]).includes('Panel "Breadth"'))).toBe(true);
  });
});

describe('minimising panels on Markets', () => {
  it('shows six toggles for permitted users and five without predictions', async () => {
    const first = await renderApp(<Markets />, { controller: createMemoryStore().controller });
    const labels = screen.getAllByRole('button', { name: /^Minimise / }).map((b) => b.getAttribute('aria-label'));
    expect(labels).toEqual([
      'Minimise Nifty 50',
      'Minimise Breadth',
      'Minimise Movers',
      'Minimise Nifty 50 map',
      'Minimise News sentiment',
      'Minimise Model',
    ]);
    first.unmount();

    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: false });
    await renderApp(<Markets />, { controller: createMemoryStore().controller });
    const viewerLabels = screen.getAllByRole('button', { name: /^Minimise / }).map((b) => b.getAttribute('aria-label'));
    expect(viewerLabels).toEqual([
      'Minimise Nifty 50',
      'Minimise Breadth',
      'Minimise Movers',
      'Minimise Nifty 50 map',
      'Minimise News sentiment',
    ]);
  });

  it('keeps the arrow last after h2 and action, supports keyboard toggle, removes action and aria-describedby when closed, and preserves Explain buttons', async () => {
    const store = createMemoryStore();
    const user = userEvent.setup();
    await renderApp(<Markets />, { controller: store.controller });

    const mapRegion = screen.getByRole('region', { name: /Nifty 50 map/ });
    const mapToggle = within(mapRegion).getByRole('button', { name: 'Minimise Nifty 50 map' });
    const mapHeader = mapRegion.querySelector('header') as HTMLElement;
    const mapHeading = within(mapRegion).getByRole('heading', { level: 2 });
    const mapRange = within(mapRegion).getByRole('radiogroup', { name: 'Range' });
    expect(mapHeader.lastElementChild).toBe(mapToggle);
    expect(mapHeading.compareDocumentPosition(mapToggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mapRange.compareDocumentPosition(mapToggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mapRegion).toHaveAttribute('aria-describedby');
    expect(within(mapRegion).getByRole('button', { name: 'market cap' })).toBeInTheDocument();

    // Keyboard toggle keeps focus on the same button.
    mapToggle.focus();
    await user.keyboard('{Enter}');
    expect(mapToggle).toHaveFocus();
    expect(mapToggle).toHaveAttribute('aria-expanded', 'false');
    expect(mapToggle).toHaveAccessibleName('Open Nifty 50 map');
    expect(mapRegion).toHaveAttribute('data-closed', 'true');
    expect(mapRegion).not.toHaveAttribute('aria-describedby');
    expect(within(mapRegion).queryByRole('radiogroup', { name: 'Range' })).toBeNull();
    const controlled = document.getElementById(mapToggle.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(controlled).toHaveAttribute('hidden');
    // Heading Explain button remains clickable while minimised.
    expect(within(mapRegion).getByRole('button', { name: 'market cap' })).toBeInTheDocument();

    await act(async () => {
      await store.controller.flushAll();
    });
    const saved = store.puts.filter((p) => p.key === 'prefs').pop()?.value as { tilesClosed?: string[] } | undefined;
    expect(saved?.tilesClosed).toEqual(['markets.map']);
  });

  it('retains Nifty range, map range and Movers tab across minimise/reopen and across remount for saved state', async () => {
    const store = createMemoryStore();
    const user = userEvent.setup();
    const first = await renderApp(<Markets />, { controller: store.controller });

    const niftyRegion = screen.getByRole('region', { name: 'Nifty 50' });
    await user.click(within(niftyRegion).getByRole('radio', { name: '1M' }));
    await user.click(within(niftyRegion).getByRole('button', { name: 'Minimise Nifty 50' }));
    await user.click(within(niftyRegion).getByRole('button', { name: 'Open Nifty 50' }));
    expect(within(niftyRegion).getByRole('radio', { name: '1M' })).toBeChecked();

    const moversRegion = screen.getByRole('region', { name: 'Movers' });
    await user.click(within(moversRegion).getByRole('tab', { name: 'Losers' }));
    await user.click(within(moversRegion).getByRole('button', { name: 'Minimise Movers' }));
    expect(within(screen.getByRole('region', { name: 'Breadth' })).getByRole('button', { name: 'Minimise Breadth' })).toHaveAttribute('aria-expanded', 'true');
    await user.click(within(moversRegion).getByRole('button', { name: 'Open Movers' }));
    expect(within(moversRegion).getByRole('tab', { name: 'Losers' })).toHaveAttribute('aria-selected', 'true');

    const mapRegion = screen.getByRole('region', { name: /Nifty 50 map/ });
    await user.click(within(mapRegion).getByRole('radio', { name: '1Y' }));
    await user.click(within(mapRegion).getByRole('button', { name: 'Minimise Nifty 50 map' }));
    await user.click(within(mapRegion).getByRole('button', { name: 'Open Nifty 50 map' }));
    expect(within(mapRegion).getByRole('heading', { level: 2 })).toHaveTextContent('colour = 1-year change');

    await user.click(within(screen.getByRole('region', { name: 'Breadth' })).getByRole('button', { name: 'Minimise Breadth' }));
    first.unmount();

    await renderApp(<Markets />, { controller: store.controller });
    expect(screen.getByRole('button', { name: 'Open Breadth' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Minimise Movers' })).toHaveAttribute('aria-expanded', 'true');
  }, 15_000);

  it('stays collapsible during loading and empty states and when a panel errors', async () => {
    source.overview.mockReset().mockImplementation(() => new Promise<MarketOverview>(() => undefined));
    const loading = await renderApp(<Markets />, { controller: createMemoryStore().controller });
    const loadingBtn = screen.getByRole('button', { name: 'Minimise Breadth' });
    await userEvent.click(loadingBtn);
    expect(loadingBtn).toHaveAttribute('aria-expanded', 'false');
    loading.unmount();

    serve({ breadth: { up: 0, down: 0, unchanged: 0, missing: 0, delivery_spikes: 0 } });
    const empty = await renderApp(<Markets />, { controller: createMemoryStore().controller });
    const emptyBtn = screen.getByRole('button', { name: 'Minimise Breadth' });
    await userEvent.click(emptyBtn);
    expect(emptyBtn).toHaveAttribute('aria-expanded', 'false');
    empty.unmount();

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const quiet = (event: ErrorEvent) => event.preventDefault();
    window.addEventListener('error', quiet);
    serve({ breadth: null as never });
    await renderApp(<Markets />, { controller: createMemoryStore().controller });
    window.removeEventListener('error', quiet);
    const errBtn = screen.getByRole('button', { name: 'Minimise Breadth' });
    expect(within(screen.getByRole('region', { name: 'Breadth' })).getByRole('alert')).toBeInTheDocument();
    await userEvent.click(errBtn);
    expect(errBtn).toHaveAttribute('aria-expanded', 'false');
    expect(within(screen.getByRole('region', { name: 'Breadth' })).queryByRole('alert')).toBeNull();
  });
});

describe('NiftyMap with more than 100 stocks', () => {
  const makeMany = (count: number): MapTile[] =>
    Array.from({ length: count }, (_, i) => ({
      symbol: `S${String(i + 1).padStart(3, '0')}`,
      name: `Stock ${i + 1}`,
      // Put some missing caps near the front so we verify unknown caps go last.
      market_cap: i < 5 ? null : (count - i) * 1e9,
      ret_1d_pct: i % 2 === 0 ? 1.2 : -0.8,
      returns_pct: { '1D': i % 2 === 0 ? 1.2 : -0.8, '1Y': i % 2 === 0 ? 12 : -8 },
    }));

  it('draws all 100 tiles with no Show all controls when there are exactly 100 stocks', async () => {
    serve({ map: makeMany(100) });
    await renderApp(<NiftyMap />);
    const region = screen.getByRole('region', { name: /Nifty 50 map/ });
    expect(within(region).getAllByRole('link')).toHaveLength(100);
    expect(within(region).queryByRole('button', { name: /Show all/i })).toBeNull();
    expect(within(region).queryByText(/100 largest of/)).toBeNull();
  });

  it('shows the 100 largest (unknown caps last) of 503 stocks, expands to all 503, keeps focus and survives range change', async () => {
    const user = userEvent.setup();
    serve({ map: makeMany(503) });
    await renderApp(<NiftyMap />);
    const region = screen.getByRole('region', { name: /Nifty 50 map/ });
    expect(within(region).getAllByRole('link')).toHaveLength(100);
    // S001..S005 have null market cap so they must NOT be in the 100 largest.
    const drawn = within(region).getAllByRole('link').map((l) => l.getAttribute('aria-label')?.split(/[ ,]/)[0]);
    expect(drawn).not.toContain('S001');
    expect(drawn).toContain('S006');
    expect(drawn).toContain('S105');
    expect(drawn).not.toContain('S106');
    expect(within(region).getByText('The 100 largest of 503 stocks')).toBeInTheDocument();

    const toggle = within(region).getByRole('button', { name: 'Show all' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAccessibleName('Show the 100 largest');
    expect(within(region).getByText('All 503 stocks')).toBeInTheDocument();
    expect(within(region).getAllByRole('link')).toHaveLength(503);

    // Survives a range change.
    await user.click(within(region).getByRole('radio', { name: '1Y' }));
    expect(within(region).getByText('All 503 stocks')).toBeInTheDocument();
    expect(within(region).getAllByRole('link')).toHaveLength(503);

    // Collapse back.
    await user.click(toggle);
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(region).getByText('The 100 largest of 503 stocks')).toBeInTheDocument();
    expect(within(region).getAllByRole('link')).toHaveLength(100);
  }, 20_000);
});

describe('NiftyMap index membership filtering (maps)', () => {
  const withMaps = (symbol: string, cap: number | null, ret: number | null, maps?: string[] | null): MapTile => ({
    symbol,
    name: `${symbol} Ltd`,
    market_cap: cap,
    ret_1d_pct: ret,
    maps,
  });

  it('shows only tiles containing nifty50 on India when maps is present', async () => {
    serve({
      map: [
        withMaps('RELIANCE', 2e12, 1.2, ['nifty50', 'niftybank']),
        withMaps('NONIDX', 1.5e12, -0.5, []),
        withMaps('BANKONLY', 1.2e12, 0.8, ['niftybank']),
        withMaps('TCS', 1e12, 0.3, ['nifty50']),
      ],
    });
    await renderApp(<NiftyMap />);
    const region = screen.getByRole('region', { name: /Nifty 50 map/ });
    const drawn = within(region).getAllByRole('link').map((l) => l.getAttribute('aria-label')?.split(/[ ,]/)[0]);
    expect(drawn).toEqual(['RELIANCE', 'TCS']);
  });

  it('shows only tiles containing sp500 on /us when maps is present', async () => {
    source.me.mockResolvedValue({ username: 'reader1', role: 'reader_plus', predictions: true, us_access: true });
    serve({
      map: [
        withMaps('AAPL', 3e12, 1.5, ['sp500']),
        withMaps('EXTRA', 2.5e12, -0.4, []),
        withMaps('OTHER', 2e12, 0.9, ['nasdaq100']),
        withMaps('MSFT', 1.8e12, 0.6, ['sp500', 'nasdaq100']),
      ],
    });
    await renderApp(<NiftyMap />, { path: '/us' });
    const region = screen.getByRole('region', { name: /S&P 500 map/ });
    const drawn = within(region).getAllByRole('link').map((l) => l.getAttribute('aria-label')?.split(/[ ,]/)[0]);
    expect(drawn).toEqual(['AAPL', 'MSFT']);
  });

  it('shows all tiles while maps is null or absent (older server or list not read yet)', async () => {
    serve({
      map: [
        withMaps('AAA', 2e12, 1.0, null),
        withMaps('BBB', 1e12, -1.0, null),
      ],
    });
    const nullView = await renderApp(<NiftyMap />);
    expect(within(screen.getByRole('region', { name: /Nifty 50 map/ })).getAllByRole('link')).toHaveLength(2);
    nullView.unmount();

    serve({
      map: [
        withMaps('CCC', 2e12, 1.0),
        withMaps('DDD', 1e12, -1.0),
      ],
    });
    await renderApp(<NiftyMap />);
    expect(within(screen.getByRole('region', { name: /Nifty 50 map/ })).getAllByRole('link')).toHaveLength(2);
  });

  it('shows only matching tiles when some tiles carry arrays and another has null', async () => {
    serve({
      map: [
        withMaps('INIDX', 2e12, 1.0, ['nifty50']),
        withMaps('UNKNOWN', 1.5e12, 0.5, null),
        withMaps('OUTIDX', 1e12, -0.5, []),
      ],
    });
    await renderApp(<NiftyMap />);
    const drawn = within(screen.getByRole('region', { name: /Nifty 50 map/ }))
      .getAllByRole('link')
      .map((l) => l.getAttribute('aria-label')?.split(/[ ,]/)[0]);
    expect(drawn).toEqual(['INIDX']);
  });

  it('shows the empty state when maps is known and no stock belongs to the index', async () => {
    serve({
      map: [
        withMaps('AAA', 2e12, 1.0, []),
        withMaps('BBB', 1e12, -1.0, ['niftybank']),
      ],
    });
    await renderApp(<NiftyMap />);
    expect(screen.getByText('No stocks to map yet')).toBeInTheDocument();
  });

  it('filters by maps before applying the TOP_LIMIT cut of 100', async () => {
    source.me.mockResolvedValue({ username: 'reader1', role: 'reader_plus', predictions: true, us_access: true });
    const nonMembers = Array.from({ length: 30 }, (_, i) =>
      withMaps(`BIG${String(i + 1).padStart(2, '0')}`, (500 - i) * 1e10, 1.0, []),
    );
    const members = Array.from({ length: 90 }, (_, i) =>
      withMaps(`MEM${String(i + 1).padStart(2, '0')}`, (200 - i) * 1e9, 0.5, ['sp500']),
    );
    serve({ map: [...nonMembers, ...members] });
    const under = await renderApp(<NiftyMap />, { path: '/us' });
    const underRegion = screen.getByRole('region', { name: /S&P 500 map/ });
    expect(within(underRegion).getAllByRole('link')).toHaveLength(90);
    expect(within(underRegion).queryByRole('button', { name: 'Show all' })).toBeNull();
    expect(within(underRegion).queryByText(/100 largest/)).toBeNull();
    under.unmount();

    const moreMembers = Array.from({ length: 120 }, (_, i) =>
      withMaps(`SP${String(i + 1).padStart(3, '0')}`, (200 - i) * 1e9, 0.5, ['sp500']),
    );
    serve({ map: [...nonMembers, ...moreMembers] });
    await renderApp(<NiftyMap />, { path: '/us' });
    const overRegion = screen.getByRole('region', { name: /S&P 500 map/ });
    expect(within(overRegion).getAllByRole('link')).toHaveLength(100);
    expect(within(overRegion).getByText('The 100 largest of 120 stocks')).toBeInTheDocument();
    const drawn = within(overRegion)
      .getAllByRole('link')
      .map((l) => l.getAttribute('aria-label')?.split(/[ ,]/)[0]);
    expect(drawn.some((s) => s?.startsWith('BIG'))).toBe(false);
    expect(drawn).toContain('SP001');
  });

  it('leaves movers, breadth, sentiment and model untouched on Markets when map filters stocks out', async () => {
    serve({
      map: [
        withMaps('RELIANCE', 2e12, 1.2, ['nifty50']),
        withMaps('EXTRA', 1e12, -0.8, []),
      ],
    });
    await renderApp(<Markets />);
    const mapRegion = screen.getByRole('region', { name: /Nifty 50 map/ });
    expect(within(mapRegion).getAllByRole('link')).toHaveLength(1);
    expect(screen.getByText('36 up · 12 down · 1 unchanged')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Movers' })).getAllByRole('row').length).toBeGreaterThan(2);
    expect(screen.getByText('27 bullish · 15 bearish · 1 neutral')).toBeInTheDocument();
    expect(screen.getByText(/15 of 46 stocks beat the baseline/)).toBeInTheDocument();
  });
});

describe('Markets index choice', () => {
  function RouteProbe() {
    const location = useLocation();
    const type = useNavigationType();
    return (
      <output data-testid="route" data-type={type}>
        {location.pathname + location.search}
      </output>
    );
  }

  const bankBars = [
    { date: '2026-09-09', close: 50000 },
    { date: '2026-11-09', close: 51000 },
    { date: '2026-12-08', close: 52000 },
    { date: '2026-12-09', close: 52500 },
  ];
  const sensexBars = [
    { date: '2026-09-09', close: 80000 },
    { date: '2026-11-09', close: 81000 },
    { date: '2026-12-08', close: 82000 },
    { date: '2026-12-09', close: 81500 },
  ];

  const threeIndexes = [
    { id: 'nifty50', name: 'Nifty 50', ...({} as object) },
    { id: 'niftybank', name: 'Bank Nifty', close: 52500, change: 500, change_pct: 0.96, date: '2026-12-09', bars_1y: bankBars },
    { id: 'sensex', name: 'SENSEX', close: 81500, change: -500, change_pct: -0.61, date: '2026-12-09', bars_1y: sensexBars },
  ];

  const withThreeIndexes = (patch: Partial<MarketOverview> = {}) => {
    serve({
      indexes: [
        { id: 'nifty50', name: 'Nifty 50', ...base.nifty },
        threeIndexes[1] as NonNullable<MarketOverview['indexes']>[number],
        threeIndexes[2] as NonNullable<MarketOverview['indexes']>[number],
      ],
      map: [
        { symbol: 'HDFCBANK', name: 'HDFC Bank', market_cap: 1.4e13, ret_1d_pct: 1.1, maps: ['nifty50', 'niftybank', 'sensex'] },
        { symbol: 'RELIANCE', name: 'Reliance Industries', market_cap: 1.8e13, ret_1d_pct: 0.5, maps: ['nifty50', 'sensex'] },
        { symbol: 'AUBANK', name: 'AU Small Finance Bank', market_cap: 5e11, ret_1d_pct: 2.3, maps: ['niftybank'] },
        { symbol: 'TCS', name: 'TCS', market_cap: 1.2e13, ret_1d_pct: -0.4, maps: ['nifty50'] },
      ],
      ...patch,
    });
  };

  it('shows the segmented index control in both panel and map heads and synchronises both via ?index=', async () => {
    const user = userEvent.setup();
    withThreeIndexes();
    await renderApp(
      <>
        <Markets />
        <RouteProbe />
      </>,
      { path: '/' },
    );

    const niftyPanel = screen.getByRole('region', { name: 'Nifty 50' });
    const niftyMap = screen.getByRole('region', { name: /Nifty 50 map/ });
    const panelSwitch = within(niftyPanel).getByRole('radiogroup', { name: 'Index' });
    const mapSwitch = within(niftyMap).getByRole('radiogroup', { name: 'Index' });
    expect(within(panelSwitch).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Nifty 50', 'Bank Nifty', 'SENSEX']);
    expect(within(mapSwitch).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Nifty 50', 'Bank Nifty', 'SENSEX']);
    expect(within(panelSwitch).getByRole('radio', { name: 'Nifty 50' })).toBeChecked();
    expect(within(mapSwitch).getByRole('radio', { name: 'Nifty 50' })).toBeChecked();
    expect(screen.getByTestId('route')).toHaveTextContent(/^\/$/);

    // Switch from the index panel to Bank Nifty.
    await user.click(within(panelSwitch).getByRole('radio', { name: 'Bank Nifty' }));
    expect(screen.getByTestId('route')).toHaveTextContent(/^\/\?index=niftybank$/);
    expect(screen.getByTestId('route')).toHaveAttribute('data-type', 'REPLACE');

    const bankPanel = screen.getByRole('region', { name: 'Bank Nifty' });
    const bankMap = screen.getByRole('region', { name: /Bank Nifty map/ });
    expect(within(bankPanel).getByText('52,500.00')).toBeInTheDocument();
    expect(within(bankPanel).getByText('+500.00')).toBeInTheDocument();
    expect(within(bankPanel).getByRole('img', { name: /^Bank Nifty close, / })).toBeInTheDocument();
    expect(within(within(bankMap).getByRole('radiogroup', { name: 'Index' })).getByRole('radio', { name: 'Bank Nifty' })).toBeChecked();
    const bankSymbols = within(bankMap)
      .getAllByRole('link')
      .map((l) => l.getAttribute('aria-label')?.split(/[ ,]/)[0]);
    expect(bankSymbols).toEqual(['HDFCBANK', 'AUBANK']);

    // Other panels stay on the market-wide Nifty 50 overview.
    expect(screen.getByText('36 up · 12 down · 1 unchanged')).toBeInTheDocument();
    expect(screen.getByText('27 bullish · 15 bearish · 1 neutral')).toBeInTheDocument();

    // Switch from the map head to SENSEX, then back to Nifty 50 (removes ?index=).
    await user.click(within(within(bankMap).getByRole('radiogroup', { name: 'Index' })).getByRole('radio', { name: 'SENSEX' }));
    expect(screen.getByTestId('route')).toHaveTextContent(/^\/\?index=sensex$/);
    expect(screen.getByTestId('route')).toHaveAttribute('data-type', 'REPLACE');
    const sensexPanel = screen.getByRole('region', { name: 'SENSEX' });
    const sensexMap = screen.getByRole('region', { name: /SENSEX map/ });
    expect(within(sensexPanel).getByText('81,500.00')).toBeInTheDocument();
    expect(
      within(sensexMap)
        .getAllByRole('link')
        .map((l) => l.getAttribute('aria-label')?.split(/[ ,]/)[0]),
    ).toEqual(['RELIANCE', 'HDFCBANK']);

    await user.click(within(within(sensexPanel).getByRole('radiogroup', { name: 'Index' })).getByRole('radio', { name: 'Nifty 50' }));
    expect(screen.getByTestId('route')).toHaveTextContent(/^\/$/);
    expect(screen.getByTestId('route')).toHaveAttribute('data-type', 'REPLACE');
  });

  it('supports keyboard navigation across index options', async () => {
    const user = userEvent.setup();
    withThreeIndexes();
    await renderApp(<Markets />, { path: '/' });
    const panelSwitch = within(screen.getByRole('region', { name: 'Nifty 50' })).getByRole('radiogroup', { name: 'Index' });
    const niftyBtn = within(panelSwitch).getByRole('radio', { name: 'Nifty 50' });
    niftyBtn.focus();
    await user.keyboard('{ArrowRight}');
    expect(within(panelSwitch).getByRole('radio', { name: 'Bank Nifty' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('region', { name: 'Bank Nifty' })).toBeInTheDocument();
  });

  it('falls back to the main index for an unknown ?index= value', async () => {
    withThreeIndexes();
    await renderApp(<Markets />, { path: '/?index=nonexistent' });
    expect(screen.getByRole('region', { name: 'Nifty 50' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Nifty 50 map/ })).toBeInTheDocument();
  });

  it('hides the index control when overview has no indexes or only one index', async () => {
    const { indexes: _absent, ...withoutIndexes } = base;
    source.overview.mockReset().mockResolvedValue(withoutIndexes);
    const oldView = await renderApp(<Markets />, { path: '/?index=niftybank' });
    expect(screen.queryByRole('radiogroup', { name: 'Index' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Nifty 50' })).toBeInTheDocument();
    oldView.unmount();

    source.me.mockResolvedValue({ username: 'reader1', role: 'reader_plus', predictions: true, us_access: true });
    serve({ indexes: [{ id: 'sp500', name: 'S&P 500', ...base.nifty }] });
    await renderApp(<Markets />, { path: '/us' });
    expect(screen.queryByRole('radiogroup', { name: 'Index' })).toBeNull();
    expect(screen.getByRole('region', { name: 'S&P 500' })).toBeInTheDocument();
  });

  it('says when a chosen index has stocks but no prices yet, keeps the index switch, and still draws its map', async () => {
    const user = userEvent.setup();
    withThreeIndexes({
      indexes: [
        { id: 'nifty50', name: 'Nifty 50', ...base.nifty },
        { id: 'niftybank', name: 'Bank Nifty', close: null, change: null, change_pct: null, date: null, bars_1y: [] },
        threeIndexes[2] as NonNullable<MarketOverview['indexes']>[number],
      ],
    });
    await renderApp(<Markets />, { path: '/?index=niftybank' });
    const bankPanel = screen.getByRole('region', { name: 'Bank Nifty' });
    expect(within(bankPanel).getByText('No Bank Nifty prices yet')).toBeInTheDocument();
    expect(within(bankPanel).getByText(/map below still shows its stocks/i)).toBeInTheDocument();
    expect(within(bankPanel).queryByRole('radiogroup', { name: 'Range' })).toBeNull();
    // Switch stays available so the user can return to Nifty 50.
    const sw = within(bankPanel).getByRole('radiogroup', { name: 'Index' });
    expect(within(sw).getByRole('radio', { name: 'Bank Nifty' })).toBeChecked();
    // Map still renders Bank Nifty stocks.
    const bankMap = screen.getByRole('region', { name: /Bank Nifty map/ });
    expect(within(bankMap).getAllByRole('link')).toHaveLength(2);
    await user.click(within(sw).getByRole('radio', { name: 'Nifty 50' }));
    expect(screen.getByRole('region', { name: 'Nifty 50' })).toBeInTheDocument();
  });

  it('does not show all Nifty stocks when a non-main index is chosen and tiles have no maps array', async () => {
    withThreeIndexes({
      map: [
        { symbol: 'RELIANCE', name: 'Reliance Industries', market_cap: 1.8e13, ret_1d_pct: 0.5 },
        { symbol: 'TCS', name: 'TCS', market_cap: 1.2e13, ret_1d_pct: -0.4 },
      ],
    });
    await renderApp(<Markets />, { path: '/?index=niftybank' });
    expect(screen.getByText('No stocks to map yet')).toBeInTheDocument();
  });

  it('provides nifty50, niftybank and sensex in sample overview and search in the expected order', async () => {
    const sample = createSampleSource();
    const ov = await sample.overview();
    expect(ov.indexes?.map((i) => [i.id, i.name])).toEqual([
      ['nifty50', 'Nifty 50'],
      ['niftybank', 'Bank Nifty'],
      ['sensex', 'SENSEX'],
    ]);
    expect(ov.indexes?.[0]).toEqual({ id: 'nifty50', name: 'Nifty 50', ...ov.nifty });
    expect(ov.map.some((t) => t.maps?.includes('niftybank'))).toBe(true);
    expect(ov.map.some((t) => t.maps?.includes('sensex'))).toBe(true);

    const niftySearch = await sample.search('nifty');
    expect(niftySearch.results.filter((r) => r.kind === 'index').map((r) => r.id)).toEqual(['nifty50', 'niftybank']);
    for (const q of ['bank nifty', 'nifty bank', 'banknifty']) {
      const res = await sample.search(q);
      expect(res.results.filter((r) => r.kind === 'index').map((r) => r.id), q).toEqual(['niftybank']);
    }
    for (const q of ['sensex', 'bse sensex']) {
      const res = await sample.search(q);
      expect(res.results.filter((r) => r.kind === 'index').map((r) => r.id), q).toEqual(['sensex']);
    }
    const bank = await sample.search('bank');
    expect(bank.results[0]).toMatchObject({ kind: 'index', id: 'niftybank', name: 'Bank Nifty' });
    expect(bank.results.some((r) => r.kind === 'stock' && r.id === 'HDFCBANK')).toBe(true);

    const usOv = await createSampleSource(undefined, 'us').overview();
    expect(usOv.indexes?.map((i) => i.id)).toEqual(['sp500']);
  });
});
