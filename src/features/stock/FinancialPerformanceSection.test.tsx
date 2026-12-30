import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinancialPerformanceResponse } from '../../data/contract';
import { renderApp } from '../../test/harness';
import { FinancialPerformanceSection } from './FinancialPerformanceSection';

const CR = 1e7;

const source = vi.hoisted(() => ({
  me: vi.fn(),
  stockFinancialPerformance: vi.fn(),
}));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const MIXED_DATA: FinancialPerformanceResponse = {
  symbol: 'SWIGGYLIKE',
  source: 'test',
  scope: 'consolidated',
  quarters: [
    {
      period_start: '2025-07-01',
      period_end: '2025-09-30',
      published_at: null,
      revenue: 5000 * CR,
      profit: 200 * CR,
      revenue_change: null,
      revenue_change_pct: null,
      profit_change: null,
      profit_change_pct: null,
      comparison_end: null,
      source: 'NSE',
    },
    {
      period_start: '2025-10-01',
      period_end: '2025-12-31',
      published_at: null,
      revenue: 5500 * CR,
      profit: -400 * CR,
      revenue_change: 500 * CR,
      revenue_change_pct: 10,
      profit_change: -600 * CR,
      profit_change_pct: -300,
      comparison_end: '2025-09-30',
      source: 'NSE',
    },
    {
      period_start: '2026-01-01',
      period_end: '2026-03-31',
      published_at: null,
      revenue: null,
      profit: -600 * CR,
      revenue_change: null,
      revenue_change_pct: null,
      profit_change: -200 * CR,
      profit_change_pct: -50,
      comparison_end: '2025-12-31',
      source: 'NSE',
    },
    {
      period_start: '2026-04-01',
      period_end: '2026-06-30',
      published_at: null,
      revenue: 7000 * CR,
      profit: -250 * CR,
      revenue_change: null,
      revenue_change_pct: null,
      profit_change: 350 * CR,
      profit_change_pct: 58.33,
      comparison_end: '2026-03-31',
      source: 'NSE',
    },
    {
      period_start: '2026-07-01',
      period_end: '2026-09-30',
      published_at: null,
      revenue: 7783 * CR,
      profit: 0,
      revenue_change: 783 * CR,
      revenue_change_pct: 11.19,
      profit_change: 250 * CR,
      profit_change_pct: 100,
      comparison_end: '2026-06-30',
      source: 'NSE',
    },
    {
      period_start: '2025-04-01',
      period_end: '2025-06-30',
      published_at: null,
      revenue: 4200 * CR,
      profit: 120 * CR,
      revenue_change: null,
      revenue_change_pct: null,
      profit_change: null,
      profit_change_pct: null,
      comparison_end: null,
      source: 'NSE',
    },
  ].sort((a, b) => a.period_end.localeCompare(b.period_end)),
  years: [
    {
      period_start: '2024-04-01',
      period_end: '2025-03-31',
      published_at: null,
      revenue: 15000 * CR,
      profit: -1200 * CR,
      revenue_change: null,
      revenue_change_pct: null,
      profit_change: null,
      profit_change_pct: null,
      comparison_end: null,
      source: 'NSE',
    },
    {
      period_start: '2025-04-01',
      period_end: '2026-03-31',
      published_at: null,
      revenue: 22000 * CR,
      profit: -900 * CR,
      revenue_change: 7000 * CR,
      revenue_change_pct: 46.67,
      profit_change: 300 * CR,
      profit_change_pct: 25,
      comparison_end: '2025-03-31',
      source: 'NSE',
    },
  ],
};

beforeEach(() => {
  source.me.mockReset().mockResolvedValue({ username: 'alex', role: 'reader', predictions: true });
  source.stockFinancialPerformance.mockReset().mockResolvedValue(MIXED_DATA);
});

