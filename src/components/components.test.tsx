import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderApp } from '../test/harness';
import { Change } from './Change';
import changeStyles from './Change.module.css';
import { DataTable, type Column, type SortState } from './DataTable';
import tableStyles from './DataTable.module.css';
import { EmptyState } from './EmptyState';
import { Missing } from './Missing';
import { PanelError } from './PanelError';
import { Segmented } from './Segmented';
import { Skeleton } from './Skeleton';
import { Sparkline } from './Sparkline';
import { Star } from './Star';
import { ToggleChip } from './ToggleChip';

const MINUS = '\u2212';
const DASH = '—';

describe('Change', () => {
  it('renders signed percent with glyph and up colour class', () => {
    render(<Change value={1.24} pct glyph />);
    const el = screen.getByText('+1.24%').closest('[data-direction]');
    expect(el).toHaveAttribute('data-direction', 'up');
    expect(el).toHaveClass(changeStyles.up);
    expect(el).toHaveTextContent('▲');
  });

  it('renders a loss with a true minus, the down glyph and the down class', () => {
    render(<Change value={-0.81} pct glyph />);
    const el = screen.getByText(`${MINUS}0.81%`).closest('[data-direction]');
    expect(el).toHaveClass(changeStyles.down);
    expect(el).toHaveTextContent('▼');
  });

  it('adds a glyph only when asked', () => {
    render(<Change value={1.24} pct />);
    const el = screen.getByText('+1.24%').closest('[data-direction]');
    expect(el).not.toHaveTextContent('▲');
  });

  it('keeps the glyph out of what a screen reader reads, because the sign says it already', () => {
    render(<Change value={1.24} pct glyph />);
    const glyph = screen.getByText('▲');
    expect(glyph).toHaveAttribute('aria-hidden', 'true');
  });

  it('treats zero as neutral, with no sign and no glyph', () => {
    render(<Change value={0} pct glyph />);
    const el = screen.getByText('0.00%').closest('[data-direction]');
    expect(el).toHaveAttribute('data-direction', 'flat');
    expect(el).toHaveClass(changeStyles.flat);
    expect(el).not.toHaveTextContent(/[▲▼]/);
  });

  it('treats a figure that rounds to zero as zero', () => {
    render(<Change value={-0.004} pct glyph />);
    expect(screen.getByText('0.00%').closest('[data-direction]')).toHaveAttribute('data-direction', 'flat');
  });

  it('shows points for pts and a plain signed figure otherwise', () => {
    render(
      <>
        <Change value={0.82} pts />
        <Change value={-12.5} />
      </>,
    );
    expect(screen.getByText('+0.82 pts')).toBeInTheDocument();
    expect(screen.getByText(`${MINUS}12.50`)).toBeInTheDocument();
  });

  it('renders — for null', () => {
    render(<Change value={null} pct glyph />);
    expect(screen.getByText(DASH)).toBeInTheDocument();
    expect(screen.getByText('Not available')).toBeInTheDocument();
    expect(screen.queryByText(/[▲▼]/)).not.toBeInTheDocument();
  });

  it('gives the reason when it knows one', async () => {
    await renderApp(<Change value={null} pct missingReason="Not enough history for 3 years" />);
    expect(screen.getByText('Not available: Not enough history for 3 years')).toBeInTheDocument();
  });
});

describe('Missing', () => {
  it('shows a dash and tells a screen reader why', async () => {
    await renderApp(<Missing reason="Not in the warehouse yet" />);
    expect(screen.getByText(DASH)).toBeInTheDocument();
    expect(screen.getByText('Not available: Not in the warehouse yet')).toBeInTheDocument();
  });

  it('shows the reason in a tooltip on hover', async () => {
    await renderApp(<Missing reason="Not in the warehouse yet" />);
    await userEvent.hover(screen.getByText(DASH));
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent('Not in the warehouse yet');
  });

  it('shows the reason in a tooltip on keyboard focus', async () => {
    await renderApp(<Missing reason="Not in the warehouse yet" />);
    await userEvent.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Not in the warehouse yet');
  });

  it('is plain, and not a tab stop, when there is no reason to give', async () => {
    render(<Missing />);
    expect(screen.getByText(DASH)).toBeInTheDocument();
    expect(screen.getByText('Not available')).toBeInTheDocument();
    await userEvent.tab();
    expect(document.body).toHaveFocus();
  });
});

