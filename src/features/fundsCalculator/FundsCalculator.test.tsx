import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FundsCalculator from '../../pages/FundsCalculator';
import { renderApp, setWidth } from '../../test/harness';
import { createCalculatorSampleSource } from './sample';
import type { CalculatorScheme } from './types';

const sample = createCalculatorSampleSource(20261209);
const source = vi.hoisted(() => ({
  me: vi.fn(),
  calculatorSearch: vi.fn(),
  calculatorNav: vi.fn(),
}));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const DIRECT_SCHEME: CalculatorScheme = {
  code: '111111',
  name: 'Test Equity Fund - Direct Plan - Growth',
  isin: 'INF000000001',
  plan: 'direct',
  option: 'growth',
  sibling_code: '222222',
  sibling_name: 'Test Equity Fund - Regular Plan - Growth',
};

const REGULAR_SCHEME: CalculatorScheme = {
  code: '222222',
  name: 'Test Equity Fund - Regular Plan - Growth',
  isin: 'INF000000002',
  plan: 'regular',
  option: 'growth',
  sibling_code: '111111',
  sibling_name: 'Test Equity Fund - Direct Plan - Growth',
};

beforeEach(() => {
  setWidth(1280);
  source.me.mockReset().mockResolvedValue({ username: 'viewer1', account_id: 'acc-1', role: 'viewer', predictions: false });
  source.calculatorSearch.mockReset().mockImplementation((q: string, limit?: number) => sample.calculatorSearch(q, limit));
  source.calculatorNav.mockReset().mockImplementation((input) => sample.calculatorNav(input));
});

