import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from '../app/auth/AuthGate';
import { ActionError, UnavailableError } from '../data/errors';
import { createSampleSource } from '../data/sample/generate';
import type { DataSource } from '../data/types';
import type { FileRow, ReadOutcome } from '../features/holdings-file/types';
import { rebasedNifty } from '../features/portfolio/ValuePanel';
import { renderApp, setWidth } from '../test/harness';
import Portfolio from './Portfolio';
import Tracking from './Tracking';

const holder = vi.hoisted(() => ({ source: {} as Record<string, unknown> }));
const reader = vi.hoisted(() => ({ read: vi.fn() }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('../data/source', () => ({ dataSource: holder.source }));
vi.mock('sonner', () => ({ toast: toasts }));
vi.mock('../features/holdings-file/readHoldingsFile', () => ({ ACCEPTED: '.csv', readHoldingsFile: reader.read }));

const row = (n: number, patch: Partial<FileRow>): FileRow => ({
  row: n, where: `Row ${n + 1}`, isin: '', symbol: '', exchange: '', schemeCode: '', name: '', quantity: 10, cost: 1000, ...patch,
});
const ok = (...rows: FileRow[]): ReadOutcome => ({ status: 'ok', holdings: { rows, notes: ['Pledged shares were added to 1 holding.'] } });
const FILE = new File(['x'], 'holdings.csv', { type: 'text/csv' });

let source: DataSource;

beforeEach(() => {
  setWidth(1500);
  for (const key of Object.keys(holder.source)) delete holder.source[key];
  source = createSampleSource();
  Object.assign(holder.source, source);
  for (const key of ['matchHoldings', 'trackHoldings', 'createPortfolio', 'replaceHoldings', 'portfolio', 'portfolios'] as const) {
    holder.source[key] = vi.fn(source[key] as (...args: unknown[]) => unknown);
  }
  reader.read.mockReset();
  toasts.success.mockReset();
  toasts.error.mockReset();
});

const empty = async () => {
  await source.deletePortfolio('sample-1', 1);
};

async function choose(outcome: ReadOutcome) {
  const user = userEvent.setup();
  reader.read.mockResolvedValueOnce(outcome);
  await user.upload(screen.getByLabelText('Holdings file'), FILE);
  return user;
}

describe('My Portfolio', () => {
  it('names the signed-in user in its first reads, which run before the gate has recorded who that is', async () => {
    holder.source.me = vi.fn(async () => ({ username: 'alice', role: 'viewer', predictions: false, workspace_url: null }));
    await renderApp(
      <AuthGate>
        <Portfolio />
      </AuthGate>,
      { path: '/portfolio' },
    );
    expect(await screen.findByText(/^Close of /)).toBeInTheDocument();
    expect(holder.source.portfolios).toHaveBeenCalledWith('alice');
    expect(holder.source.portfolio).toHaveBeenCalledWith('sample-1', 'alice');
  });

  it('shows the value, the holdings and why one has no price', async () => {
    await renderApp(<Portfolio />, { path: '/portfolio' });
    expect(await screen.findByText(/^Close of /)).toBeInTheDocument();
    const value = screen.getByRole('region', { name: 'Sample portfolio' });
    expect(within(value).getByText('11 of 12 holdings priced')).toBeInTheDocument();
    expect(within(value).getByRole('img', { name: /^Your holdings, .* Nifty 50, same start: / })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Holdings' });
    expect(within(table).getAllByRole('row')).toHaveLength(13);
    expect(within(table).getByRole('link', { name: 'RELIANCE' })).toHaveAttribute('href', '/stocks/RELIANCE');
    expect(within(table).queryByRole('link', { name: 'HAL' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Holdings without a price' })).toHaveTextContent('1 not tracked yet: HAL');
  });

  it('requests tracking from the notice, which then says it is waiting', async () => {
    const user = userEvent.setup();
    await renderApp(<Portfolio />, { path: '/portfolio' });
    await user.click(await screen.findByRole('button', { name: 'Request tracking' }));
    expect(holder.source.trackHoldings).toHaveBeenCalledWith(['EQ:HAL']);
    expect(await screen.findByText(/waiting for the admin's approval: HAL/)).toBeInTheDocument();
  });

  it('hides the model from someone who may not see predictions', async () => {
    holder.source.me = async () => ({ username: 'v', role: 'viewer', predictions: false });
    await renderApp(<Portfolio />, { path: '/portfolio' });
    await screen.findByRole('table', { name: 'Holdings' });
    expect(screen.queryByRole('region', { name: /Model/ })).toBeNull();
  });

  it('starts with an invitation, and saves a file as a new portfolio with its tracking requests', async () => {
    await empty();
    await renderApp(<Portfolio />, { path: '/portfolio' });
    const start = await screen.findByRole('button', { name: 'Upload holdings' });
    await userEvent.click(start);
    const user = await choose(ok(row(1, { symbol: 'TCS', quantity: 4, cost: 12000 }), row(2, { symbol: 'ZOMATO' }), row(3, { isin: 'IN0020200013' })));
    const dialog = await screen.findByRole('dialog', { name: 'Upload holdings' });
    expect(await within(dialog).findByText('3 holdings found in holdings.csv.')).toBeInTheDocument();
    expect(within(dialog).getByText('Pledged shares were added to 1 holding.')).toBeInTheDocument();
    expect(within(dialog).getByText("1 row can't be used")).toBeInTheDocument();

    const quantity = within(dialog).getByRole('textbox', { name: 'Quantity of Tata Consultancy Services' });
    await user.clear(quantity);
    await user.type(quantity, 'five');
    expect(within(dialog).getByRole('alert')).toHaveTextContent("1 row has a quantity or cost that isn't a number.");
    expect(within(dialog).getByRole('button', { name: 'Save 2 holdings' })).toBeDisabled();
    await user.clear(quantity);
    await user.type(quantity, '5');
    await user.click(within(dialog).getByRole('button', { name: 'Save 2 holdings' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(holder.source.createPortfolio).toHaveBeenCalledWith('My portfolio', [
      { key: 'EQ:TCS', quantity: 5, cost: 12000 },
      { key: 'EQ:ZOMATO', quantity: 10, cost: 1000 },
    ]);
    expect(holder.source.trackHoldings).toHaveBeenCalledWith(['EQ:ZOMATO']);
    expect(toasts.success).toHaveBeenCalledWith('Saved 2 holdings in My portfolio. Requested tracking for 1 holding.');
    expect(await screen.findByRole('region', { name: 'My portfolio' })).toBeInTheDocument();
  });

  it('keeps the saved portfolio when only the tracking request fails', async () => {
    await empty();
    holder.source.trackHoldings = vi.fn().mockRejectedValue(new ActionError('Too many uploads in a short time.', 429));
    await renderApp(<Portfolio />, { path: '/portfolio' });
    await userEvent.click(await screen.findByRole('button', { name: 'Upload holdings' }));
    const user = await choose(ok(row(1, { symbol: 'ZOMATO' })));
    await user.click(await screen.findByRole('button', { name: 'Save 1 holding' }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith("Saved 1 holding in My portfolio. Tracking couldn't be requested: Too many uploads in a short time."));
    expect(await screen.findByRole('region', { name: 'Holdings without a price' })).toBeInTheDocument();
  });

  it('asks for a password, says when it is wrong, and passes it only to the reader', async () => {
    await renderApp(<Portfolio />, { path: '/portfolio' });
    await userEvent.click(await screen.findByRole('button', { name: 'Upload' }));
    const user = await choose({ status: 'password', wrong: false });
    reader.read.mockResolvedValueOnce({ status: 'password', wrong: true });
    await user.type(await screen.findByLabelText('holdings.csv needs its password'), 'ABCDE1234F');
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That password didn't open it.");
    expect(reader.read).toHaveBeenLastCalledWith(FILE, 'ABCDE1234F', expect.anything());
    expect(holder.source.matchHoldings).not.toHaveBeenCalled();
  });

  it('says what is wrong with a file and lets another be chosen', async () => {
    await renderApp(<Portfolio />, { path: '/portfolio' });
    await userEvent.click(await screen.findByRole('button', { name: 'Upload' }));
    await choose({ status: 'problem', problem: 'transactions' });
    expect(await screen.findByRole('alert')).toHaveTextContent('That file lists trades, not holdings.');
    holder.source.matchHoldings = vi.fn().mockRejectedValue(new ActionError("The instrument lists aren't loaded yet.", 503));
    await choose(ok(row(1, { symbol: 'TCS' })));
    expect(await screen.findByText("The instrument lists aren't loaded yet.")).toBeInTheDocument();
  });

  it('replaces, renames and deletes the portfolio that was chosen', async () => {
    await source.createPortfolio('Second', [{ key: 'EQ:ITC', quantity: 1, cost: null }]);
    const { container } = await renderApp(<Portfolio />, { path: '/portfolio' });
    const user = userEvent.setup();
    const picker = await screen.findByRole('combobox', { name: 'Portfolio' });
    expect(picker).toHaveValue('all');
    expect(screen.queryByRole('button', { name: 'Manage' })).toBeNull();
    await user.selectOptions(picker, 'Second');

    await user.click(await screen.findByRole('button', { name: 'Manage' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Replace from a file' }));
    await choose(ok(row(1, { symbol: 'TCS' })));
    await user.click(await screen.findByRole('button', { name: 'Replace with 1 holding' }));
    await waitFor(() => expect(holder.source.replaceHoldings).toHaveBeenCalledWith('sample-new-1', 1, [{ key: 'EQ:TCS', quantity: 10, cost: 1000 }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Manage' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    const name = await screen.findByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'sample PORTFOLIO');
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You already have a portfolio with this name.');
    await user.clear(name);
    await user.type(name, 'Long term');
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    expect(await screen.findByRole('region', { name: 'Long term' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage' })).toHaveFocus());

    await user.click(screen.getByRole('button', { name: 'Manage' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    await user.click(await screen.findByRole('button', { name: 'Delete portfolio' }));
    // Only one is left, and no dialog moves on to it.
    expect(await screen.findByRole('region', { name: 'Sample portfolio' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await source.portfolios('dev')).portfolios.map((p) => p.name)).toEqual(['Sample portfolio']);
    expect(container.querySelector('select')).toBeNull();
  });

  it('shows one error with a retry when the portfolios cannot be read', async () => {
    holder.source.portfolios = vi.fn().mockRejectedValueOnce(new UnavailableError()).mockImplementation(() => source.portfolios('dev'));
    await renderApp(<Portfolio />, { path: '/portfolio' });
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table', { name: 'Holdings' })).toBeInTheDocument();
  });

  it('lists holdings in fewer columns on a phone, value first', async () => {
    setWidth(390);
    await renderApp(<Portfolio />, { path: '/portfolio' });
    const table = await screen.findByRole('table', { name: 'Holdings' });
    expect(within(table).getAllByRole('columnheader').slice(0, 3).map((h) => h.dataset.col)).toEqual(['name', 'value', 'day']);
  });
});

describe('rebasedNifty', () => {
  it('starts the index at the portfolio value and keeps its gaps', () => {
    expect(
      rebasedNifty([
        { date: '2026-12-01', value: null, nifty: 90 },
        { date: '2026-12-02', value: 1000, nifty: 100 },
        { date: '2026-12-03', value: 1100, nifty: null },
        { date: '2026-12-04', value: 1050, nifty: 110 },
      ]),
    ).toEqual([900, 1000, null, 1100]);
    expect(rebasedNifty([{ date: '2026-12-02', value: 5, nifty: null }])).toEqual([null]);
  });
});

describe('uploading on the Tracking page', () => {
  it('selects only what is not tracked yet and requests it', async () => {
    await renderApp(<Tracking />, { path: '/tracking' });
    await userEvent.click(await screen.findByRole('button', { name: 'Upload a file' }));
    const user = await choose(ok(row(1, { symbol: 'TCS', quantity: null }), row(2, { symbol: 'ZOMATO', quantity: null }), row(3, { symbol: 'HAL', quantity: null })));
    const dialog = await screen.findByRole('dialog', { name: 'Track from a file' });
    await within(dialog).findByRole('checkbox', { name: 'Include Tata Consultancy Services' });
    expect(within(dialog).getByRole('checkbox', { name: 'Include Tata Consultancy Services' })).not.toBeChecked();
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    await user.click(within(dialog).getByRole('checkbox', { name: /^Include Hindustan Aeronautics/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Request tracking for 1' }));
    await waitFor(() => expect(holder.source.trackHoldings).toHaveBeenCalledWith(['EQ:ZOMATO']));
    await act(async () => undefined);
    expect(await screen.findByRole('cell', { name: 'ZOMATO' })).toBeInTheDocument();
  });
});