describe('Sparkline', () => {
  const stock = [100, 110, 120];
  const nifty = [200, 202, 204];

  it('omits nifty line under 96px', () => {
    const { container } = render(<Sparkline values={stock} niftyValues={nifty} width={95} height={20} />);
    expect(container.querySelector('path[data-series="stock"]')).toBeInTheDocument();
    expect(container.querySelector('path[data-series="nifty"]')).not.toBeInTheDocument();
  });

  it('draws the nifty line from 96px up', () => {
    const { container } = render(<Sparkline values={stock} niftyValues={nifty} width={96} height={20} />);
    expect(container.querySelector('path[data-series="nifty"]')).toBeInTheDocument();
  });

  it('is decorative: hidden from assistive technology and not focusable', () => {
    const { container } = render(<Sparkline values={stock} width={96} height={20} />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('focusable', 'false');
  });

  it('keeps the stroke width constant when scaled', () => {
    const { container } = render(<Sparkline values={stock} niftyValues={nifty} width={120} height={20} />);
    const gold = container.querySelector('path[data-series="stock"]');
    const silver = container.querySelector('path[data-series="nifty"]');
    expect(gold).toHaveAttribute('vector-effect', 'non-scaling-stroke');
    expect(silver).toHaveAttribute('vector-effect', 'non-scaling-stroke');
    expect(gold).toHaveAttribute('stroke-width', '1.5');
    expect(silver).toHaveAttribute('stroke-width', '1');
  });

  it('rebases the series to its first value, so a flat series sits in the middle', () => {
    const { container } = render(<Sparkline values={[100, 100, 100]} width={100} height={20} />);
    expect(container.querySelector('path[data-series="stock"]')).toHaveAttribute('d', 'M0 10L50 10L100 10');
  });

  it('breaks the line at a null instead of dropping to zero', () => {
    const { container } = render(<Sparkline values={[100, 150, null, 200]} width={100} height={20} />);
    // Rebased to 1, 1.5, -, 2 over a 16px plot inset by 2px. The last point is alone, so it is drawn as a dot.
    expect(container.querySelector('path[data-series="stock"]')).toHaveAttribute(
      'd',
      'M0 18L33.33 10M100 2L100 2',
    );
  });

  it('rebases to the first non-null value', () => {
    const { container } = render(<Sparkline values={[null, 10, 20]} width={100} height={20} />);
    expect(container.querySelector('path[data-series="stock"]')).toHaveAttribute('d', 'M50 18L100 2');
  });

  it('starts both series at the same height when they start at different levels', () => {
    const { container } = render(
      <Sparkline values={[50, 55]} niftyValues={[20000, 20200]} width={100} height={20} />,
    );
    const start = (series: string) =>
      container.querySelector(`path[data-series="${series}"]`)?.getAttribute('d')?.split('L')[0];
    expect(start('stock')).toBe('M0 18');
    expect(start('nifty')).toBe('M0 18');
  });

  it('renders an empty, hidden svg when every value is null', () => {
    const { container } = render(<Sparkline values={[null, null, null]} niftyValues={[1, 2, 3]} width={120} height={20} />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg?.querySelector('path')).not.toBeInTheDocument();
  });

  it('renders an empty svg for no values', () => {
    const { container } = render(<Sparkline values={[]} width={120} height={20} />);
    expect(container.querySelector('svg')?.querySelector('path')).not.toBeInTheDocument();
  });

  it('draws no nifty line when its values are all null', () => {
    const { container } = render(<Sparkline values={stock} niftyValues={[null, null, null]} width={120} height={20} />);
    expect(container.querySelector('path[data-series="nifty"]')).not.toBeInTheDocument();
    expect(container.querySelector('path[data-series="stock"]')).toBeInTheDocument();
  });
});

interface Row {
  symbol: string;
  name: string;
  price: number | null;
}

const ROWS: Row[] = [
  { symbol: 'AAA', name: 'Alpha', price: 20 },
  { symbol: 'BBB', name: 'Bravo', price: null },
  { symbol: 'CCC', name: 'Charlie', price: 5 },
  { symbol: 'DDD', name: 'Delta', price: 20 },
  { symbol: 'EEE', name: 'echo', price: null },
];

const COLUMNS: Column<Row>[] = [
  { id: 'symbol', header: 'Symbol', cell: (r) => r.symbol },
  { id: 'name', header: 'Name', cell: (r) => r.name, sortValue: (r) => r.name },
  { id: 'price', header: 'Price', align: 'right', cell: (r) => (r.price == null ? DASH : String(r.price)), sortValue: (r) => r.price },
];

function symbolsInOrder(): string[] {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[0].textContent ?? '');
}

