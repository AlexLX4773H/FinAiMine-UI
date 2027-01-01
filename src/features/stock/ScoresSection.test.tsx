import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StockScoresResponse } from '../../data/contract';
import { NotFoundError, UnavailableError } from '../../data/errors';
import { renderApp } from '../../test/harness';
import { seededPrefs } from '../../test/seededPrefs';
import { detail } from '../../test/stockFixtures';
import { DetailsTab } from './DetailsTab';
import { ScoresSection } from './ScoresSection';

const source = vi.hoisted(() => ({
  me: vi.fn(),
  stockShareholding: vi.fn(),
  stockFinancialPerformance: vi.fn(),
  stockScores: vi.fn(),
}));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const FULL_SCORES: StockScoresResponse = {
  symbol: 'RELIANCE',
  source: 'gold_piotroski_scores,gold_magic_formula_ranks',
  piotroski: [
    {
      period_end: '2025-03-31',
      known_from: '2025-05-30',
      known_from_estimated: true,
      score: 5,
      checks: {
        profit: true,
        cash_flow: true,
        roa_up: false,
        cash_over_profit: true,
        debt_down: false,
        liquidity_up: true,
        no_new_shares: true,
        margin_up: false,
        turnover_up: false,
      },
    },
    {
      period_end: '2026-03-31',
      known_from: '2026-05-20',
      known_from_estimated: false,
      score: 7,
      checks: {
        profit: true,
        cash_flow: true,
        roa_up: false,
        cash_over_profit: true,
        debt_down: true,
        liquidity_up: true,
        no_new_shares: false,
        margin_up: true,
        turnover_up: true,
      },
    },
  ],
  magic: {
    reason: null,
    points: [
      { date: '2026-11-30', rank: 14, ranked: 48, earnings_yield_pct: 5.8, return_on_capital_pct: 32.1 },
      { date: '2026-12-09', rank: 12, ranked: 48, earnings_yield_pct: 6.1, return_on_capital_pct: 34.0 },
    ],
  },
};

beforeEach(() => {
  source.me.mockReset().mockResolvedValue({ username: 'reader1', role: 'reader', predictions: true });
  source.stockShareholding.mockReset().mockResolvedValue({ symbol: 'RELIANCE', source: 'test', quarters: [] });
  source.stockFinancialPerformance.mockReset().mockResolvedValue({
    symbol: 'RELIANCE',
    source: 'test',
    scope: null,
    quarters: [],
    years: [],
  });
  source.stockScores.mockReset().mockResolvedValue(FULL_SCORES);
});

async function mount(ui: React.ReactElement) {
  return renderApp(ui, { controller: seededPrefs().controller });
}

