import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { utils, write } from 'xlsx';
import { AuthGate } from '../app/auth/AuthGate';
import { ActionError, UnavailableError } from '../data/errors';
import { UPDATE_DATA_MESSAGE } from '../data/http';
import { createSampleSource } from '../data/sample/generate';
import { UI_AUTH_EVENT_KEY } from '../data/session';
import type { DataSource } from '../data/types';
import { readFile } from '../features/holdings-file/readFile';
import type { Cell, FileRow, ReadOutcome } from '../features/holdings-file/types';
import { ACCOUNT_ID_MESSAGE, EMPTY_NAME_MESSAGE, LONG_NAME_MESSAGE, RESERVED_NAME_MESSAGE } from '../features/holdings-upload/privacy';
import { readLastPortfolioId, writeLastPortfolioId } from '../features/portfolio/lastPortfolio';
import { rebasedNifty } from '../features/portfolio/ValuePanel';
import { createTestClient, renderApp, setWidth } from '../test/harness';
import { createMemoryStore } from '../test/memoryStore';
import Portfolio from './Portfolio';
import Tracking from './Tracking';

const holder = vi.hoisted(() => ({ source: {} as Record<string, unknown> }));
const reader = vi.hoisted(() => ({ read: vi.fn() }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));
vi.mock('../data/source', () => ({ dataSource: holder.source, dataSourceFor: () => holder.source, useDataSource: () => holder.source }));
vi.mock('sonner', () => ({ toast: toasts }));
vi.mock('../features/holdings-file/readHoldingsFile', () => ({ ACCEPTED: '.csv,.xlsx', readHoldingsFile: reader.read }));

const SAMPLE_ACCOUNT = 'sample-account';
const row = (n: number, patch: Partial<FileRow>): FileRow => ({
  row: n, where: `Row ${n + 1}`, isin: '', symbol: '', exchange: '', schemeCode: '', name: '', quantity: 10, cost: 1000, ...patch,
});
const ok = (...rows: FileRow[]): ReadOutcome => ({ status: 'ok', holdings: { rows, notes: ['Pledged shares were added to 1 holding.'] } });
const FILE = new File(['x'], 'Test_Person_1234567890_holdings.csv', { type: 'text/csv' });

let source: DataSource;

beforeEach(() => {
  setWidth(1500);
  window.localStorage.clear();
  window.sessionStorage.clear();
  for (const key of Object.keys(holder.source)) delete holder.source[key];
  source = createSampleSource();
  Object.assign(holder.source, source);
  for (const key of [
    'matchHoldings',
    'trackHoldings',
    'createPortfolio',
    'replaceHoldings',
    'renamePortfolio',
    'deletePortfolio',
    'portfolio',
    'portfolios',
  ] as const) {
    holder.source[key] = vi.fn(source[key] as (...args: unknown[]) => unknown);
  }
  reader.read.mockReset();
  toasts.success.mockReset();
  toasts.error.mockReset();
  toasts.dismiss.mockReset();
});

const empty = async () => {
  await source.deletePortfolio('sample-1', 1, 'sample', SAMPLE_ACCOUNT);
  await source.deletePortfolio('sample-2', 1, 'sample', SAMPLE_ACCOUNT);
};

const onlyOne = async () => {
  await source.deletePortfolio('sample-2', 1, 'sample', SAMPLE_ACCOUNT);
};

async function choose(outcome: ReadOutcome, file = FILE) {
  const user = userEvent.setup();
  reader.read.mockResolvedValueOnce(outcome);
  await user.upload(screen.getByLabelText('Holdings file'), file);
  return user;
}