/** The table with sort held in state, as a page would hold it in its prefs. */
function SortableTable({ onSortChange }: { onSortChange?: (s: SortState) => void }) {
  const [sort, setSort] = useState<SortState | null>(null);
  return (
    <DataTable
      label="Test table"
      columns={COLUMNS}
      rows={ROWS}
      getKey={(r) => r.symbol}
      sort={sort}
      onSortChange={(next) => {
        onSortChange?.(next);
        setSort(next);
      }}
    />
  );
}

describe('DataTable', () => {
  it('uses native table semantics and names the table', () => {
    render(<SortableTable />);
    expect(screen.getByRole('table', { name: 'Test table' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
    expect(screen.getAllByRole('row')).toHaveLength(ROWS.length + 1);
  });

  it('headers expose aria-sort', async () => {
    render(<SortableTable />);
    const header = (name: string) => screen.getByRole('columnheader', { name });
    // Sortable columns say so even when unsorted; a column that cannot sort carries no aria-sort.
    expect(header('Name')).toHaveAttribute('aria-sort', 'none');
    expect(header('Price')).toHaveAttribute('aria-sort', 'none');
    expect(header('Symbol')).not.toHaveAttribute('aria-sort');

    await userEvent.click(within(header('Name')).getByRole('button'));
    expect(header('Name')).toHaveAttribute('aria-sort', 'ascending');
    expect(header('Price')).toHaveAttribute('aria-sort', 'none');

    await userEvent.click(within(header('Price')).getByRole('button'));
    expect(header('Price')).toHaveAttribute('aria-sort', 'descending');
    expect(header('Name')).toHaveAttribute('aria-sort', 'none');
  });

  it('puts a button only in sortable headers', () => {
    render(<SortableTable />);
    expect(within(screen.getByRole('columnheader', { name: 'Symbol' })).queryByRole('button')).not.toBeInTheDocument();
    expect(within(screen.getByRole('columnheader', { name: 'Name' })).getByRole('button')).toBeInTheDocument();
  });

  it('sorts a numeric column descending first, then flips', async () => {
    const onSortChange = vi.fn();
    render(<SortableTable onSortChange={onSortChange} />);
    const price = within(screen.getByRole('columnheader', { name: 'Price' })).getByRole('button');
    await userEvent.click(price);
    expect(onSortChange).toHaveBeenLastCalledWith({ id: 'price', dir: 'desc' });
    await userEvent.click(price);
    expect(onSortChange).toHaveBeenLastCalledWith({ id: 'price', dir: 'asc' });
  });

  it('sorts a text column ascending first, then flips', async () => {
    const onSortChange = vi.fn();
    render(<SortableTable onSortChange={onSortChange} />);
    const name = within(screen.getByRole('columnheader', { name: 'Name' })).getByRole('button');
    await userEvent.click(name);
    expect(onSortChange).toHaveBeenLastCalledWith({ id: 'name', dir: 'asc' });
    expect(symbolsInOrder()).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
    await userEvent.click(name);
    expect(onSortChange).toHaveBeenLastCalledWith({ id: 'name', dir: 'desc' });
    expect(symbolsInOrder()).toEqual(['EEE', 'DDD', 'CCC', 'BBB', 'AAA']);
  });

  it('starts a different column in its own first direction', async () => {
    const onSortChange = vi.fn();
    render(<SortableTable onSortChange={onSortChange} />);
    await userEvent.click(within(screen.getByRole('columnheader', { name: 'Price' })).getByRole('button'));
    await userEvent.click(within(screen.getByRole('columnheader', { name: 'Name' })).getByRole('button'));
    expect(onSortChange).toHaveBeenLastCalledWith({ id: 'name', dir: 'asc' });
  });

  it('sorts nulls last ascending and descending, with ties in their original order', async () => {
    render(<SortableTable />);
    const price = within(screen.getByRole('columnheader', { name: 'Price' })).getByRole('button');
    await userEvent.click(price); // descending
    expect(symbolsInOrder()).toEqual(['AAA', 'DDD', 'CCC', 'BBB', 'EEE']);
    await userEvent.click(price); // ascending
    expect(symbolsInOrder()).toEqual(['CCC', 'AAA', 'DDD', 'BBB', 'EEE']);
  });

  it('leaves the rows in the order given when no sort is set', () => {
    render(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} />);
    expect(symbolsInOrder()).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
  });

  it('does not reorder the rows array it was given', async () => {
    const rows = [...ROWS];
    render(<DataTable label="t" columns={COLUMNS} rows={rows} getKey={(r) => r.symbol} sort={{ id: 'price', dir: 'asc' }} onSortChange={() => undefined} />);
    expect(rows.map((r) => r.symbol)).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
  });

  it('is controlled: it shows the sort it is given and does not sort by itself', async () => {
    const onSortChange = vi.fn();
    render(
      <DataTable
        label="t"
        columns={COLUMNS}
        rows={ROWS}
        getKey={(r) => r.symbol}
        sort={{ id: 'price', dir: 'asc' }}
        onSortChange={onSortChange}
      />,
    );
    expect(screen.getByRole('columnheader', { name: 'Price' })).toHaveAttribute('aria-sort', 'ascending');
    await userEvent.click(within(screen.getByRole('columnheader', { name: 'Name' })).getByRole('button'));
    expect(onSortChange).toHaveBeenCalledWith({ id: 'name', dir: 'asc' });
    expect(symbolsInOrder()).toEqual(['CCC', 'AAA', 'DDD', 'BBB', 'EEE']);
  });

  it('truncates long text and exposes it', () => {
    const long = 'Reliance Industries Limited and its many subsidiaries';
    render(
      <DataTable
        label="t"
        columns={[{ id: 'name', header: 'Name', width: '120px', cell: (r: { name: string }) => r.name }]}
        rows={[{ name: long }]}
        getKey={(r) => r.name}
      />,
    );
    const text = screen.getByText(long);
    expect(text).toHaveAttribute('title', long);
    expect(text).toHaveClass(tableStyles.ellipsis);
    const style = getComputedStyle(text);
    expect(style.textOverflow).toBe('ellipsis');
    expect(style.overflow).toBe('hidden');
    expect(style.whiteSpace).toBe('nowrap');
  });

  it('does not put a title on figures or other elements', () => {
    render(<DataTable label="t" columns={COLUMNS} rows={ROWS.slice(0, 1)} getKey={(r) => r.symbol} />);
    expect(screen.getByText('20')).not.toHaveAttribute('title');
  });

  it('right-aligns figures with tabular numerals and sticks the header', () => {
    render(<DataTable label="t" columns={COLUMNS} rows={ROWS.slice(0, 1)} getKey={(r) => r.symbol} />);
    expect(screen.getByRole('columnheader', { name: 'Price' })).toHaveClass(tableStyles.right);
    expect(screen.getByText('20').closest('td')).toHaveClass(tableStyles.right);
    const cell = getComputedStyle(screen.getByText('20').closest('td') as Element);
    expect(cell.textAlign).toBe('right');
    expect(cell.fontVariantNumeric).toBe('tabular-nums');
    const head = getComputedStyle(screen.getByRole('columnheader', { name: 'Price' }));
    expect(head.textAlign).toBe('right');
    expect(head.position).toBe('sticky');
    expect(head.top).toBe('0px');
  });

  describe('row activation', () => {
    it('activates row on Enter', async () => {
      const onRowActivate = vi.fn();
      render(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} onRowActivate={onRowActivate} />);
      const row = screen.getAllByRole('row')[2];
      row.focus();
      expect(row).toHaveFocus();
      await userEvent.keyboard('{Enter}');
      expect(onRowActivate).toHaveBeenCalledTimes(1);
      expect(onRowActivate).toHaveBeenCalledWith(ROWS[1]);
    });

    it('activates on click', async () => {
      const onRowActivate = vi.fn();
      render(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} onRowActivate={onRowActivate} />);
      await userEvent.click(screen.getByText('Charlie'));
      expect(onRowActivate).toHaveBeenCalledWith(ROWS[2]);
    });

    it('activates the row as sorted, not as given', async () => {
      const onRowActivate = vi.fn();
      render(
        <DataTable
          label="t"
          columns={COLUMNS}
          rows={ROWS}
          getKey={(r) => r.symbol}
          sort={{ id: 'price', dir: 'asc' }}
          onSortChange={() => undefined}
          onRowActivate={onRowActivate}
        />,
      );
      await userEvent.click(screen.getAllByRole('row')[1]);
      expect(onRowActivate).toHaveBeenCalledWith(ROWS[2]);
    });

    it('does not activate when the click starts on an inner button', async () => {
      const onRowActivate = vi.fn();
      const onInner = vi.fn();
      const columns: Column<Row>[] = [
        ...COLUMNS,
        { id: 'act', header: 'Act', cell: (r) => <button type="button" onClick={() => onInner(r.symbol)}>Star {r.symbol}</button> },
      ];
      render(<DataTable label="t" columns={columns} rows={ROWS} getKey={(r) => r.symbol} onRowActivate={onRowActivate} />);
      await userEvent.click(screen.getByRole('button', { name: 'Star AAA' }));
      expect(onInner).toHaveBeenCalledWith('AAA');
      expect(onRowActivate).not.toHaveBeenCalled();
    });

    it('does not activate when the click starts on an inner link', async () => {
      const onRowActivate = vi.fn();
      const columns: Column<Row>[] = [
        { id: 'link', header: 'Link', cell: (r) => <a href={`#${r.symbol}`}>Open {r.symbol}</a> },
      ];
      render(<DataTable label="t" columns={columns} rows={ROWS} getKey={(r) => r.symbol} onRowActivate={onRowActivate} />);
      await userEvent.click(screen.getByRole('link', { name: 'Open AAA' }));
      expect(onRowActivate).not.toHaveBeenCalled();
    });

    it('does not activate the row when Enter is pressed on an inner button', async () => {
      const onRowActivate = vi.fn();
      const onInner = vi.fn();
      const columns: Column<Row>[] = [
        { id: 'act', header: 'Act', cell: (r) => <button type="button" onClick={() => onInner(r.symbol)}>Do {r.symbol}</button> },
      ];
      render(<DataTable label="t" columns={columns} rows={ROWS} getKey={(r) => r.symbol} onRowActivate={onRowActivate} />);
      screen.getByRole('button', { name: 'Do AAA' }).focus();
      await userEvent.keyboard('{Enter}');
      expect(onInner).toHaveBeenCalledTimes(1);
      expect(onRowActivate).not.toHaveBeenCalled();
    });

    it('makes rows focusable only when they can be activated', () => {
      const { rerender } = render(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} />);
      for (const row of screen.getAllByRole('row').slice(1)) expect(row).not.toHaveAttribute('tabindex');
      rerender(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} onRowActivate={() => undefined} />);
      for (const row of screen.getAllByRole('row').slice(1)) expect(row).toHaveAttribute('tabindex', '0');
      // The header row is not a target.
      expect(screen.getAllByRole('row')[0]).not.toHaveAttribute('tabindex');
    });

    it('does nothing on click or Enter when no handler is given', async () => {
      render(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} />);
      await userEvent.click(screen.getByText('Charlie'));
      await userEvent.keyboard('{Enter}');
      expect(screen.getAllByRole('row')).toHaveLength(ROWS.length + 1);
    });
  });

  it('shows skeleton rows in the real columns while loading, and says it is busy', () => {
    render(<DataTable label="t" columns={COLUMNS} rows={[]} getKey={(r) => r.symbol} loading loadingRows={4} />);
    expect(screen.getByRole('table', { name: 't' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getAllByRole('row')).toHaveLength(5);
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
  });
});

