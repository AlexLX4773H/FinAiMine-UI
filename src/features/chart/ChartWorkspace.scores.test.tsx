import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Tooltip from '@radix-ui/react-tooltip';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import { CountryProvider } from '../../app/country/CountryContext';
import type { StockScoresResponse } from '../../data/contract';
import { DEFAULTS, type ChartLayout, type IndicatorConfig } from '../../lib/prefs/schema';
import { PrefsContext } from '../../lib/prefs/usePref';
import { makeFake, sessions, type Fake } from '../../test/chartFakes';
import { seededPrefs } from '../../test/seededPrefs';
import { ChartWorkspace } from './ChartWorkspace';
import type { ChartEngine } from './engine';

const mockSource = vi.hoisted(() => ({
  me: vi.fn(async () => ({ username: 'test', role: 'admin', predictions: true, us_access: true })),
  stockScores: vi.fn(),
  stockIntraday: vi.fn(),
}));
vi.mock('../../data/source', () => ({ dataSource: mockSource, dataSourceFor: () => mockSource, useDataSource: () => mockSource }));

const HISTORY = sessions('2025-06-02', 400);

let fakes: Fake[];
let setScoresMock: ReturnType<typeof vi.fn<(scores: StockScoresResponse | null) => void>>;

const factory = vi.fn((_element: HTMLElement): ChartEngine => {
  const fake = makeFake();
  setScoresMock = vi.fn<(scores: StockScoresResponse | null) => void>();
  fake.engine.setScores = setScoresMock;
  fakes.push(fake);
  return fake.engine;
});

beforeEach(() => {
  fakes = [];
  factory.mockClear();
  mockSource.stockScores.mockReset();
  mockSource.stockIntraday.mockReset();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => vi.unstubAllGlobals());

function mount(initial?: Partial<ChartLayout>, scoresResponse?: StockScoresResponse) {
  mockSource.stockScores.mockResolvedValue(
    scoresResponse ?? {
      symbol: 'RELIANCE',
      source: 'gold_piotroski_scores,gold_magic_formula_ranks',
      piotroski: [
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
        points: [{ date: '2026-12-31', rank: 12, ranked: 48, earnings_yield_pct: 6.1, return_on_capital_pct: 34.0 }],
      },
    },
  );
  const prefs = seededPrefs(initial);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PrefsContext.Provider value={prefs.controller}>
        <Tooltip.Provider delayDuration={0}>
          <MemoryRouter>
            <CountryProvider>
              <ChartWorkspace symbol="RELIANCE" bars={HISTORY} createEngine={factory} />
            </CountryProvider>
          </MemoryRouter>
        </Tooltip.Provider>
      </PrefsContext.Provider>
    </QueryClientProvider>,
  );
  return { prefs, client };
}

const ind = (over: Partial<IndicatorConfig>): IndicatorConfig => ({
  id: 'x',
  kind: 'piotroski',
  params: [],
  color: null,
  width: 1,
  visible: true,
  pane: 'own',
  ...over,
});

describe('scores indicators in ChartWorkspace', () => {
  it('fetches scores only when Piotroski or Magic Formula is on the chart, and never resets bars or range', async () => {
    mount({ indicators: [] });
    expect(mockSource.stockScores).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    expect(screen.getByRole('group', { name: 'Fundamentals' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: /Piotroski F-score/ }));

    await waitFor(() => expect(mockSource.stockScores).toHaveBeenCalledWith('RELIANCE'));
    await waitFor(() => expect(setScoresMock).toHaveBeenCalledWith(expect.objectContaining({ symbol: 'RELIANCE' })));
    // Bars and range were sent once on mount; scores arrival did not resend them.
    expect(fakes[0].engine.setBars).toHaveBeenCalledTimes(1);
    expect(fakes[0].engine.setRange).toHaveBeenCalledTimes(1);
  });

  it('shows the exact legend wording for scored years, Magic Formula, and Golden Cross', async () => {
    mount({
      indicators: [
        ind({ id: 'piotroski', kind: 'piotroski' }),
        ind({ id: 'magic_formula', kind: 'magic_formula' }),
        ind({ id: 'golden_cross', kind: 'golden_cross', params: [50, 200], pane: 'price' }),
      ],
    });
    await waitFor(() => expect(setScoresMock).toHaveBeenCalledWith(expect.objectContaining({ symbol: 'RELIANCE' })));

    act(() =>
      fakes[0].readouts[0]({
        piotroski: [
          { key: 'score', title: 'F-score', type: 'line', value: 7 },
          { key: 'periodEnd', title: 'periodEnd', type: 'extra', value: Date.UTC(2026, 2, 31) },
        ],
        magic_formula: [
          { key: 'percentile', title: 'Magic Formula', type: 'line', value: 76.6 },
          { key: 'rank', title: 'rank', type: 'extra', value: 12 },
          { key: 'ranked', title: 'ranked', type: 'extra', value: 48 },
          { key: 'earningsYield', title: 'earningsYield', type: 'extra', value: 6.1 },
          { key: 'returnOnCapital', title: 'returnOnCapital', type: 'extra', value: 34.0 },
        ],
        golden_cross: [
          { key: 'fast', title: 'Fast', type: 'line', value: 1250 },
          { key: 'slow', title: 'Slow', type: 'line', value: 1200 },
          { key: 'cross', title: 'cross', type: 'extra', value: 1 },
          { key: 'lastCross', title: 'lastCross', type: 'extra', value: 1 },
          { key: 'lastCrossTimestamp', title: 'lastCrossTimestamp', type: 'extra', value: Date.UTC(2026, 10, 12) },
        ],
      }),
    );

    expect(screen.getByRole('group', { name: 'Piotroski F-score' })).toHaveTextContent('7 of 9 · year to Mar 2026');
    expect(screen.getByRole('group', { name: 'Magic Formula' })).toHaveTextContent(
      'rank 12 of 48 · earnings yield 6.1% · return on capital 34.0%',
    );
    expect(within(screen.getByRole('group', { name: 'Golden Cross 50, 200' })).getByText('Golden cross 12 Nov 2026')).toBeInTheDocument();
  });

  it('keeps the pane and explains why when a stock has no Piotroski score or Magic Formula rank', async () => {
    mount(
      {
        indicators: [
          ind({ id: 'piotroski', kind: 'piotroski' }),
          ind({ id: 'magic_formula', kind: 'magic_formula' }),
        ],
      },
      {
        symbol: 'HDFCBANK',
        source: 'sample',
        piotroski: [
          {
            period_end: '2026-03-31',
            known_from: '2026-05-20',
            known_from_estimated: false,
            score: null,
            checks: {
              profit: true,
              cash_flow: true,
              roa_up: true,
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
      },
    );

    expect(
      await within(screen.getByRole('group', { name: 'Piotroski F-score' })).findByText(
        'Not scored: some figures it needs are missing, as they are for most banks and insurers',
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Magic Formula' })).getByText(
        'Not ranked: financial and utility companies are left out',
      ),
    ).toBeInTheDocument();
  });

  it('says "No annual figures yet" when scores are empty', async () => {
    mount(
      {
        ...DEFAULTS.layouts.default,
        indicators: [
          ind({ id: 'piotroski', kind: 'piotroski' }),
          ind({ id: 'magic_formula', kind: 'magic_formula' }),
        ],
      },
      { symbol: 'NEWCO', source: 'sample', piotroski: [], magic: { reason: 'no_data', points: [] } },
    );

    expect(await within(screen.getByRole('group', { name: 'Piotroski F-score' })).findByText('No annual figures yet')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Magic Formula' })).getByText('No annual figures yet')).toBeInTheDocument();
  });
});