describe('FinancialPerformanceSection', () => {
  it('does not fetch when folded (enabled=false)', async () => {
    await renderApp(<FinancialPerformanceSection symbol="SWIGGYLIKE" enabled={false} />);
    expect(source.stockFinancialPerformance).not.toHaveBeenCalled();
  });

  it('switches Revenue/Profit and Quarterly/Yearly, renders no scope switch, and explains loss changes plainly', async () => {
    const user = userEvent.setup();
    await renderApp(<FinancialPerformanceSection symbol="SWIGGYLIKE" enabled />);

    expect(await screen.findByText('₹7,783 Cr')).toBeInTheDocument();
    expect(screen.getByText('Consolidated')).toBeInTheDocument();
    expect(screen.getByText('Values in ₹ Cr · Source: NSE filings')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: /scope/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Standalone/i })).toBeNull();

    // Missing revenue bar is labelled "Not reported", distinct from a reported zero.
    const chartGroup = screen.getByRole('group', { name: /Revenue by period/ });
    expect(within(chartGroup).getByRole('button', { name: "Mar '26: Not reported" })).toBeInTheDocument();

    // Toggle to Profit and inspect transitions.
    await user.click(screen.getByRole('radio', { name: 'Profit' }));
    expect(screen.getByText('Broke even')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Jun '26/ }));
    expect(screen.getByText('Loss narrowed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Mar '26/ }));
    expect(screen.getByText('Loss widened')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Dec '25/ }));
    expect(screen.getByText('Swung to loss')).toBeInTheDocument();

    // Expand all periods (>5).
    await user.click(screen.getByRole('button', { name: 'Show all 6 periods' }));
    expect(screen.getByRole('button', { name: 'Show latest 5' })).toBeInTheDocument();

    // Switch to Yearly.
    await user.click(screen.getByRole('radio', { name: 'Yearly' }));
    expect(screen.getByText("Profit · FY '26")).toBeInTheDocument();
    expect(screen.getByText('Loss narrowed')).toBeInTheDocument();
  });

  it('labels zero and sign transitions accurately for profit', async () => {
    const user = userEvent.setup();
    source.stockFinancialPerformance.mockResolvedValueOnce({
      symbol: 'TRANSIT',
      source: 'test',
      scope: 'standalone',
      quarters: [
        {
          period_start: '2025-07-01',
          period_end: '2025-09-30',
          published_at: null,
          revenue: 100 * CR,
          profit: -50 * CR,
          revenue_change: null,
          revenue_change_pct: null,
          profit_change: null,
          profit_change_pct: null,
          comparison_end: null,
          source: 'NSE',
        },
        {
          period_start: '2025-10-01',
          period_end: '2025-12-31',
          published_at: null,
          revenue: 110 * CR,
          profit: 40 * CR,
          revenue_change: 10 * CR,
          revenue_change_pct: 10,
          profit_change: 90 * CR,
          profit_change_pct: null,
          comparison_end: '2025-09-30',
          source: 'NSE',
        },
        {
          period_start: '2026-01-01',
          period_end: '2026-03-31',
          published_at: null,
          revenue: 105 * CR,
          profit: 0,
          revenue_change: -5 * CR,
          revenue_change_pct: -4.5,
          profit_change: -40 * CR,
          profit_change_pct: -100,
          comparison_end: '2025-12-31',
          source: 'NSE',
        },
        {
          period_start: '2026-04-01',
          period_end: '2026-06-30',
          published_at: null,
          revenue: 90 * CR,
          profit: -20 * CR,
          revenue_change: -15 * CR,
          revenue_change_pct: -14.3,
          profit_change: -20 * CR,
          profit_change_pct: null,
          comparison_end: '2026-03-31',
          source: 'NSE',
        },
        {
          period_start: '2026-07-01',
          period_end: '2026-09-30',
          published_at: null,
          revenue: 100 * CR,
          profit: 0,
          revenue_change: 10 * CR,
          revenue_change_pct: 11.1,
          profit_change: 20 * CR,
          profit_change_pct: 100,
          comparison_end: '2026-06-30',
          source: 'NSE',
        },
        {
          period_start: '2026-10-01',
          period_end: '2026-12-31',
          published_at: null,
          revenue: 120 * CR,
          profit: 30 * CR,
          revenue_change: 20 * CR,
          revenue_change_pct: 20,
          profit_change: 30 * CR,
          profit_change_pct: null,
          comparison_end: '2026-09-30',
          source: 'NSE',
        },
      ],
      years: [],
    });
    await renderApp(<FinancialPerformanceSection symbol="TRANSIT" enabled />);
    await user.click(await screen.findByRole('radio', { name: 'Profit' }));
    // Zero to positive profit
    expect(screen.getByText('Turned profitable')).toBeInTheDocument();
    // Loss to zero
    await user.click(screen.getByRole('button', { name: /Sep '26/ }));
    expect(screen.getByText('Broke even')).toBeInTheDocument();
    // Zero to loss
    await user.click(screen.getByRole('button', { name: /Jun '26/ }));
    expect(screen.getByText('Swung to loss')).toBeInTheDocument();
    // Positive profit to zero
    await user.click(screen.getByRole('button', { name: /Mar '26/ }));
    expect(screen.getByText('Broke even')).toBeInTheDocument();
    // Negative loss to positive profit
    await user.click(screen.getByRole('button', { name: 'Show all 6 periods' }));
    await user.click(screen.getByRole('button', { name: /Dec '25/ }));
    expect(screen.getByText('Turned profitable')).toBeInTheDocument();
  });

  it('handles empty filings (ETF) and retry on error', async () => {
    source.stockFinancialPerformance.mockResolvedValueOnce({
      symbol: 'NIFTYBEES',
      source: 'test',
      scope: null,
      quarters: [],
      years: [],
    });
    const empty = await renderApp(<FinancialPerformanceSection symbol="NIFTYBEES" enabled />);
    expect(await screen.findByText('No financial results available for this instrument.')).toBeInTheDocument();
    empty.unmount();

    source.stockFinancialPerformance
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce(MIXED_DATA);
    await renderApp(<FinancialPerformanceSection symbol="SWIGGYLIKE" enabled />);
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('₹7,783 Cr')).toBeInTheDocument();
  });
});