describe('PanelError', () => {
  it('shows fixed copy and a retry when there is no cached data', async () => {
    const onRetry = vi.fn();
    render(<PanelError error={new Error('socket hang up at 10.0.0.7:8000')} onRetry={onRetry} />);
    expect(
      screen.getByText("Can't reach FinAiMine right now. Nothing is shown rather than old numbers."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('never renders the error message', () => {
    render(<PanelError error={new Error('socket hang up at 10.0.0.7:8000')} onRetry={() => undefined} />);
    expect(screen.queryByText(/socket hang up/)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('10.0.0.7');
  });

  it('keeps cached data and shows last-load time', async () => {
    const onRetry = vi.fn();
    // 12:32 UTC is 18:02 in India.
    render(
      <PanelError error={new Error('boom')} onRetry={onRetry} dataUpdatedAt={Date.UTC(2026, 11, 9, 12, 32)}>
        <p>Cached numbers</p>
      </PanelError>,
    );
    const notice = screen.getByText('As of your last successful load, 18:02');
    const cached = screen.getByText('Cached numbers');
    expect(cached).toBeInTheDocument();
    // The line sits above the data.
    expect(notice.compareDocumentPosition(cached) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The data is still there, so the "nothing is shown" sentence would be untrue.
    expect(screen.queryByText(/Nothing is shown rather than old numbers/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the time in India, 24-hour', () => {
    // 18:35 UTC is 00:05 the next day in India.
    render(
      <PanelError error={new Error('boom')} onRetry={() => undefined} dataUpdatedAt={Date.UTC(2026, 11, 9, 18, 35)}>
        <p>Cached numbers</p>
      </PanelError>,
    );
    expect(screen.getByText('As of your last successful load, 00:05')).toBeInTheDocument();
  });

  it('treats a zero timestamp as no cached data', () => {
    render(
      <PanelError error={new Error('boom')} onRetry={() => undefined} dataUpdatedAt={0}>
        <p>Cached numbers</p>
      </PanelError>,
    );
    expect(screen.queryByText('Cached numbers')).not.toBeInTheDocument();
    expect(screen.getByText(/Can't reach FinAiMine right now/)).toBeInTheDocument();
  });
});

describe('Star', () => {
  it('is a toggle that says what it will do', () => {
    const { rerender } = render(<Star kind="stock" id="TCS" on={false} onToggle={() => undefined} />);
    const off = screen.getByRole('button', { name: 'Add TCS to watchlist' });
    expect(off).toHaveAttribute('aria-pressed', 'false');
    rerender(<Star kind="stock" id="TCS" on onToggle={() => undefined} />);
    const on = screen.getByRole('button', { name: 'Remove TCS from watchlist' });
    expect(on).toHaveAttribute('aria-pressed', 'true');
  });

  it('toggles on click and on Enter and Space', async () => {
    const onToggle = vi.fn();
    render(<Star kind="fund" id="119551" on={false} onToggle={onToggle} />);
    const button = screen.getByRole('button');
    await userEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
    button.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    expect(onToggle).toHaveBeenCalledTimes(3);
  });

  it('does not activate the row it sits in', async () => {
    const onRowActivate = vi.fn();
    const onToggle = vi.fn();
    const columns: Column<Row>[] = [
      { id: 'star', header: 'Star', cell: (r) => <Star kind="stock" id={r.symbol} on={false} onToggle={onToggle} /> },
      ...COLUMNS,
    ];
    render(<DataTable label="t" columns={columns} rows={ROWS} getKey={(r) => r.symbol} onRowActivate={onRowActivate} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add BBB to watchlist' }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onRowActivate).not.toHaveBeenCalled();
  });
});

describe('ToggleChip', () => {
  it('exposes its pressed state and reports the opposite on click', async () => {
    const onPressedChange = vi.fn();
    const { rerender } = render(
      <ToggleChip pressed={false} onPressedChange={onPressedChange}>
        Nifty 50
      </ToggleChip>,
    );
    const chip = screen.getByRole('button', { name: 'Nifty 50' });
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(chip);
    expect(onPressedChange).toHaveBeenLastCalledWith(true);
    rerender(
      <ToggleChip pressed onPressedChange={onPressedChange}>
        Nifty 50
      </ToggleChip>,
    );
    expect(screen.getByRole('button', { name: 'Nifty 50' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Nifty 50' }));
    expect(onPressedChange).toHaveBeenLastCalledWith(false);
  });

  it('does nothing while disabled', async () => {
    const onPressedChange = vi.fn();
    render(
      <ToggleChip pressed={false} onPressedChange={onPressedChange} disabled>
        1Y
      </ToggleChip>,
    );
    await userEvent.click(screen.getByRole('button', { name: '1Y' }));
    expect(onPressedChange).not.toHaveBeenCalled();
  });
});

describe('Segmented', () => {
  const options = [
    { value: '1M', label: '1M' },
    { value: '3M', label: '3M' },
    { value: '1Y', label: '1Y', disabled: true },
  ];

  it('exposes one checked option in a named group', () => {
    render(<Segmented label="Range" value="3M" onValueChange={() => undefined} options={options} />);
    const group = screen.getByRole('radiogroup', { name: 'Range' });
    expect(within(group).getByRole('radio', { name: '3M' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: '1M' })).not.toBeChecked();
  });

  it('reports the chosen value', async () => {
    const onValueChange = vi.fn();
    render(<Segmented label="Range" value="3M" onValueChange={onValueChange} options={options} />);
    await userEvent.click(screen.getByRole('radio', { name: '1M' }));
    expect(onValueChange).toHaveBeenCalledWith('1M');
  });

  it('cannot be left with nothing chosen', async () => {
    const onValueChange = vi.fn();
    render(<Segmented label="Range" value="3M" onValueChange={onValueChange} options={options} />);
    await userEvent.click(screen.getByRole('radio', { name: '3M' }));
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('moves between options with the arrow keys, skipping a disabled one', async () => {
    const onValueChange = vi.fn();
    render(<Segmented label="Range" value="1M" onValueChange={onValueChange} options={options} />);
    screen.getByRole('radio', { name: '1M' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: '3M' })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: '1M' })).toHaveFocus();
  });

  it('does not choose a disabled option', async () => {
    const onValueChange = vi.fn();
    render(<Segmented label="Range" value="3M" onValueChange={onValueChange} options={options} />);
    await userEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(onValueChange).not.toHaveBeenCalled();
  });
});

describe('Skeleton', () => {
  it('is hidden from assistive technology and takes the size it is given', () => {
    const { container } = render(<Skeleton width={120} height={16} />);
    const el = container.firstElementChild as HTMLElement;
    expect(el).toHaveAttribute('aria-hidden', 'true');
    expect(el).toHaveStyle({ width: '120px', height: '16px' });
  });

  it('stops moving under prefers-reduced-motion', () => {
    // jsdom does not evaluate media queries, so check the rule inside the reduced-motion query.
    const rule = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .find((r) => r instanceof CSSMediaRule && r.conditionText.includes('prefers-reduced-motion: reduce'));
    expect(rule).toBeDefined();
    expect((rule as CSSMediaRule).cssRules[0].cssText).toMatch(/animation:\s*none/);
  });
});

describe('EmptyState', () => {
  it('teaches the next action', async () => {
    const onClick = vi.fn();
    render(
      <EmptyState
        title="Your watchlist is empty."
        action={
          <button type="button" onClick={onClick}>
            Browse stocks
          </button>
        }
      >
        Star {'☆'} any stock or fund to keep it here.
      </EmptyState>,
    );
    expect(screen.getByText('Your watchlist is empty.')).toBeInTheDocument();
    expect(screen.getByText(/Star ☆ any stock or fund to keep it here\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Browse stocks' }));
    expect(onClick).toHaveBeenCalled();
  });

  it('works with a message alone', () => {
    render(<EmptyState>Nothing matches these filters.</EmptyState>);
    expect(screen.getByText('Nothing matches these filters.')).toBeInTheDocument();
  });
});
