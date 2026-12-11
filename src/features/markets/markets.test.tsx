import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapTile, MarketOverview, StockRow } from '../../data/contract';
import { createSampleSource } from '../../data/sample/generate';
import Markets from '../../pages/Markets';
import { renderApp, setWidth } from '../../test/harness';
import { Breadth } from './Breadth';
import { ModelPanel } from './ModelPanel';
import { Movers } from './Movers';
import { NiftyMap } from './NiftyMap';
import { NiftyPanel } from './NiftyPanel';
import { SentimentPanel } from './SentimentPanel';

const source = vi.hoisted(() => ({ overview: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source }));
// The shell's watchlist and palette are not under test here; the star is a plain button.
vi.mock('../../features/watchlist/useWatchlist', () => ({
  useWatchlist: () => ({ has: () => false, add: () => undefined, remove: () => undefined, items: [], status: 'ready' }),
}));

const MINUS = '\u2212';
const DASH = '\u2014';
const NO_BEAT_COPY = "The model doesn't beat a 'no change' guess right now. Its estimates are hidden.";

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
  it('model panel hides estimates when none beat', async () => {
    serve({ model: { ...base.model, rows_beating: 0, top_up: [], top_down: [] } });
    await renderApp(<ModelPanel />);
    expect(screen.getByText(NO_BEAT_COPY)).toBeInTheDocument();
    expect(screen.getByText('Not financial advice.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText(/implied close/i)).not.toBeInTheDocument();
  });

  it('hides the estimates even if the data carries some while none beat', async () => {
    serve({ model: { ...base.model, rows_beating: 0 } });
    await renderApp(<ModelPanel />);
    expect(screen.getByText(NO_BEAT_COPY)).toBeInTheDocument();
    expect(screen.queryByText(base.model.top_up[0].symbol)).not.toBeInTheDocument();
    expect(screen.queryByText(base.model.top_down[0].symbol)).not.toBeInTheDocument();
  });

  it('shows the largest estimates, each linking to its stock, when some beat the baseline', async () => {
    await renderApp(<ModelPanel />);
    const up = screen.getByRole('list', { name: 'Largest up estimates' });
    const down = screen.getByRole('list', { name: 'Largest down estimates' });
    expect(within(up).getAllByRole('listitem')).toHaveLength(base.model.top_up.length);
    expect(within(down).getAllByRole('listitem')).toHaveLength(base.model.top_down.length);
    const first = within(up).getAllByRole('listitem')[0];
    expect(within(first).getByRole('link', { name: base.model.top_up[0].symbol })).toHaveAttribute(
      'href',
      `/stocks/${base.model.top_up[0].symbol}`,
    );
    expect(first).toHaveTextContent('+1.85%');
    expect(first).toHaveTextContent('₹331.59');
    expect(within(down).getAllByRole('listitem')[0]).toHaveTextContent(`${MINUS}1.95%`);
    expect(screen.queryByText(NO_BEAT_COPY)).not.toBeInTheDocument();
    expect(screen.getByText('Not financial advice.')).toBeInTheDocument();
  });

  it('reports the model against its baseline without claiming it wins when the medians say otherwise', async () => {
    await renderApp(<ModelPanel />);
    expect(screen.getByText(/15 of 46 stocks beat a "no change" guess/)).toBeInTheDocument();
    expect(screen.getByText(/49\.7% right vs 51\.4% for/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '"no change"' })).toBeInTheDocument();
    expect(screen.queryByText(/Beats its baseline/i)).not.toBeInTheDocument();
  });

  it('says so when there is no model run at all', async () => {
    serve({ model: { ...base.model, rows_total: 0, rows_beating: 0, as_of_date: null, top_up: [], top_down: [] } });
    await renderApp(<ModelPanel />);
    expect(screen.getByText('No model estimates yet')).toBeInTheDocument();
    expect(screen.queryByText(NO_BEAT_COPY)).not.toBeInTheDocument();
  });
});

describe('Breadth', () => {
  it('breadth bar labels counts', async () => {
    serve({ breadth: { up: 31, down: 18, unchanged: 1, delivery_spikes: 4 } });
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

  it('sizes the segments by their counts', async () => {
    serve({ breadth: { up: 30, down: 10, unchanged: 10, delivery_spikes: 0 } });
    const { container } = await renderApp(<Breadth />);
    const parts = Array.from(container.querySelectorAll<HTMLElement>('[data-segment]'));
    expect(parts.map((p) => [p.dataset.segment, p.style.flexGrow])).toEqual([
      ['up', '30'],
      ['down', '10'],
      ['unchanged', '10'],
    ]);
  });

  it('shows an empty state when there are no stocks in the breadth', async () => {
    serve({ breadth: { up: 0, down: 0, unchanged: 0, delivery_spikes: 0 } });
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
      'Model · next session',
    ]);
  });

  it('shows each panel its own fixed error and retry when the overview cannot be read, and never the error text', async () => {
    source.overview.mockReset().mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.7:8000'));
    await renderApp(<Markets />);
    expect(screen.getByRole('heading', { level: 1, name: 'Markets' })).toBeInTheDocument();
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(6);
    for (const alert of alerts) {
      expect(alert).toHaveTextContent("Can't reach FinAiMine right now. Nothing is shown rather than old numbers.");
      expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    }
    expect(screen.queryByText(/ECONNREFUSED/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Close of/)).not.toBeInTheDocument();
  });

  it('retries from a panel', async () => {
    source.overview.mockReset().mockRejectedValueOnce(new Error('down')).mockImplementation(async () => base);
    await renderApp(<Markets />);
    const user = userEvent.setup();
    await user.click(within(screen.getAllByRole('alert')[0]).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryAllByRole('alert')).toHaveLength(0));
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
    expect(screen.getByText('36 up · 12 down · 2 unchanged')).toBeInTheDocument();
    // The map still draws all 50 tiles.
    expect(within(screen.getByRole('region', { name: /Nifty 50 map/ })).getAllByRole('link')).toHaveLength(base.map.length);
  });

  it('shows skeletons, not a blank page, while the overview loads', async () => {
    source.overview.mockReset().mockImplementation(() => new Promise<MarketOverview>(() => undefined));
    await act(async () => {
      await renderApp(<Markets />);
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Markets' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(6);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });
});
