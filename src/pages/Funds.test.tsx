import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../styles/tokens.css';
import { UnavailableError } from '../data/errors';
import { createMemoryStore } from '../test/memoryStore';
import { fundRow, LONG_NAME } from '../test/fundFixtures';
import { renderApp, setWidth } from '../test/harness';
import Funds from './Funds';

const source = vi.hoisted(() => ({ funds: vi.fn() }));
vi.mock('../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const MINUS = '\u2212';
const ROWS = [
  fundRow({ code: '900101', name: 'Axis Bluechip Fund', nav: 86.4312, ret_1d_pct: 0.31, cagr_3y_pct: 21.4 }),
  fundRow({ code: '900106', name: 'Motilal Oswal Midcap Fund', nav: 41.2, ret_1d_pct: -0.52, cagr_3y_pct: null }),
  fundRow({ code: '900108', name: LONG_NAME, nav: 12.0509, ret_1d_pct: 0.1, cagr_3y_pct: 9.2 }),
  fundRow({ code: '900103', name: 'ICICI Prudential Nifty 50 Index Fund', nav: null, nav_date: null, ret_1d_pct: null, ret_1m_pct: null, cagr_3y_pct: 12.8 }),
];

beforeEach(() => {
  setWidth(1500);
  source.funds.mockReset().mockResolvedValue({ as_of: '2026-12-08', source: 'test', funds: ROWS });
});

async function mount() {
  return renderApp(
    <Routes>
      <Route path="funds" element={<Funds />} />
      <Route path="funds/:code" element={<p>The fund page</p>} />
    </Routes>,
    { path: '/funds', controller: createMemoryStore().controller },
  );
}

const rowOf = (name: string) => screen.getByRole('row', { name: new RegExp(name) });

describe('the funds table', () => {
  it('names the page, counts the funds and dates the NAVs', async () => {
    await mount();
    expect(screen.getByRole('heading', { level: 1, name: 'Funds' })).toBeInTheDocument();
    expect(screen.getByText('4 funds')).toBeInTheDocument();
    expect(screen.getByText('NAV of Tue 8 Dec 2026')).toBeInTheDocument();
  });

  it('shows NAVs to 4 decimals, each fund with its own NAV date and a signed change', async () => {
    await mount();
    const axis = within(rowOf('Axis Bluechip'));
    expect(axis.getByText('₹86.4312')).toBeInTheDocument();
    expect(axis.getByText('8 Dec')).toBeInTheDocument();
    expect(axis.getByText('+0.31%')).toBeInTheDocument();
    expect(within(rowOf('Motilal')).getByText(`${MINUS}0.52%`)).toBeInTheDocument();
  });

  it('funds table shows — with reason for short history', async () => {
    await mount();
    const short = within(rowOf('Motilal'));
    // The dash is read out with its reason, never a 0.
    expect(short.getByText('Not available: Needs 3 years of NAV history')).toBeInTheDocument();
    expect(short.queryByText(/^0(\.0+)?%?$/)).toBeNull();
    // And it is the reason a pointer finds on the dash itself.
    await userEvent.hover(short.getByText('Not available: Needs 3 years of NAV history').previousElementSibling as HTMLElement);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Needs 3 years of NAV history');
    // A fund with the history shows its figure.
    expect(within(rowOf('Axis Bluechip')).getByText('+21.40%')).toBeInTheDocument();
  });

  it('gives every other missing figure a dash with its own reason, and never a zero', async () => {
    await mount();
    const bare = within(rowOf('ICICI Prudential'));
    expect(bare.getByText('Not available: No NAV in the warehouse yet')).toBeInTheDocument();
    expect(bare.getByText('Not available: Needs 1 month of NAV history')).toBeInTheDocument();
    expect(bare.getByText('Not available: No previous NAV to compare with')).toBeInTheDocument();
    expect(bare.queryByText(/₹0/)).toBeNull();
  });

  it('keeps the explanations and the sort controls as separate buttons, none inside another or inside a row', async () => {
    const { container } = await mount();
    const header = screen.getByRole('columnheader', { name: /3Y a\.y\./ });
    const buttons = within(header).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(expect.arrayContaining(['Sort by 3Y a.y.']));
    expect(buttons).toHaveLength(2);
    expect(container.querySelectorAll('button button')).toHaveLength(0);
    // No explanation sits in the body of a row, which opens the fund.
    expect(container.querySelectorAll('tbody [aria-haspopup="dialog"]')).toHaveLength(0);
    const navHeader = screen.getAllByRole('columnheader').find((h) => within(h).queryByRole('button', { name: 'Sort by NAV' }));
    expect(within(navHeader as HTMLElement).getAllByRole('button')).toHaveLength(2);
  });

  it('sorts by any column, with a fund that has no figure last in both directions', async () => {
    await mount();
    const names = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[1].textContent?.replace(/\u00a0/g, ' '));
    // Default: by scheme name (drawn with a no-break space before " - ", the same words).
    expect(names()).toEqual([LONG_NAME, 'Axis Bluechip Fund', 'ICICI Prudential Nifty 50 Index Fund', 'Motilal Oswal Midcap Fund']);
    await userEvent.click(screen.getByRole('button', { name: 'Sort by 3Y a.y.' }));
    // Largest first, and the fund with no 3-year figure after all of them (not sorted as 0).
    expect(names()).toEqual(['Axis Bluechip Fund', 'ICICI Prudential Nifty 50 Index Fund', LONG_NAME, 'Motilal Oswal Midcap Fund']);
    // Reversed, it is still last.
    await userEvent.click(screen.getByRole('button', { name: 'Sort by 3Y a.y.' }));
    expect(names()).toEqual([LONG_NAME, 'ICICI Prudential Nifty 50 Index Fund', 'Axis Bluechip Fund', 'Motilal Oswal Midcap Fund']);
    await userEvent.click(screen.getByRole('button', { name: 'Sort by NAV' }));
    const last = names();
    expect(last[last.length - 1]).toBe('ICICI Prudential Nifty 50 Index Fund');
  });

  it('cuts a seventy-character scheme name to one line and keeps all of it readable', async () => {
    await mount();
    expect(LONG_NAME).toHaveLength(70);
    const cell = screen.getByText(LONG_NAME);
    // The whole name is in the page for a screen reader, and the full text is the title.
    expect(cell).toHaveAttribute('title', LONG_NAME);
    expect(cell.className).toMatch(/ellipsis/);
  });

  it('opens a fund with Enter on its row, and not from its star', async () => {
    await mount();
    await userEvent.click(within(rowOf('Axis Bluechip')).getByRole('button', { name: 'Add 900101 to watchlist' }));
    expect(screen.queryByText('The fund page')).toBeNull();
    rowOf('Axis Bluechip').focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByText('The fund page')).toBeInTheDocument();
  });
});

describe('the funds table on a phone', () => {
  it('leaves the code out, so the NAV is on the first screen, and keeps the scheme and every figure', async () => {
    setWidth(390);
    await mount();
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).not.toContain('Code');
    expect(headers).toEqual(expect.arrayContaining(['Scheme', 'NAV', 'NAV date', '1D', '3Y a.y.']));
    expect(within(rowOf('Motilal')).getByText('Not available: Needs 3 years of NAV history')).toBeInTheDocument();
  });
});

describe('the funds page when it cannot show the table', () => {
  it('says so, with a retry, when the funds cannot be reached', async () => {
    source.funds.mockRejectedValue(new UnavailableError());
    await mount();
    expect(screen.getByRole('alert')).toHaveTextContent("Can't reach FinAiMine right now. Nothing is shown rather than old numbers.");
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('teaches what is missing when the warehouse has no funds', async () => {
    source.funds.mockResolvedValue({ as_of: null, source: 'test', funds: [] });
    await mount();
    expect(screen.getByText('No funds are in the warehouse yet.')).toBeInTheDocument();
  });
});