describe('My Portfolio', () => {
  it('names the signed-in user and account_id in its first reads', async () => {
    holder.source.me = vi.fn(async () => ({
      username: 'alice',
      account_id: 'alice-acc-1',
      role: 'viewer',
      predictions: false,
      workspace_url: null,
    }));
    await renderApp(
      <AuthGate>
        <Portfolio />
      </AuthGate>,
      { path: '/portfolio' },
    );
    expect(await screen.findByText(/^My Portfolio · Close of /)).toBeInTheDocument();
    expect(holder.source.portfolios).toHaveBeenCalledWith('alice', 'alice-acc-1');
    expect(holder.source.portfolio).toHaveBeenCalledWith('all', 'alice', 'alice-acc-1');
  });

  it('shows an upgrade notice and makes no portfolio calls when /api/me lacks account_id', async () => {
    holder.source.me = vi.fn(async () => ({ username: 'alice', role: 'viewer', predictions: false, workspace_url: null }));
    await renderApp(
      <AuthGate>
        <Portfolio />
      </AuthGate>,
      { path: '/portfolio' },
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(UPDATE_DATA_MESSAGE);
    expect(holder.source.portfolios).not.toHaveBeenCalled();
    expect(holder.source.portfolio).not.toHaveBeenCalled();
  });

  it('starts sample mode with two portfolios and shows the switcher dropdown with radio semantics', async () => {
    const user = userEvent.setup();
    await renderApp(<Portfolio />, { path: '/portfolio' });
    const trigger = await screen.findByRole('button', { name: 'Portfolio: All portfolios' });
    await user.click(trigger);
    const menu = await screen.findByRole('menu');
    const items = within(menu).getAllByRole('menuitemradio');
    expect(items.map((el) => el.textContent)).toEqual([
      'All portfolios',
      'Sample portfolio12 holdings',
      'Long term4 holdings',
    ]);
    expect(items[0]).toHaveAttribute('aria-checked', 'true');
    expect(within(menu).getByRole('menuitem', { name: 'Add a portfolio' })).toBeInTheDocument();

    await user.click(items[1]);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sample portfolio' })).toBeInTheDocument();
    expect(screen.getByText(/^My Portfolio · Close of /)).toBeInTheDocument();
    const value = screen.getByRole('region', { name: 'Portfolio value' });
    expect(within(value).getByText('11 of 12 holdings priced')).toBeInTheDocument();
    expect(within(value).getByRole('img', { name: /^Your holdings, .* Nifty 50, same start: / })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Holdings' });
    expect(within(table).getAllByRole('row')).toHaveLength(13);
    expect(within(table).getByRole('link', { name: 'RELIANCE' })).toHaveAttribute('href', '/stocks/RELIANCE');
    expect(within(table).queryByRole('link', { name: 'HAL' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Holdings without a price' })).toHaveTextContent('1 not tracked yet: HAL');
    expect(readLastPortfolioId('sample', SAMPLE_ACCOUNT)).toBe('sample-1');
  });

  it('shows the switcher dropdown even when there is only one portfolio, without All portfolios', async () => {
    await onlyOne();
    const user = userEvent.setup();
    await renderApp(<Portfolio />, { path: '/portfolio' });
    const trigger = await screen.findByRole('button', { name: 'Portfolio: Sample portfolio' });
    await user.click(trigger);
    const menu = await screen.findByRole('menu');
    const radios = within(menu).getAllByRole('menuitemradio');
    expect(radios).toHaveLength(1);
    expect(radios[0]).toHaveTextContent('Sample portfolio12 holdings');
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    expect(within(menu).queryByText('All portfolios')).toBeNull();
    expect(within(menu).getByRole('menuitem', { name: 'Add a portfolio' })).toBeInTheDocument();
  });

  it('remembers the last portfolio per account_id and drops stored choices from older account_ids', async () => {
    writeLastPortfolioId('alice', 'alice-old', 'sample-1');
    writeLastPortfolioId('alice', 'alice-new', 'sample-2');
    writeLastPortfolioId('bob', 'bob-acc', 'missing-id');

    holder.source.me = vi.fn(async () => ({
      username: 'alice',
      account_id: 'alice-new',
      role: 'viewer',
      predictions: false,
      workspace_url: null,
    }));
    const aliceView = await renderApp(<Portfolio />, { path: '/portfolio' });
    expect(await screen.findByRole('button', { name: 'Portfolio: Long term' })).toBeInTheDocument();
    expect(holder.source.portfolio).toHaveBeenCalledWith('sample-2', 'alice', 'alice-new');
    await waitFor(() => expect(readLastPortfolioId('alice', 'alice-old')).toBeNull());
    aliceView.unmount();

    holder.source.me = vi.fn(async () => ({
      username: 'bob',
      account_id: 'bob-acc',
      role: 'viewer',
      predictions: false,
      workspace_url: null,
    }));
    await renderApp(<Portfolio />, { path: '/portfolio' });
    expect(await screen.findByRole('button', { name: 'Portfolio: All portfolios' })).toBeInTheDocument();
    expect(holder.source.portfolio).toHaveBeenCalledWith('all', 'bob', 'bob-acc');
    await waitFor(() => expect(readLastPortfolioId('bob', 'bob-acc')).toBeNull());
    expect(readLastPortfolioId('alice', 'alice-new')).toBe('sample-2');
  });

  it('requests tracking from the notice with expected user and account_id, then says it is waiting', async () => {
    const user = userEvent.setup();
    await renderApp(<Portfolio />, { path: '/portfolio' });
    await user.click(await screen.findByRole('button', { name: 'Request tracking' }));
    expect(holder.source.trackHoldings).toHaveBeenCalledWith(['EQ:HAL'], 'sample', SAMPLE_ACCOUNT);
    expect(await screen.findByText(/waiting for the admin's approval: HAL/)).toBeInTheDocument();
  });

  it('hides the model from someone who may not see predictions', async () => {
    holder.source.me = async () => ({ username: 'v', account_id: 'v-acc', role: 'viewer', predictions: false });
    await renderApp(<Portfolio />, { path: '/portfolio' });
    await screen.findByRole('table', { name: 'Holdings' });
    expect(screen.queryByRole('region', { name: /Model/ })).toBeNull();
  });

  it('asks for an empty name on the pick step, carries it to review, validates before saving, shows tracking visibility note, and never prints the file name', async () => {
    await empty();
    await renderApp(<Portfolio />, { path: '/portfolio' });
    const start = await screen.findByRole('button', { name: 'Upload holdings' });
    await userEvent.click(start);

    const dialog = await screen.findByRole('dialog', { name: 'Upload holdings' });
    const pickName = within(dialog).getByLabelText('Portfolio name');
    expect(pickName).toHaveValue('');
    expect(pickName).toHaveAttribute('placeholder', 'Groww, long term');
    expect(within(dialog).queryByLabelText('Save as')).toBeNull();

    // Choosing a file works without entering a name first.
    const user = await choose(ok(row(1, { symbol: 'TCS', quantity: 4, cost: 12000 }), row(2, { symbol: 'ZOMATO' }), row(3, { isin: 'IN0020200013' })));
    expect(await within(dialog).findByText('3 holdings found in the file.')).toBeInTheDocument();
    expect(within(dialog).queryByText(/Test_Person_1234567890/)).toBeNull();
    expect(within(dialog).getByText('Pledged shares were added to 1 holding.')).toBeInTheDocument();
    expect(within(dialog).getByText("1 row can't be used")).toBeInTheDocument();

    // Tracking request stays checked by default with visibility disclosure underneath.
    const trackingBox = within(dialog).getByRole('checkbox', { name: /Request tracking for 1 holding/ });
    expect(trackingBox).toBeChecked();
    expect(
      within(dialog).getByText('The names are visible to the admin and to people with workspace access, not who asked or how much is held.'),
    ).toBeInTheDocument();

    const reviewName = within(dialog).getByLabelText('Portfolio name');
    expect(reviewName).toHaveValue('');
    await user.click(within(dialog).getByRole('button', { name: 'Save 2 holdings' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(EMPTY_NAME_MESSAGE);
    expect(reviewName).toHaveFocus();
    expect(holder.source.createPortfolio).not.toHaveBeenCalled();

    // Rejects reserved name, >60 chars, PAN, email, 9+ digits, and labelled identifiers.
    for (const [bad, msg] of [
      ['All portfolios', RESERVED_NAME_MESSAGE],
      ['x'.repeat(61), LONG_NAME_MESSAGE],
      ['Groww ABCDE1234F', ACCOUNT_ID_MESSAGE],
      ['me@example.com', ACCOUNT_ID_MESSAGE],
      ['UCC 12345-67890', ACCOUNT_ID_MESSAGE],
      ['Client ID: AB1234', ACCOUNT_ID_MESSAGE],
      ['Demat IN12345678', ACCOUNT_ID_MESSAGE],
    ] as const) {
      await user.clear(reviewName);
      await user.type(reviewName, bad);
      await user.click(within(dialog).getByRole('button', { name: 'Save 2 holdings' }));
      expect(within(dialog).getByRole('alert')).toHaveTextContent(msg);
      expect(reviewName).toHaveFocus();
      expect(holder.source.createPortfolio).not.toHaveBeenCalled();
    }

    // Valid date in the name passes.
    await user.clear(reviewName);
    await user.type(reviewName, 'Groww 2026-12-26');
    const quantity = within(dialog).getByRole('textbox', { name: 'Quantity of Tata Consultancy Services' });
    await user.clear(quantity);
    await user.type(quantity, '1234567890');
    expect(quantity).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('1 row has a quantity that looks like an account number.');
    expect(within(dialog).getByRole('button', { name: 'Save 2 holdings' })).toBeDisabled();
    await user.clear(quantity);
    await user.type(quantity, 'five');
    expect(within(dialog).getByRole('alert')).toHaveTextContent("1 row has a quantity or cost that isn't a number.");
    expect(within(dialog).getByRole('button', { name: 'Save 2 holdings' })).toBeDisabled();
    await user.clear(quantity);
    await user.type(quantity, '5');
    await user.click(within(dialog).getByRole('button', { name: 'Save 2 holdings' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(holder.source.matchHoldings).toHaveBeenCalledWith(expect.any(Array), 'sample', SAMPLE_ACCOUNT);
    expect(holder.source.createPortfolio).toHaveBeenCalledWith(
      'Groww 2026-12-26',
      [
        { key: 'EQ:TCS', quantity: 5, cost: 12000 },
        { key: 'EQ:ZOMATO', quantity: 10, cost: 1000 },
      ],
      'sample',
      SAMPLE_ACCOUNT,
    );
    expect(holder.source.trackHoldings).toHaveBeenCalledWith(['EQ:ZOMATO'], 'sample', SAMPLE_ACCOUNT);
    expect(toasts.success).toHaveBeenCalledWith('Saved 2 holdings in Groww 2026-12-26. Requested tracking for 1 holding.');
    expect(await screen.findByRole('heading', { level: 1, name: 'Groww 2026-12-26' })).toBeInTheDocument();
  }, 15_000);

  it('carries a name typed on the pick step onto the review step', async () => {
    await renderApp(<Portfolio />, { path: '/portfolio' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Upload' }));
    const dialog = await screen.findByRole('dialog', { name: 'Upload holdings' });
    await user.type(within(dialog).getByLabelText('Portfolio name'), 'Broker Alpha');
    reader.read.mockResolvedValueOnce(ok(row(1, { symbol: 'TCS' })));
    await user.upload(within(dialog).getByLabelText('Holdings file'), FILE);
    expect(await within(dialog).findByLabelText('Portfolio name')).toHaveValue('Broker Alpha');
  });

  it('disables add actions with the reason shown when at the maximum number of portfolios', async () => {
    for (let i = 3; i <= 10; i += 1) {
      await source.createPortfolio(`Extra ${i}`, [{ key: 'EQ:ITC', quantity: 1, cost: null }], 'sample', SAMPLE_ACCOUNT);
    }
    const user = userEvent.setup();
    await renderApp(<Portfolio />, { path: '/portfolio' });
    const uploadBtn = await screen.findByRole('button', { name: 'Upload' });
    expect(uploadBtn).toBeDisabled();
    expect(screen.getByText('You have the maximum of 10 portfolios. Delete one to add another.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Portfolio: All portfolios' }));
    const addItem = within(await screen.findByRole('menu')).getByRole('menuitem', { name: /Add a portfolio/ });
    expect(addItem).toHaveAttribute('aria-disabled', 'true');
    expect(addItem).toHaveTextContent('You have the maximum of 10 portfolios. Delete one to add another.');
  });

  it('keeps the saved portfolio when only the tracking request fails', async () => {
    await empty();
    holder.source.trackHoldings = vi.fn().mockRejectedValue(new ActionError('Too many uploads in a short time.', 429));
    const user = userEvent.setup();
    await renderApp(<Portfolio />, { path: '/portfolio' });
    await user.click(await screen.findByRole('button', { name: 'Upload holdings' }));
    await user.type(screen.getByLabelText('Portfolio name'), 'Core');
    await choose(ok(row(1, { symbol: 'ZOMATO' })));
    await user.click(await screen.findByRole('button', { name: 'Save 1 holding' }));
    await waitFor(() =>
      expect(toasts.error).toHaveBeenCalledWith("Saved 1 holding in Core. Tracking couldn't be requested: Too many uploads in a short time."),
    );
    expect(await screen.findByRole('region', { name: 'Holdings without a price' })).toBeInTheDocument();
  });

  it('reads a Groww-style workbook without leaking holder name, client code or file name into requests, storage, cache or console', async () => {
    const wb = utils.book_new();
    const rows: Cell[][] = [
      ['Name', 'Test Person'],
      ['Unique Client Code', '1234567890'],
      [],
      ['Holdings statement for stocks as on 26-12-2026'],
      [],
      ['Summary'],
      ['Invested Value', 100000],
      ['Closing Value', 112500],
      ['Unrealised P&L', 12500],
      [],
      ['Stock Name', 'ISIN', 'Quantity', 'Average buy price', 'Buy value', 'Closing price', 'Closing value', 'Unrealised P&L'],
      ['RELIANCE INDUSTRIES LTD', 'INE002A01018', 10, 1200, 12000, 1300, 13000, 1000],
      ['NIPPON INDIA ETF NIFTY BEES', 'INF204KB14I2', 200, 300, 60000, 347.5, 69500, 9500],
    ];
    utils.book_append_sheet(wb, utils.aoa_to_sheet(rows), 'Holdings');
    const bytes = write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const filename = 'Test_Person_1234567890_holdings.xlsx';
    const workbookFile = new File([bytes], filename, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    reader.read.mockImplementationOnce(async () => readFile({ name: filename, bytes }));
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const client = createTestClient();
      const user = userEvent.setup();
      await renderApp(<Portfolio />, { path: '/portfolio', client });
      await user.click(await screen.findByRole('button', { name: 'Upload' }));
      await user.upload(screen.getByLabelText('Holdings file'), workbookFile);
      expect(await screen.findByText('2 holdings found in the file.')).toBeInTheDocument();

      const matchCalls = JSON.stringify((holder.source.matchHoldings as ReturnType<typeof vi.fn>).mock.calls);
      const localDump = JSON.stringify({ ...window.localStorage });
      const sessionDump = JSON.stringify({ ...window.sessionStorage });
      const cacheDump = JSON.stringify({
        queries: client.getQueryCache().getAll().map((q) => ({ k: q.queryKey, d: q.state.data })),
        mutations: client.getMutationCache().getAll().map((m) => ({ v: m.state.variables, d: m.state.data })),
      });
      const consoleDump = JSON.stringify([...consoleSpy.mock.calls, ...warnSpy.mock.calls, ...errorSpy.mock.calls]);

      for (const secret of ['Test Person', '1234567890', filename]) {
        expect(matchCalls).not.toContain(secret);
        expect(localDump).not.toContain(secret);
        expect(sessionDump).not.toContain(secret);
        expect(cacheDump).not.toContain(secret);
        expect(consoleDump).not.toContain(secret);
        expect(window.location.href).not.toContain(secret);
      }
      expect(screen.queryByText(new RegExp(filename))).toBeNull();
    } finally {
      consoleSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it('keeps footer lines, PAN in Exchange, and invalid demat-like ISINs out of match requests for CSV exports', async () => {
    const csvTwo = [
      'Stock Name,ISIN',
      'RELIANCE INDUSTRIES,INE002A01018',
      'Client ID: AB1234,',
      'Holder: Test Person,',
      'Address: 1 Test Lane,',
    ].join('\n');
    const csvFour = [
      'Stock Name,ISIN,Exchange,Quantity',
      'PAN India Corp,INE154A01025,NSE,10',
      'Infosys,INE009A01021,ABCDE1234F,5',
      'Bad Demat,IN3012345678,NSE,2',
      'Client ID: AB1234,,,',
      'Holder: Test Person,,,',
      'Address: 1 Test Lane,,,',
    ].join('\n');

    const user = userEvent.setup();
    await renderApp(<Portfolio />, { path: '/portfolio' });
    await user.click(await screen.findByRole('button', { name: 'Upload' }));

    reader.read.mockImplementationOnce(async () =>
      readFile({ name: 'two.csv', bytes: new TextEncoder().encode(csvTwo).buffer }),
    );
    await user.upload(screen.getByLabelText('Holdings file'), new File([csvTwo], 'two.csv', { type: 'text/csv' }));
    expect(await screen.findByText('1 holding found in the file.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Choose another file' }));
    reader.read.mockImplementationOnce(async () =>
      readFile({ name: 'four.csv', bytes: new TextEncoder().encode(csvFour).buffer }),
    );
    await user.upload(screen.getByLabelText('Holdings file'), new File([csvFour], 'four.csv', { type: 'text/csv' }));
    expect(await screen.findByText('3 holdings found in the file.')).toBeInTheDocument();
    expect(screen.getByText("Its ISIN is not valid. It may be cut off in the file. (Row 4)")).toBeInTheDocument();

    const sent = JSON.stringify((holder.source.matchHoldings as ReturnType<typeof vi.fn>).mock.calls);
    for (const secret of ['Client ID: AB1234', 'Holder: Test Person', 'Address: 1 Test Lane', 'ABCDE1234F', 'IN3012345678']) {
      expect(sent).not.toContain(secret);
    }
    expect(sent).toContain('INE154A01025');
    expect(sent).toContain('INE009A01021');
  });

  it('asks for a password, says when it is wrong, and passes it only to the reader', async () => {
    await renderApp(<Portfolio />, { path: '/portfolio' });
    await userEvent.click(await screen.findByRole('button', { name: 'Upload' }));
    const user = await choose({ status: 'password', wrong: false });
    reader.read.mockResolvedValueOnce({ status: 'password', wrong: true });
    await user.type(await screen.findByLabelText(`${FILE.name} needs its password`), 'ABCDE1234F');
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

  it('replaces, renames with validation, and deletes the portfolio that was chosen', async () => {
    await renderApp(<Portfolio />, { path: '/portfolio' });
    const user = userEvent.setup();
    const picker = await screen.findByRole('button', { name: 'Portfolio: All portfolios' });
    expect(screen.queryByRole('button', { name: 'Manage' })).toBeNull();
    await user.click(picker);
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitemradio', { name: /Long term/ }));

    await user.click(await screen.findByRole('button', { name: 'Manage' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Replace from a file' }));
    const replaceDialog = await screen.findByRole('dialog', { name: 'Replace Long term' });
    expect(within(replaceDialog).queryByLabelText('Portfolio name')).toBeNull();
    await choose(ok(row(1, { symbol: 'TCS' })));
    await user.click(await screen.findByRole('button', { name: 'Replace with 1 holding' }));
    await waitFor(() =>
      expect(holder.source.replaceHoldings).toHaveBeenCalledWith('sample-2', 1, [{ key: 'EQ:TCS', quantity: 10, cost: 1000 }], 'sample', SAMPLE_ACCOUNT),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Manage' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    const name = await screen.findByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(EMPTY_NAME_MESSAGE);
    expect(name).toHaveFocus();

    await user.type(name, 'sample PORTFOLIO');
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You already have a portfolio with this name.');
    expect(holder.source.renamePortfolio).not.toHaveBeenCalled();

    await user.clear(name);
    await user.type(name, 'Groww ABCDE1234F');
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(ACCOUNT_ID_MESSAGE);
    expect(holder.source.renamePortfolio).not.toHaveBeenCalled();

    await user.clear(name);
    await user.type(name, 'Retirement');
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    expect(holder.source.renamePortfolio).toHaveBeenCalledWith('sample-2', 2, 'Retirement', 'sample', SAMPLE_ACCOUNT);
    expect(await screen.findByRole('heading', { level: 1, name: 'Retirement' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Manage' })).toHaveFocus());

    await user.click(screen.getByRole('button', { name: 'Manage' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    await user.click(await screen.findByRole('button', { name: 'Delete portfolio' }));
    expect(holder.source.deletePortfolio).toHaveBeenCalledWith('sample-2', 3, 'sample', SAMPLE_ACCOUNT);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sample portfolio' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await source.portfolios('sample', SAMPLE_ACCOUNT)).portfolios.map((p) => p.name)).toEqual(['Sample portfolio']);
    // Switcher stays visible even when only one portfolio remains.
    expect(screen.getByRole('button', { name: 'Portfolio: Sample portfolio' })).toBeInTheDocument();
  }, 15_000);

  it('closes an open review dialog and drops old holdings when /api/me returns the same username with a new account_id', async () => {
    holder.source.me = vi.fn(async () => ({
      username: 'alice',
      account_id: 'alice-old',
      role: 'viewer',
      predictions: false,
      workspace_url: null,
    }));
    holder.source.portfolios = vi.fn(async (_user: string, acc?: string) => ({
      portfolios: acc === 'alice-old' ? [{ id: 'old-p', name: 'Old Alice Seed', version: 1, holdings: 1, updated_at: '2026-12-09T10:00:00Z' }] : [],
      max_portfolios: 10,
      max_holdings: 500,
    }));
    const client = createTestClient();
    const user = userEvent.setup();
    await renderApp(
      <AuthGate>
        <Portfolio />
      </AuthGate>,
      { path: '/portfolio', client },
    );
    expect(await screen.findByRole('button', { name: 'Portfolio: Old Alice Seed' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    await user.type(screen.getByLabelText('Portfolio name'), 'OldDraft');
    await choose(ok(row(1, { symbol: 'ZOMATO' })));
    expect(await screen.findByRole('dialog', { name: 'Upload holdings' })).toBeInTheDocument();

    // Recreate account under the same username with a new account_id.
    holder.source.me = vi.fn(async () => ({
      username: 'alice',
      account_id: 'alice-new',
      role: 'viewer',
      predictions: false,
      workspace_url: null,
    }));
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['me'] });
    });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByRole('heading', { name: 'See your own holdings here' })).toBeInTheDocument();
    expect(screen.queryByText(/Old Alice Seed/)).toBeNull();
    expect(screen.queryByDisplayValue('OldDraft')).toBeNull();
    expect(holder.source.createPortfolio).not.toHaveBeenCalled();
    expect(readLastPortfolioId('alice', 'alice-old')).toBeNull();
  });

  it('drops an in-flight upload save result if the account switches mid-flight', async () => {
    let resolveSave!: (value: unknown) => void;
    holder.source.me = vi.fn(async () => ({
      username: 'alice',
      account_id: 'alice-acc',
      role: 'viewer',
      predictions: false,
      workspace_url: null,
    }));
    holder.source.createPortfolio = vi.fn(
      () => new Promise((resolve) => { resolveSave = resolve; }),
    );
    const client = createTestClient();
    const user = userEvent.setup();
    await renderApp(
      <AuthGate>
        <Portfolio />
      </AuthGate>,
      { path: '/portfolio', client },
    );
    await user.click(await screen.findByRole('button', { name: 'Upload' }));
    await user.type(screen.getByLabelText('Portfolio name'), 'Alice Kite');
    await choose(ok(row(1, { symbol: 'ZOMATO' })));
    await user.click(await screen.findByRole('button', { name: 'Save 1 holding' }));
    expect(holder.source.createPortfolio).toHaveBeenCalledWith(
      'Alice Kite',
      [{ key: 'EQ:ZOMATO', quantity: 10, cost: 1000 }],
      'alice',
      'alice-acc',
    );

    // Switch to bob before alice's save finishes.
    holder.source.me = vi.fn(async () => ({
      username: 'bob',
      account_id: 'bob-acc',
      role: 'viewer',
      predictions: false,
      workspace_url: null,
    }));
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: UI_AUTH_EVENT_KEY, newValue: String(Date.now()) }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await act(async () => {
      resolveSave({ id: 'alice-new', name: 'Alice Kite', version: 1, holdings: 1, updated_at: '2026-12-09T10:00:00Z' });
    });
    expect(toasts.success).not.toHaveBeenCalled();
    expect(holder.source.trackHoldings).not.toHaveBeenCalled();
    expect(readLastPortfolioId('bob', 'bob-acc')).toBeNull();
  });

  it('shows one error with a retry when the portfolios cannot be read', async () => {
    holder.source.portfolios = vi
      .fn()
      .mockRejectedValueOnce(new UnavailableError())
      .mockImplementation(() => source.portfolios('sample', SAMPLE_ACCOUNT));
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

  it('keeps h1 as My Portfolio while loading, on error, and with no portfolio', async () => {
    holder.source.portfolios = vi.fn(() => new Promise(() => undefined));
    const loading = await renderApp(<Portfolio />, { path: '/portfolio' });
    expect(screen.getByRole('heading', { level: 1, name: 'My Portfolio' })).toBeInTheDocument();
    loading.unmount();

    holder.source.portfolios = vi.fn().mockRejectedValue(new UnavailableError());
    const failed = await renderApp(<Portfolio />, { path: '/portfolio' });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'My Portfolio' })).toBeInTheDocument();
    failed.unmount();

    await empty();
    holder.source.portfolios = vi.fn(() => source.portfolios('sample', SAMPLE_ACCOUNT));
    await renderApp(<Portfolio />, { path: '/portfolio' });
    expect(await screen.findByRole('heading', { name: 'See your own holdings here' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'My Portfolio' })).toBeInTheDocument();
  });

  it('shows the holdings map timeframe picker, switches range, and states it is price change not profit', async () => {
    const user = userEvent.setup();
    await renderApp(<Portfolio />, { path: '/portfolio' });
    const map = await screen.findByRole('region', { name: /Map · size = value/ });
    expect(within(map).getByText('Shows the price change over the chosen time, not your own profit or loss.')).toBeInTheDocument();
    await user.click(within(map).getByRole('radio', { name: '1Y' }));
    expect(within(map).getByRole('heading', { level: 2 })).toHaveTextContent('colour = 1-year change');
    expect(within(map).getByRole('group', { name: 'Colour scale' })).toHaveTextContent('Steps at 4%, 16%, 32% and 50% (1-year change).');
  });

  it('hides the holdings map range picker on an older server without returns_pct', async () => {
    const oldData = await source.portfolio('all', 'sample', SAMPLE_ACCOUNT);
    holder.source.portfolio = vi.fn(async () => ({
      ...oldData,
      holdings: oldData.holdings.map(({ returns_pct: _old, ...rest }) => rest),
    }));
    await renderApp(<Portfolio />, { path: '/portfolio' });
    const map = await screen.findByRole('region', { name: /Map · size = value/ });
    expect(within(map).queryByRole('radiogroup', { name: 'Range' })).toBeNull();
    expect(within(map).queryByRole('button', { name: /^Range:/ })).toBeNull();
    // Mode toggle remains available even on older servers.
    expect(within(map).getByRole('radiogroup', { name: 'Colour by' })).toBeInTheDocument();
  });

  it('shows all seven toggles when predictions are allowed, keeps Markets state independent, and retains controls across minimise/reopen', async () => {
    const store = createMemoryStore();
    store.seed('prefs', {
      sidebar: { wide: 'auto', desktop: 'auto', compact: 'auto', mobile: 'auto' },
      dock: { wide: 'auto', desktop: 'auto', compact: 'auto', mobile: 'auto' },
      explanations: true,
      screenerColumns: [],
      recent: [],
      sectionsClosed: [],
      tilesClosed: ['markets.movers', 'markets.map'],
    });
    const user = userEvent.setup();
    await renderApp(<Portfolio />, { path: '/portfolio', controller: store.controller });
    const labels = (await screen.findAllByRole('button', { name: /^Minimise / })).map((b) => b.getAttribute('aria-label'));
    expect(labels).toEqual([
      'Minimise Portfolio value',
      'Minimise Up and down',
      'Minimise Holdings',
      'Minimise Movers',
      'Minimise Map',
      'Minimise News sentiment',
      'Minimise Model',
    ]);

    // Retain HoldingsMovers tab across minimise/reopen.
    const movers = screen.getByRole('region', { name: 'Movers' });
    await user.click(within(movers).getByRole('tab', { name: 'Losers' }));
    await user.click(within(movers).getByRole('button', { name: 'Minimise Movers' }));
    await user.click(within(movers).getByRole('button', { name: 'Open Movers' }));
    expect(within(movers).getByRole('tab', { name: 'Losers' })).toHaveAttribute('aria-selected', 'true');

    // Retain Value range and HoldingsMap mode/range across minimise/reopen.
    const value = screen.getByRole('region', { name: 'Portfolio value' });
    await user.click(within(value).getByRole('radio', { name: '1M' }));
    await user.click(within(value).getByRole('button', { name: 'Minimise Portfolio value' }));
    await user.click(within(value).getByRole('button', { name: 'Open Portfolio value' }));
    expect(within(value).getByRole('radio', { name: '1M' })).toBeChecked();

    // Retain HoldingsTable sort across minimise/reopen.
    const tableRegion = screen.getByRole('region', { name: /^Holdings · / });
    await user.click(within(tableRegion).getByRole('button', { name: /Quantity/ }));
    await user.click(within(tableRegion).getByRole('button', { name: 'Minimise Holdings' }));
    await user.click(within(tableRegion).getByRole('button', { name: 'Open Holdings' }));
    expect(within(tableRegion).getByRole('columnheader', { name: /Quantity/ })).toHaveAttribute('aria-sort', 'descending');

    await act(async () => {
      await store.controller.flushAll();
    });
    const saved = store.puts.filter((p) => p.key === 'prefs').pop()?.value as { tilesClosed?: string[] } | undefined;
    expect(saved?.tilesClosed).toEqual(['markets.movers', 'markets.map']);
  });

  it('orders Value, Invested, Day change, Profit or loss with full, partial, null and zero coverage states', async () => {
    const base = await source.portfolio('all', 'sample', SAMPLE_ACCOUNT);

    // Full coverage: no Invested/P&L coverage note.
    holder.source.portfolio = vi.fn(async () => ({
      ...base,
      holdings_total: 10,
      holdings_priced: 10,
      pnl: { amount: 25000, pct: 12.5, cost: 200000, counted: 10 },
    }));
    const fullView = await renderApp(<Portfolio />, { path: '/portfolio' });
    const fullValue = await screen.findByRole('region', { name: 'Portfolio value' });
    const captions = ['Value', 'Invested', 'Day change', 'Profit or loss'].map((c) => within(fullValue).getByText(c));
    for (let i = 1; i < captions.length; i += 1) {
      expect(captions[i - 1].compareDocumentPosition(captions[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(within(fullValue).getByText('₹2,00,000.00')).toBeInTheDocument();
    expect(within(fullValue).queryByText(/on ₹/)).toBeNull();
    expect(within(fullValue).queryByText(/cover /)).toBeNull();
    fullView.unmount();

    // Partial coverage: single note under figures.
    holder.source.portfolio = vi.fn(async () => ({
      ...base,
      holdings_total: 10,
      holdings_priced: 9,
      pnl: { amount: 25000, pct: 12.5, cost: 200000, counted: 8 },
    }));
    const partialView = await renderApp(<Portfolio />, { path: '/portfolio' });
    const partialValue = await screen.findByRole('region', { name: 'Portfolio value' });
    expect(
      within(partialValue).getByText('Invested and profit or loss cover 8 of 10 holdings: only those with both a price and a known cost.'),
    ).toBeInTheDocument();
    partialView.unmount();

    // Null cost: Missing with explanation.
    holder.source.portfolio = vi.fn(async () => ({
      ...base,
      pnl: { amount: null, pct: null, cost: null, counted: 0 },
    }));
    const nullView = await renderApp(<Portfolio />, { path: '/portfolio' });
    const nullValue = await screen.findByRole('region', { name: 'Portfolio value' });
    expect(within(nullValue).getByText('No holding has both a recent price and a known cost.')).toBeInTheDocument();
    nullView.unmount();

    // Zero cost: displays ₹0.00, pct stays missing with reason.
    holder.source.portfolio = vi.fn(async () => ({
      ...base,
      holdings_total: 2,
      holdings_priced: 2,
      pnl: { amount: 12000, pct: null, cost: 0, counted: 2 },
    }));
    await renderApp(<Portfolio />, { path: '/portfolio' });
    const zeroValue = await screen.findByRole('region', { name: 'Portfolio value' });
    expect(within(zeroValue).getByText('₹0.00')).toBeInTheDocument();
    expect(within(zeroValue).getByText('+₹12,000.00')).toBeInTheDocument();
    expect(within(zeroValue).getByText('Not available: The cost is zero')).toBeInTheDocument();
  });

  it('switches the holdings map between price change and my profit or loss, handles opposite signs, unknown cost, zero cost and all-unknown cost', async () => {
    const base = await source.portfolio('all', 'sample', SAMPLE_ACCOUNT);
    const makeHolding = (patch: Partial<(typeof base.holdings)[number]>) => ({
      ...base.holdings[0],
      ...patch,
    });
    holder.source.portfolio = vi.fn(async () => ({
      ...base,
      holdings: [
        makeHolding({
          key: 'EQ:TCS',
          symbol: 'TCS',
          name: 'Tata Consultancy Services',
          value: 22500,
          day_pct: -1.5,
          returns_pct: { '1D': -1.5, '1Y': -5 },
          cost: 20000,
          pnl: 2500,
          pnl_pct: 12.5,
        }),
        makeHolding({
          key: 'EQ:INFY',
          symbol: 'INFY',
          name: 'Infosys',
          value: 15000,
          day_pct: 2,
          returns_pct: { '1D': 2, '1Y': 10 },
          cost: null,
          pnl: null,
          pnl_pct: null,
        }),
        makeHolding({
          key: 'EQ:BONUS',
          symbol: 'BONUS',
          name: 'Bonus Shares',
          value: 12000,
          day_pct: 0,
          returns_pct: { '1D': 0, '1Y': 0 },
          cost: 0,
          pnl: 12000,
          pnl_pct: null,
        }),
      ],
    }));

    const user = userEvent.setup();
    const view = await renderApp(<Portfolio />, { path: '/portfolio' });
    const map = await screen.findByRole('region', { name: /Map · size = value/ });
    expect(map).toHaveAccessibleDescription('The holdings table lists each holding and its current value.');

    // Choose 1Y in price mode, then switch to profit mode (range hidden) and back (1Y restored).
    await user.click(within(map).getByRole('radio', { name: '1Y' }));
    await user.click(within(map).getByRole('radio', { name: 'My profit or loss' }));
    expect(within(map).getByRole('heading', { level: 2 })).toHaveTextContent('colour = my profit or loss');
    expect(within(map).queryByRole('radiogroup', { name: 'Range' })).toBeNull();
    expect(within(map).getByRole('group', { name: 'Colour scale' })).toHaveTextContent(
      'Steps at 2%, 10%, 25% and 50% (my profit or loss). Grey means under 2% either way or no percentage available. Hatched tiles show losses.',
    );

    const tcsTile = within(map).getByRole('link', { name: 'TCS +12.5% +₹2,500.00 · Profit' });
    expect(tcsTile).toHaveAttribute('data-pole', 'up');
    expect(tcsTile).toHaveAttribute('data-step', '2');
    await user.hover(tcsTile);
    expect((await screen.findAllByText(/Tata Consultancy Services · Profit \+₹2,500\.00 \(\+12\.5%\) · Paid ₹20,000\.00 · Value now ₹22,500\.00/))[0]).toBeInTheDocument();
    await user.unhover(tcsTile);

    // Each tile's name starts with exactly what the tile shows, so it can be found by its visible words (WCAG 2.5.3).
    expect(tcsTile).toHaveTextContent('TCS +12.5% +₹2,500.00');
    for (const tile of within(map).getAllByRole('link')) {
      expect(tile.getAttribute('aria-label')?.startsWith(tile.textContent ?? '')).toBe(true);
    }

    const infyTile = within(map).getByRole('link', { name: 'INFY No buy price' });
    expect(infyTile).toHaveAttribute('data-step', '0');
    expect(infyTile).toHaveTextContent('No buy price');

    const bonusTile = within(map).getByRole('link', { name: 'BONUS +₹12,000.00 · Profit · Nothing was paid, so there is no percentage' });
    expect(bonusTile).toHaveAttribute('data-step', '0');
    await act(async () => {
      bonusTile.focus();
    });
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Bonus Shares · Profit +₹12,000.00 · Paid ₹0.00 · Value now ₹12,000.00 · Nothing was paid, so there is no percentage.',
    );

    // Switching back restores 1Y.
    await user.click(within(map).getByRole('radio', { name: 'Price change' }));
    expect(within(map).getByRole('heading', { level: 2 })).toHaveTextContent('colour = 1-year change');
    view.unmount();

    // When no priced holding has any known cost, mode stays enabled with neutral tiles and the exact note.
    holder.source.portfolio = vi.fn(async () => ({
      ...base,
      holdings: [
        makeHolding({ key: 'EQ:A', symbol: 'A', name: 'Alpha', value: 10000, cost: null, pnl: null, pnl_pct: null }),
        makeHolding({ key: 'EQ:B', symbol: 'B', name: 'Beta', value: 8000, cost: null, pnl: null, pnl_pct: null }),
      ],
    }));
    await renderApp(<Portfolio />, { path: '/portfolio' });
    const noCostMap = await screen.findByRole('region', { name: /Map · size = value/ });
    await user.click(within(noCostMap).getByRole('radio', { name: 'My profit or loss' }));
    expect(noCostMap).toHaveTextContent('None of these holdings has a buy price, so there is nothing to colour.');
    for (const link of within(noCostMap).getAllByRole('link')) {
      expect(link).toHaveAttribute('data-step', '0');
    }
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
  it('selects only what is not tracked yet and requests it with the expected user and account_id', async () => {
    await renderApp(<Tracking />, { path: '/tracking' });
    await userEvent.click(await screen.findByRole('button', { name: 'Upload a file' }));
    const user = await choose(ok(row(1, { symbol: 'TCS', quantity: null }), row(2, { symbol: 'ZOMATO', quantity: null }), row(3, { symbol: 'HAL', quantity: null })));
    const dialog = await screen.findByRole('dialog', { name: 'Track from a file' });
    await within(dialog).findByRole('checkbox', { name: 'Include Tata Consultancy Services' });
    expect(within(dialog).getByRole('checkbox', { name: 'Include Tata Consultancy Services' })).not.toBeChecked();
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    await user.click(within(dialog).getByRole('checkbox', { name: /^Include Hindustan Aeronautics/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Request tracking for 1' }));
    await waitFor(() => expect(holder.source.trackHoldings).toHaveBeenCalledWith(['EQ:ZOMATO'], 'sample', SAMPLE_ACCOUNT));
    await act(async () => undefined);
    expect(await screen.findByRole('cell', { name: 'ZOMATO' })).toBeInTheDocument();
  });
});
