import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShareholdingResponse } from '../../data/contract';
import { renderApp } from '../../test/harness';
import { formatQuarterLabel, ShareholdingSection } from './ShareholdingSection';

const source = vi.hoisted(() => ({
  me: vi.fn(),
  stockShareholding: vi.fn(),
}));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const FULL_DATA: ShareholdingResponse = {
  symbol: 'ETERNAL',
  source: 'sample',
  quarters: [
    {
      quarter_end: '2026-09-30',
      published_at: '2026-10-19T14:20:00+05:30',
      promoters_pct: 0,
      dii_pct: 34.49,
      fii_pct: 8.86,
      public_pct: 56.65,
      mutual_funds_pct: 23.1,
      government_pct: null,
      coverage: 'complete',
      source: 'NSE',
    },
    {
      quarter_end: '2026-06-30',
      published_at: '2026-07-18T15:05:00+05:30',
      promoters_pct: 0,
      dii_pct: 31.4,
      fii_pct: 11.15,
      public_pct: 57.45,
      mutual_funds_pct: 21.0,
      government_pct: null,
      coverage: 'complete',
      source: 'NSE',
    },
    {
      quarter_end: '2026-03-31',
      published_at: '2026-04-20T16:10:00+05:30',
      promoters_pct: 0,
      dii_pct: 29.8,
      fii_pct: 12.6,
      public_pct: 57.6,
      mutual_funds_pct: null,
      government_pct: null,
      coverage: 'complete',
      source: 'NSE',
    },
    {
      quarter_end: '2025-12-31',
      published_at: '2026-01-19T13:45:00+05:30',
      promoters_pct: 0,
      dii_pct: 27.95,
      fii_pct: 14.05,
      public_pct: 58.0,
      mutual_funds_pct: null,
      government_pct: null,
      coverage: 'complete',
      source: 'NSE',
    },
    {
      quarter_end: '2025-09-30',
      published_at: '2025-10-21T14:30:00+05:30',
      promoters_pct: 0,
      dii_pct: 26.2,
      fii_pct: 15.1,
      public_pct: 58.7,
      mutual_funds_pct: null,
      government_pct: null,
      coverage: 'complete',
      source: 'NSE',
    },
    {
      quarter_end: '2025-06-30',
      published_at: '2025-07-17T15:15:00+05:30',
      promoters_pct: 0,
      dii_pct: null,
      fii_pct: null,
      public_pct: null,
      mutual_funds_pct: null,
      government_pct: null,
      coverage: 'partial',
      source: 'NSE',
    },
  ],
};

beforeEach(() => {
  source.me.mockReset().mockResolvedValue({ username: 'alex', role: 'reader', predictions: true });
  source.stockShareholding.mockReset().mockResolvedValue(FULL_DATA);
});