describe('FundsCalculator page', () => {
  it('switches to Expected return and shows hand-worked SIP and lump-sum values', async () => {
    const user = userEvent.setup();
    await renderApp(<FundsCalculator />, { path: '/funds/calculator' });

    expect(screen.getByRole('heading', { level: 1, name: 'Funds Calculator' })).toBeInTheDocument();
    expect(screen.getByText(/Amounts you enter stay in your browser/i)).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Expected return' }));
    expect(screen.getByText('₹11,61,695')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Lump sum' }));
    expect(screen.getByText('₹3,10,585')).toBeInTheDocument();
    expect(screen.getByText(/These estimates use the return you entered/i)).toBeInTheDocument();
  });

  it('searches AMFI schemes, selects one with keyboard, moves focus to Change and back, and renders Direct vs Regular comparison', async () => {
    const user = userEvent.setup();
    await renderApp(<FundsCalculator />, { path: '/funds/calculator' });

    const search = screen.getByRole('combobox', { name: 'Fund' });
    await user.type(search, 'Parag Parikh');

    const firstOption = await screen.findByRole('option', { name: /Parag Parikh Flexi Cap Fund.*Direct/i });
    const scrollMock = vi.fn();
    firstOption.scrollIntoView = scrollMock;
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{ArrowUp}');
    expect(scrollMock).toHaveBeenCalled();

    await user.keyboard('{Enter}');

    const changeBtn = await screen.findByRole('button', { name: 'Change fund' });
    expect(changeBtn).toHaveFocus();

    await waitFor(() => {
      expect(screen.getByText('Direct vs Regular')).toBeInTheDocument();
    });
    expect(screen.getByText(/0\.005% stamp duty from 1 Jul 2020/i)).toBeInTheDocument();
    expect(screen.getByText(/Exit loads and taxes are excluded/i)).toBeInTheDocument();
    expect(screen.getByText('Yearly return (XIRR)')).toBeInTheDocument();
    expect(screen.getByText(/Difference \(Direct − Regular\)/)).toBeInTheDocument();

    await user.click(changeBtn);
    expect(screen.getByRole('combobox', { name: 'Fund' })).toHaveFocus();
  });

  it('closes the combobox list when focus leaves and never exposes stale options for newer text', async () => {
    const user = userEvent.setup();
    let resolveSecond: ((value: { schemes: CalculatorScheme[] }) => void) | undefined;
    source.calculatorSearch.mockImplementation((q: string) => {
      if (q === 'Alpha') {
        return Promise.resolve({ schemes: [DIRECT_SCHEME] });
      }
      if (q === 'Beta') {
        return new Promise((resolve) => {
          resolveSecond = resolve;
        });
      }
      return Promise.resolve({ schemes: [] });
    });

    await renderApp(<FundsCalculator />, { path: '/funds/calculator' });
    const search = screen.getByRole('combobox', { name: 'Fund' });
    await user.type(search, 'Alpha');
    expect(await screen.findByRole('option', { name: /Test Equity Fund/i })).toBeInTheDocument();

    // Immediately change text: old Alpha option must disappear before debounce resolves.
    await user.clear(search);
    await user.type(search, 'Beta');
    expect(screen.queryByRole('option', { name: /Test Equity Fund/i })).toBeNull();
    expect(screen.getByText('Searching AMFI schemes…')).toBeInTheDocument();

    await user.keyboard('{Enter}');
    expect(screen.queryByRole('button', { name: 'Change fund' })).toBeNull();

    // Resolve Beta and check blur closes the dropdown.
    await waitFor(() => {
      expect(resolveSecond).toBeDefined();
    });
    resolveSecond!({ schemes: [REGULAR_SCHEME] });
    expect(await screen.findByRole('option', { name: /Regular/i })).toBeInTheDocument();

    await user.tab();
    expect(screen.queryByRole('listbox', { name: 'Matching funds' })).toBeNull();
  });

  it('aligns Direct vs Regular over the exact shared NAV window and shows coverage warnings for the other plan', async () => {
    const user = userEvent.setup();
    source.calculatorSearch.mockResolvedValue({ schemes: [DIRECT_SCHEME] });
    source.calculatorNav.mockResolvedValue({
      schemes: [
        {
          scheme: DIRECT_SCHEME,
          first_nav_date: '2020-01-01',
          last_nav_date: '2025-12-31',
          fetched_at: null,
          status: 'ok',
          source: 'warehouse',
          nav: [
            { date: '2024-01-01', nav: 100 },
            { date: '2024-02-01', nav: 102 },
            { date: '2024-03-01', nav: 104 },
            { date: '2024-04-01', nav: 106 },
          ],
          message: null,
        },
        {
          scheme: REGULAR_SCHEME,
          first_nav_date: '2024-02-01',
          last_nav_date: '2024-03-01',
          fetched_at: null,
          status: 'ok',
          source: 'warehouse',
          nav: [
            { date: '2024-02-01', nav: 90 },
            { date: '2024-03-01', nav: 91 },
          ],
          message: null,
        },
      ],
    });

    await renderApp(<FundsCalculator />, { path: '/funds/calculator' });
    const search = screen.getByRole('combobox', { name: 'Fund' });
    await user.type(search, 'Test Equity');
    await user.click(await screen.findByRole('option', { name: /Direct/i }));

    await user.click(screen.getByRole('radio', { name: 'Custom' }));
    const startInput = screen.getByLabelText('Start date');
    const endInput = screen.getByLabelText('End date');
    await user.clear(startInput);
    await user.type(startInput, '2024-01-01');
    await user.clear(endInput);
    await user.type(endInput, '2024-04-01');

    const comp = await screen.findByRole('region', { name: 'Direct vs Regular comparison' });
    expect(within(comp).getByText('Same schedule · 1 Feb 2024 to 1 Mar 2024')).toBeInTheDocument();

    // Status role must wrap the warning list, never sit on the <ul> itself.
    const status = screen.getByRole('status');
    expect(status.tagName).not.toBe('UL');
    const list = within(status).getByRole('list');
    expect(list).toHaveTextContent(/Regular plan started on 1 Feb 2024/);
    expect(list).toHaveTextContent(/Regular plan: last available NAV in this period is dated 1 Mar 2024/);
  });

  it('hides Direct vs Regular comparison with one plain sentence when instalment counts differ', async () => {
    const user = userEvent.setup();
    source.calculatorSearch.mockResolvedValue({ schemes: [DIRECT_SCHEME] });
    source.calculatorNav.mockResolvedValue({
      schemes: [
        {
          scheme: DIRECT_SCHEME,
          first_nav_date: '2020-01-01',
          last_nav_date: '2024-03-01',
          fetched_at: null,
          status: 'ok',
          source: 'warehouse',
          nav: [
            { date: '2024-01-01', nav: 100 },
            { date: '2024-02-01', nav: 102 },
            { date: '2024-03-01', nav: 104 },
          ],
          message: null,
        },
        {
          scheme: REGULAR_SCHEME,
          // Inconsistent metadata causes calculateHistorical to shift Regular's start to 2024-01-15.
          first_nav_date: '2024-01-15',
          last_nav_date: '2024-03-01',
          fetched_at: null,
          status: 'ok',
          source: 'warehouse',
          nav: [
            { date: '2024-01-01', nav: 90 },
            { date: '2024-02-01', nav: 91 },
            { date: '2024-03-01', nav: 92 },
          ],
          message: null,
        },
      ],
    });

    await renderApp(<FundsCalculator />, { path: '/funds/calculator' });
    const search = screen.getByRole('combobox', { name: 'Fund' });
    await user.type(search, 'Test Equity');
    await user.click(await screen.findByRole('option', { name: /Direct/i }));
    await user.click(screen.getByRole('radio', { name: 'Custom' }));
    const startInput = screen.getByLabelText('Start date');
    const endInput = screen.getByLabelText('End date');
    await user.clear(startInput);
    await user.type(startInput, '2024-01-01');
    await user.clear(endInput);
    await user.type(endInput, '2024-03-01');

    const comp = await screen.findByRole('region', { name: 'Direct vs Regular comparison' });
    expect(within(comp).queryByRole('table')).toBeNull();
    expect(within(comp).getByText('Direct and Regular plans could not be compared because their instalment counts differ (3 vs 2) over this period.')).toBeInTheDocument();
  });

  it('withholds Direct vs Regular comparison with a gap message when the other plan has a NAV gap', async () => {
    const user = userEvent.setup();
    source.calculatorSearch.mockResolvedValue({ schemes: [DIRECT_SCHEME] });
    source.calculatorNav.mockResolvedValue({
      schemes: [
        {
          scheme: DIRECT_SCHEME,
          first_nav_date: '2020-01-01',
          last_nav_date: '2024-03-01',
          fetched_at: null,
          status: 'ok',
          source: 'warehouse',
          nav: [
            { date: '2024-01-01', nav: 100 },
            { date: '2024-02-01', nav: 102 },
            { date: '2024-03-01', nav: 104 },
          ],
          message: null,
        },
        {
          scheme: REGULAR_SCHEME,
          first_nav_date: '2020-01-01',
          last_nav_date: '2024-03-01',
          fetched_at: null,
          status: 'ok',
          source: 'warehouse',
          nav: [
            { date: '2024-01-01', nav: 90 },
            { date: '2024-03-01', nav: 92 },
          ],
          message: null,
        },
      ],
    });

    await renderApp(<FundsCalculator />, { path: '/funds/calculator' });
    const search = screen.getByRole('combobox', { name: 'Fund' });
    await user.type(search, 'Test Equity');
    await user.click(await screen.findByRole('option', { name: /Direct/i }));
    await user.click(screen.getByRole('radio', { name: 'Custom' }));
    const startInput = screen.getByLabelText('Start date');
    const endInput = screen.getByLabelText('End date');
    await user.clear(startInput);
    await user.type(startInput, '2024-01-01');
    await user.clear(endInput);
    await user.type(endInput, '2024-03-01');

    const comp = await screen.findByRole('region', { name: 'Direct vs Regular comparison' });
    expect(within(comp).queryByRole('table')).toBeNull();
    expect(within(comp).getByText(/NAV gap/)).toBeInTheDocument();
  });

  it('shows the NAV gap message and lets the user start a custom period after the gap', async () => {
    const user = userEvent.setup();
    source.calculatorSearch.mockResolvedValue({ schemes: [{ ...DIRECT_SCHEME, sibling_code: null, sibling_name: null }] });
    source.calculatorNav.mockResolvedValue({
      schemes: [
        {
          scheme: { ...DIRECT_SCHEME, sibling_code: null, sibling_name: null },
          first_nav_date: '2020-01-01',
          last_nav_date: '2024-03-01',
          fetched_at: null,
          status: 'ok',
          source: 'warehouse',
          nav: [
            { date: '2024-01-01', nav: 100 },
            { date: '2024-01-20', nav: 101 },
            { date: '2024-02-15', nav: 102 },
            { date: '2024-03-01', nav: 103 },
          ],
          message: null,
        },
      ],
    });

    await renderApp(<FundsCalculator />, { path: '/funds/calculator' });
    const search = screen.getByRole('combobox', { name: 'Fund' });
    await user.type(search, 'Test Equity');
    await user.click(await screen.findByRole('option', { name: /Direct/i }));
    await user.click(screen.getByRole('radio', { name: 'Custom' }));
    const startInput = screen.getByLabelText('Start date');
    const endInput = screen.getByLabelText('End date');
    await user.clear(startInput);
    await user.type(startInput, '2024-01-01');
    await user.clear(endInput);
    await user.type(endInput, '2024-03-01');

    const gapPanel = await screen.findByRole('region', { name: 'NAV gap' });
    expect(gapPanel).toHaveTextContent(/20 Jan 2024/);
    expect(gapPanel).toHaveTextContent(/15 Feb 2024/);

    await user.click(within(gapPanel).getByRole('button', { name: /Start after gap/i }));
    expect(screen.getByLabelText('Start date')).toHaveValue('2024-02-15');
    expect(await screen.findByRole('region', { name: 'Summary results' })).toBeInTheDocument();
  });

  it('shows the API message when an item has no NAV in the selected window', async () => {
    const user = userEvent.setup();
    const apiMessage = 'This fund has no NAV between 2026-01-01 and 2026-12-01. Its last NAV is 2024-05-10.';
    source.calculatorSearch.mockResolvedValue({ schemes: [{ ...DIRECT_SCHEME, sibling_code: null, sibling_name: null }] });
    source.calculatorNav.mockResolvedValue({
      schemes: [
        {
          scheme: { ...DIRECT_SCHEME, sibling_code: null, sibling_name: null },
          first_nav_date: '2020-01-01',
          last_nav_date: '2024-05-10',
          fetched_at: null,
          status: 'ok',
          source: 'warehouse',
          nav: [],
          message: apiMessage,
        },
      ],
    });

    await renderApp(<FundsCalculator />, { path: '/funds/calculator' });
    const search = screen.getByRole('combobox', { name: 'Fund' });
    await user.type(search, 'Test Equity');
    await user.click(await screen.findByRole('option', { name: /Direct/i }));

    expect(await screen.findByText('No NAV data for this period')).toBeInTheDocument();
    expect(screen.getByText(apiMessage)).toBeInTheDocument();
  });

  it('validates fields with aria-invalid/aria-describedby, hides results, and shows no skeleton on error', async () => {
    const user = userEvent.setup();
    await renderApp(<FundsCalculator />, { path: '/funds/calculator' });

    await user.click(screen.getByRole('radio', { name: 'Expected return' }));
    const amount = screen.getByLabelText('Monthly amount (₹)');
    await user.clear(amount);
    await user.type(amount, '0');
    const amountErr = screen.getByRole('alert');
    expect(amountErr).toHaveTextContent('Enter an amount above zero.');
    expect(amount).toHaveAttribute('aria-invalid', 'true');
    expect(amount).toHaveAttribute('aria-describedby', amountErr.id);
    expect(screen.queryByRole('region', { name: 'Summary results' })).toBeNull();

    await user.clear(amount);
    await user.type(amount, '5000');

    const rate = screen.getByLabelText('Expected return (% per year)');
    await user.clear(rate);
    expect(rate).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an expected annual return.');
    await user.type(rate, '12');

    const stepUp = screen.getByLabelText('Yearly step-up (%)');
    await user.clear(stepUp);
    await user.type(stepUp, '-5');
    expect(stepUp).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Step-up cannot be negative.');
    await user.clear(stepUp);
    await user.type(stepUp, '0');

    // Switch to Past performance with a selected fund: invalid SIP day must not show a loading skeleton.
    await user.click(screen.getByRole('radio', { name: 'Past performance' }));
    const search = screen.getByRole('combobox', { name: 'Fund' });
    await user.type(search, 'Parag Parikh');
    await user.click(await screen.findByRole('option', { name: /Parag Parikh Flexi Cap Fund.*Direct/i }));
    await screen.findByRole('region', { name: 'Summary results' });

    const sipDay = screen.getByLabelText('SIP day (1–31)');
    await user.clear(sipDay);
    await user.type(sipDay, '15.5');
    expect(sipDay).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number between 1 and 31.');
    expect(screen.queryByRole('region', { name: 'Loading NAV history' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Summary results' })).toBeNull();
  });
});