describe('ScoresSection', () => {
  it('shows Piotroski score, year, known-from date, all nine checks with icon and text, and Magic Formula figures', async () => {
    await mount(<ScoresSection detail={detail()} enabled />);

    const piotroski = await screen.findByRole('group', { name: 'Piotroski F-score' });
    expect(within(piotroski).getByText('7 of 9')).toBeInTheDocument();
    expect(within(piotroski).getByText(/Year to Mar 2026/)).toBeInTheDocument();
    expect(within(piotroski).getByText(/Known from 20 May 2026/)).toBeInTheDocument();
    expect(within(piotroski).getByRole('button', { name: 'Piotroski F-score' })).toBeInTheDocument();

    const list = within(piotroski).getByRole('list', { name: 'Piotroski checks' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(9);
    expect(items[0]).toHaveTextContent('Positive net profit');
    expect(items[0]).toHaveTextContent('Passed');
    expect(items[0].querySelector('svg')).not.toBeNull();
    expect(items[2]).toHaveTextContent('Return on assets rose');
    expect(items[2]).toHaveTextContent('Not passed');
    expect(items[2].querySelector('svg')).not.toBeNull();
    expect(items[6]).toHaveTextContent('No new shares issued');
    expect(items[6]).toHaveTextContent('Not passed');

    const magic = screen.getByRole('group', { name: 'Magic Formula' });
    expect(within(magic).getByRole('button', { name: 'Magic Formula' })).toBeInTheDocument();
    expect(within(magic).getByText('Rank 12 of 48')).toBeInTheDocument();
    expect(within(magic).getByText('6.1%')).toBeInTheDocument();
    expect(within(magic).getByText('34.0%')).toBeInTheDocument();
    expect(within(magic).getByText('9 Dec 2026')).toBeInTheDocument();
  });

  it('marks estimated known_from dates plainly', async () => {
    source.stockScores.mockResolvedValue({
      ...FULL_SCORES,
      piotroski: [FULL_SCORES.piotroski[0]],
    });
    await mount(<ScoresSection detail={detail()} enabled />);
    expect(await screen.findByText(/Known from 30 May 2025 \(estimated\)/)).toBeInTheDocument();
  });

  it('uses the shared Task 3 copy for banks/insurers and excluded Magic Formula sectors, and marks null checks Not known', async () => {
    source.stockScores.mockResolvedValue({
      symbol: 'HDFCBANK',
      source: 'gold_piotroski_scores,gold_magic_formula_ranks',
      piotroski: [
        {
          period_end: '2026-03-31',
          known_from: '2026-05-20',
          known_from_estimated: false,
          score: null,
          checks: {
            profit: true,
            cash_flow: true,
            roa_up: false,
            cash_over_profit: true,
            debt_down: null,
            liquidity_up: null,
            no_new_shares: true,
            margin_up: null,
            turnover_up: null,
          },
        },
      ],
      magic: { reason: 'sector', points: [] },
    });
    await mount(
      <ScoresSection
        detail={detail({
          symbol: 'HDFCBANK',
          name: 'HDFC Bank',
          fundamentals: { ...detail().fundamentals!, sector: 'Financial Services', industry: 'Private Sector Bank' },
        })}
        enabled
      />,
    );
    expect(await screen.findByText('Not scored: some figures it needs are missing, as they are for most banks and insurers')).toBeInTheDocument();
    expect(screen.getByText('Not ranked: financial and utility companies are left out')).toBeInTheDocument();
    expect(screen.getAllByText('Not known')).toHaveLength(4);
  });

  it('shows "No annual figures yet" when both Piotroski and Magic Formula have no data', async () => {
    source.stockScores.mockResolvedValue({
      symbol: 'NEWCO',
      source: 'gold_piotroski_scores,gold_magic_formula_ranks',
      piotroski: [],
      magic: { reason: 'no_data', points: [] },
    });
    await mount(<ScoresSection detail={detail({ symbol: 'NEWCO', name: 'New Co' })} enabled />);
    expect(await screen.findAllByText('No annual figures yet')).toHaveLength(2);
  });

  it('hides the Scores section completely on DetailsTab for ETFs without calling stockScores', async () => {
    await mount(
      <DetailsTab
        detail={detail({ symbol: 'NIFTYBEES', name: 'Nippon India ETF Nifty BeES' })}
        bars={[]}
        nifty={{ status: 'success', bars: [] }}
        range={null}
      />,
    );
    expect(screen.queryByRole('region', { name: 'Scores' })).toBeNull();
    expect(source.stockScores).not.toHaveBeenCalled();
  });

  it('hides the Scores section for a fund that is not named as one: no scores and no earnings of its own', async () => {
    source.stockScores.mockResolvedValue({ symbol: 'GOLDBEES', source: 'x', piotroski: [], magic: { reason: 'no_data', points: [] } });
    await mount(
      <DetailsTab
        detail={detail({ symbol: 'GOLDBEES', name: 'NIPINDETFGOLDBEES', fundamentals: { ...detail().fundamentals!, eps: null } })}
        bars={[]}
        nifty={{ status: 'success', bars: [] }}
        range={null}
      />,
    );
    await vi.waitFor(() => expect(screen.queryByRole('region', { name: 'Scores' })).toBeNull());
  });

  it('leaves out a year whose results are not out yet on the session shown', async () => {
    await mount(<ScoresSection detail={detail({ as_of: '2026-05-19' })} enabled />);
    expect(await screen.findByText('5 of 9')).toBeInTheDocument();
  });

  it('says figures are missing, and keeps the last rank, for a stock that was ranked before', async () => {
    source.stockScores.mockResolvedValue({ ...FULL_SCORES, magic: { ...FULL_SCORES.magic, reason: 'no_data' } });
    await mount(<ScoresSection detail={detail()} enabled />);
    expect(await screen.findByText('Not ranked: some figures it needs are missing or out of date')).toBeInTheDocument();
    expect(screen.getByText('Last ranked on 9 Dec 2026: rank 12 of 48')).toBeInTheDocument();
  });

  it('hides the Scores section completely on DetailsTab when the server returns 404', async () => {
    source.stockScores.mockRejectedValue(new UnavailableError(undefined, 404));
    await mount(
      <DetailsTab detail={detail()} bars={[]} nifty={{ status: 'success', bars: [] }} range={null} />,
    );
    await vi.waitFor(() => expect(source.stockScores).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: 'Scores' })).toBeNull();
  });

  it('hides the Scores section completely on DetailsTab when stockScores returns NotFoundError', async () => {
    source.stockScores.mockRejectedValue(new NotFoundError("FinAiMine doesn't track RELIANCE."));
    await mount(
      <DetailsTab detail={detail()} bars={[]} nifty={{ status: 'success', bars: [] }} range={null} />,
    );
    await vi.waitFor(() => expect(source.stockScores).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: 'Scores' })).toBeNull();
  });
});