describe('ShareholdingSection', () => {
  it('formats quarter labels compactly', () => {
    expect(formatQuarterLabel('2026-09-30')).toBe("Sep '26");
    expect(formatQuarterLabel('2025-12-31')).toBe("Dec '25");
  });

  it('does not fetch when folded (enabled=false)', async () => {
    await renderApp(<ShareholdingSection symbol="ETERNAL" enabled={false} />);
    expect(source.stockShareholding).not.toHaveBeenCalled();
  });

  it('renders latest five quarters as accessible tabs with keyboard switching, deltas, and clean source note', async () => {
    const user = userEvent.setup();
    await renderApp(<ShareholdingSection symbol="ETERNAL" enabled />);

    const tablist = await screen.findByRole('tablist', { name: 'Shareholding quarters' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(["Sep '25", "Dec '25", "Mar '26", "Jun '26", "Sep '26"]);
    expect(tabs[4]).toHaveAttribute('aria-selected', 'true');

    const latestPanel = screen.getByRole('tabpanel');
    expect(within(latestPanel).getByText('0.00%')).toBeInTheDocument();
    expect(within(latestPanel).getByText('34.49%')).toBeInTheDocument();
    expect(within(latestPanel).getByText('8.86%')).toBeInTheDocument();
    expect(within(latestPanel).getByText('56.65%')).toBeInTheDocument();
    expect(within(latestPanel).getByText('+3.09 pp')).toBeInTheDocument();
    expect(screen.getByText('Source: NSE filings')).toBeInTheDocument();
    expect(screen.queryByText(/2026-10-19/)).toBeNull();

    // Keyboard navigation moves selection to the previous quarter.
    tabs[4].focus();
    await user.keyboard('{ArrowLeft}');
    expect(tabs[3]).toHaveAttribute('aria-selected', 'true');
    expect(within(screen.getByRole('tabpanel')).getByText('31.40%')).toBeInTheDocument();

    // Older quarters disclosure exposes the 6th quarter.
    await user.click(screen.getByRole('button', { name: 'Older quarters (1)' }));
    const olderTable = screen.getByRole('region', { name: 'Older shareholding quarters' });
    expect(within(olderTable).getByText("Jun '25")).toBeInTheDocument();
  });

  it('shows partial filing honestly without manufacturing missing percentages', async () => {
    source.stockShareholding.mockResolvedValueOnce({
      symbol: 'PART',
      source: 'test',
      quarters: [
        {
          quarter_end: '2026-09-30',
          published_at: null,
          promoters_pct: 52.5,
          dii_pct: null,
          fii_pct: null,
          public_pct: null,
          mutual_funds_pct: null,
          government_pct: null,
          coverage: 'partial',
          source: 'NSE',
        },
      ],
    });
    await renderApp(<ShareholdingSection symbol="PART" enabled />);
    expect(await screen.findByText('52.50%')).toBeInTheDocument();
    expect(screen.getByText('Partial filing: some categories are not available for this quarter.')).toBeInTheDocument();
    expect(screen.getAllByText('Not available: Not reported in this filing')).toHaveLength(3);
  });

  it('shows change delta only when the previous row is the immediately preceding quarter', async () => {
    const user = userEvent.setup();
    source.stockShareholding.mockResolvedValueOnce({
      symbol: 'GAPPY',
      source: 'test',
      quarters: [
        {
          quarter_end: '2026-09-30',
          published_at: null,
          promoters_pct: 50,
          dii_pct: 20,
          fii_pct: 10,
          public_pct: 20,
          mutual_funds_pct: null,
          government_pct: null,
          coverage: 'complete',
          source: 'NSE',
        },
        {
          quarter_end: '2026-03-31', // skipped Jun '26
          published_at: null,
          promoters_pct: 45,
          dii_pct: 25,
          fii_pct: 10,
          public_pct: 20,
          mutual_funds_pct: null,
          government_pct: null,
          coverage: 'complete',
          source: 'NSE',
        },
        {
          quarter_end: '2025-12-31', // immediately precedes Mar '26
          published_at: null,
          promoters_pct: 44,
          dii_pct: 26,
          fii_pct: 10,
          public_pct: 20,
          mutual_funds_pct: null,
          government_pct: null,
          coverage: 'complete',
          source: 'NSE',
        },
      ],
    });
    await renderApp(<ShareholdingSection symbol="GAPPY" enabled />);
    const sepPanel = await screen.findByRole('tabpanel');
    expect(within(sepPanel).queryByText(/pp$/)).toBeNull();

    await user.click(screen.getByRole('tab', { name: "Mar '26" }));
    const marPanel = screen.getByRole('tabpanel');
    expect(within(marPanel).getByText('+1.00 pp')).toBeInTheDocument();
  });

  it('handles empty filings (ETF) and recoverable errors', async () => {
    source.stockShareholding.mockResolvedValueOnce({ symbol: 'NIFTYBEES', source: 'test', quarters: [] });
    const empty = await renderApp(<ShareholdingSection symbol="NIFTYBEES" enabled />);
    expect(await screen.findByText('No shareholding filings available for this instrument.')).toBeInTheDocument();
    empty.unmount();

    source.stockShareholding
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(FULL_DATA);
    await renderApp(<ShareholdingSection symbol="ETERNAL" enabled />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    await userEvent.click(retry);
    expect(await screen.findByText('34.49%')).toBeInTheDocument();
  });
});
