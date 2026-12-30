import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '../test/harness';
import { Change } from './Change';
import changeStyles from './Change.module.css';
import { DataTable, type Column, type SortState } from './DataTable';
import baseCss from '../styles/base.css?raw';
import tableStyles from './DataTable.module.css';
import { EmptyState } from './EmptyState';
import { Missing } from './Missing';
import { PanelError } from './PanelError';
import { Segmented } from './Segmented';
import { Skeleton } from './Skeleton';
import skeletonStyles from './Skeleton.module.css';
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

  it('draws the nifty line down to a narrower width a caller asks for', () => {
    const { container } = render(<Sparkline values={stock} niftyValues={nifty} width={72} height={20} niftyMinWidth={64} />);
    expect(container.querySelector('path[data-series="nifty"]')).toBeInTheDocument();
    const narrower = render(<Sparkline values={stock} niftyValues={nifty} width={60} height={20} niftyMinWidth={64} />);
    expect(narrower.container.querySelector('path[data-series="nifty"]')).not.toBeInTheDocument();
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

  it('marks every header and cell with its column and its alignment, so a page can space and hide columns by them', () => {
    render(<SortableTable />);
    for (const row of screen.getAllByRole('row')) {
      const cells = within(row).getAllByRole(row === screen.getAllByRole('row')[0] ? 'columnheader' : 'cell');
      expect(cells.map((c) => c.getAttribute('data-col'))).toEqual(['symbol', 'name', 'price']);
      expect(cells.map((c) => c.getAttribute('data-align'))).toEqual([null, null, 'right']);
    }
  });

  it('lets a column with `lines` run to that many lines before the ellipsis, and keeps the full text in the title', () => {
    const columns: Column<Row>[] = [
      { id: 'name', header: 'Name', cell: (r) => r.name, truncate: true, lines: 2, width: '120px' },
      { id: 'symbol', header: 'Symbol', cell: (r) => r.symbol, truncate: true, width: '120px' },
    ];
    render(<DataTable label="t" columns={columns} rows={ROWS} getKey={(r) => r.symbol} />);
    const name = screen.getAllByRole('cell')[0].querySelector('span') as HTMLElement;
    expect(name).toHaveAttribute('title', ROWS[0].name);
    expect(name.className).toMatch(/clamp/);
    expect(name.style.getPropertyValue('--lines')).toBe('2');
    // One line stays the default.
    expect((screen.getAllByRole('cell')[1].querySelector('span') as HTMLElement).className).not.toMatch(/clamp/);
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

  it('is announced as an alert, unless it is the quiet one: a failure that something else on the page already announces', () => {
    const { rerender } = render(<PanelError error={null} onRetry={() => undefined} />);
    expect(screen.getByRole('alert')).toHaveTextContent("Can't reach FinAiMine right now.");
    rerender(<PanelError error={null} onRetry={() => undefined} quiet />);
    expect(screen.queryByRole('alert')).toBeNull();
    // Still there to be read and used.
    expect(screen.getByText(/Can't reach FinAiMine right now/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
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
    // jsdom does not evaluate media queries, so check the rule inside the reduced-motion query,
    // in the stylesheet that holds this component's own class.
    const own = [...document.styleSheets].find((sheet) =>
      [...sheet.cssRules].some((r) => r instanceof CSSStyleRule && r.selectorText.includes(`.${skeletonStyles.skeleton}`)),
    );
    expect(own).toBeDefined();
    const rule = [...(own as CSSStyleSheet).cssRules].find(
      (r) => r instanceof CSSMediaRule && r.conditionText.includes('prefers-reduced-motion: reduce'),
    );
    expect(rule).toBeDefined();
    const inner = [...(rule as CSSMediaRule).cssRules].map((r) => r.cssText).join(' ');
    expect(inner).toContain(skeletonStyles.skeleton);
    expect(inner).toMatch(/animation:\s*none/);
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
        Star any stock or fund to keep it here.
      </EmptyState>,
    );
    expect(screen.getByText('Your watchlist is empty.')).toBeInTheDocument();
    expect(screen.getByText(/Star any stock or fund to keep it here\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Browse stocks' }));
    expect(onClick).toHaveBeenCalled();
  });

  it('works with a message alone', () => {
    render(<EmptyState>Nothing matches these filters.</EmptyState>);
    expect(screen.getByText('Nothing matches these filters.')).toBeInTheDocument();
  });
});

describe('DataTable headers with a glossary term', () => {
  const TERM_COLUMNS: Column<Row>[] = [
    { id: 'symbol', header: 'Symbol', cell: (r) => r.symbol },
    { id: 'price', header: 'Close', term: 'close', sortLabel: 'close', align: 'right', cell: (r) => String(r.price), sortValue: (r) => r.price },
    { id: 'plain', header: 'Plain', term: 'delivery_pct', cell: (r) => r.name },
  ];

  function Held({ onSortChange }: { onSortChange?: (s: SortState) => void }) {
    const [sort, setSort] = useState<SortState | null>(null);
    return (
      <DataTable
        label="t"
        columns={TERM_COLUMNS}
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

  const header = () => screen.getAllByRole('columnheader')[1];

  it('puts the explanation and the sort in two controls, never one inside the other', () => {
    render(<Held />);
    const th = header();
    // A right-aligned column puts the arrow first, so the tab order matches what is on screen.
    const [sort, explain] = within(th).getAllByRole('button');
    expect(explain).toHaveTextContent('Close');
    expect(sort).toHaveAccessibleName('Sort by close');
    expect(explain.contains(sort)).toBe(false);
    expect(sort.contains(explain)).toBe(false);
    expect(th.querySelector('button button')).toBeNull();
  });

  it('puts the arrow after the label in a left-aligned column', () => {
    render(
      <DataTable
        label="t"
        columns={[{ id: 'price', header: 'Close', term: 'close', cell: (r: Row) => String(r.price), sortValue: (r: Row) => r.price }]}
        rows={ROWS}
        getKey={(r) => r.symbol}
        onSortChange={() => undefined}
      />,
    );
    const [explain, sort] = screen.getAllByRole('button');
    expect(explain).toHaveTextContent('Close');
    expect(sort).toHaveAccessibleName('Sort by Close');
  });

  it('keeps aria-sort on the header cell and flips it from the sort button', async () => {
    const onSortChange = vi.fn();
    render(<Held onSortChange={onSortChange} />);
    expect(header()).toHaveAttribute('aria-sort', 'none');
    await userEvent.click(screen.getByRole('button', { name: 'Sort by close' }));
    expect(onSortChange).toHaveBeenLastCalledWith({ id: 'price', dir: 'desc' });
    expect(header()).toHaveAttribute('aria-sort', 'descending');
    await userEvent.click(screen.getByRole('button', { name: 'Sort by close' }));
    expect(onSortChange).toHaveBeenLastCalledWith({ id: 'price', dir: 'asc' });
    expect(header()).toHaveAttribute('aria-sort', 'ascending');
  });

  it('does not sort when the label is pressed: that opens its explanation', async () => {
    const onSortChange = vi.fn();
    render(<Held onSortChange={onSortChange} />);
    await userEvent.click(within(header()).getByRole('button', { name: 'Close' }));
    expect(onSortChange).not.toHaveBeenCalled();
    expect(await screen.findByText(/price a stock finished/i)).toBeInTheDocument();
  });

  it('names the sort button after the header text when no sort label is given', () => {
    render(
      <DataTable
        label="t"
        columns={[{ id: 'price', header: 'Close', term: 'close', cell: (r: Row) => String(r.price), sortValue: (r: Row) => r.price }]}
        rows={ROWS}
        getKey={(r) => r.symbol}
        onSortChange={() => undefined}
      />,
    );
    expect(screen.getByRole('button', { name: 'Sort by Close' })).toBeInTheDocument();
  });

  it('gives a column that cannot sort the explanation alone', () => {
    render(<Held />);
    const th = screen.getAllByRole('columnheader')[2];
    expect(within(th).getAllByRole('button')).toHaveLength(1);
    expect(th).not.toHaveAttribute('aria-sort');
  });

  it('shows the explanation but no sort button when the sort cannot be changed', () => {
    render(<DataTable label="t" columns={TERM_COLUMNS} rows={ROWS} getKey={(r) => r.symbol} sort={{ id: 'price', dir: 'asc' }} />);
    expect(header()).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.queryByRole('button', { name: /sort by/i })).not.toBeInTheDocument();
    expect(within(header()).getAllByRole('button')).toHaveLength(1);
  });

  it('leaves a header with no term as one sort button around its label', () => {
    render(<SortableTable />);
    const th = screen.getByRole('columnheader', { name: 'Name' });
    expect(within(th).getAllByRole('button')).toHaveLength(1);
    expect(within(th).getByRole('button')).toHaveTextContent('Name');
  });
});

describe('DataTable fixes: truncation of any cell', () => {
  const long = 'Reliance Industries Limited and its many subsidiaries';

  it('cuts a linked name too, with the ellipsis class and a title', () => {
    render(
      <DataTable
        label="t"
        columns={[
          {
            id: 'name',
            header: 'Name',
            width: '120px',
            truncate: true,
            title: (r: { name: string }) => r.name,
            cell: (r: { name: string }) => <a href="#x">{r.name}</a>,
          },
        ]}
        rows={[{ name: long }]}
        getKey={(r) => r.name}
      />,
    );
    const wrapper = screen.getByRole('link', { name: long }).parentElement as HTMLElement;
    expect(wrapper).toHaveClass(tableStyles.ellipsis);
    expect(wrapper).toHaveAttribute('title', long);
    expect(getComputedStyle(wrapper).textOverflow).toBe('ellipsis');
  });

  it('falls back to the cell text for the title only when the cell is a plain string', () => {
    render(
      <DataTable
        label="t"
        columns={[
          { id: 'a', header: 'A', truncate: true, cell: () => 'plain text' },
          { id: 'b', header: 'B', truncate: true, cell: () => <b>node text</b> },
        ]}
        rows={[{}]}
        getKey={() => 'k'}
      />,
    );
    expect(screen.getByText('plain text')).toHaveAttribute('title', 'plain text');
    expect(screen.getByText('node text').parentElement).not.toHaveAttribute('title');
  });

  it('does not cut a column that opts out', () => {
    render(<DataTable label="t" columns={[{ id: 'a', header: 'A', truncate: false, cell: () => long }]} rows={[{}]} getKey={() => 'k'} />);
    expect(screen.getByText(long)).not.toHaveClass(tableStyles.ellipsis);
  });

  it('keeps the cell from wrapping or widening when the column has a width', () => {
    render(<DataTable label="t" columns={[{ id: 'a', header: 'A', width: '90px', cell: () => long }]} rows={[{}]} getKey={() => 'k'} />);
    const td = screen.getByText(long).closest('td') as HTMLElement;
    expect(td.style.maxWidth).toBe('90px');
    expect(getComputedStyle(td).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(td).overflow).toBe('hidden');
  });
});

describe('Missing in a table, and out of one', () => {
  it('is a tab stop on its own', async () => {
    await renderApp(<Missing reason="Not in the warehouse yet" />);
    await userEvent.tab();
    expect(screen.getByText(DASH).parentElement).toHaveFocus();
  });

  it('can be made not a tab stop with focusable={false}', async () => {
    await renderApp(<Missing reason="Not in the warehouse yet" focusable={false} />);
    expect(screen.getByText(DASH).parentElement).not.toHaveAttribute('tabindex');
  });

  it('is not a tab stop inside a table cell, but still says why and shows the tooltip on hover', async () => {
    const columns: Column<Row>[] = [
      { id: 'symbol', header: 'Symbol', cell: (r) => r.symbol },
      { id: 'price', header: 'Price', align: 'right', cell: (r) => (r.price == null ? <Missing reason="Not in the warehouse yet" /> : String(r.price)) },
      { id: 'chg', header: 'Change', align: 'right', cell: () => <Change value={null} pct missingReason="Needs 3 years of history" /> },
    ];
    await renderApp(<DataTable label="t" columns={columns} rows={ROWS} getKey={(r) => r.symbol} />);
    await userEvent.tab();
    // Nothing in the table takes focus, not even with two missing cells in every row.
    expect(document.body).toHaveFocus();
    expect(document.querySelectorAll('td [tabindex]')).toHaveLength(0);
    expect(screen.getAllByText('Not available: Not in the warehouse yet')).toHaveLength(2);
    expect(screen.getAllByText('Not available: Needs 3 years of history')).toHaveLength(ROWS.length);
    await userEvent.hover(screen.getAllByText(DASH)[0]);
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
  });

  it('does not throw outside any tooltip provider', () => {
    expect(() => render(<Missing reason="Not in the warehouse yet" />)).not.toThrow();
    expect(screen.getByText('Not available: Not in the warehouse yet')).toBeInTheDocument();
  });
});

describe('Sparkline bases', () => {
  it('draws nothing when the first value is zero', () => {
    const { container } = render(<Sparkline values={[0, 5, 10]} width={100} height={20} />);
    expect(container.querySelector('path')).not.toBeInTheDocument();
  });

  it('draws nothing when the first value is negative, rather than an inverted line', () => {
    const { container } = render(<Sparkline values={[-5, -4, -3]} niftyValues={[1, 2, 3]} width={120} height={20} />);
    expect(container.querySelector('path')).not.toBeInTheDocument();
  });

  it('draws the stock but not a Nifty line whose first value is zero', () => {
    const { container } = render(<Sparkline values={[1, 2, 3]} niftyValues={[0, 2, 3]} width={120} height={20} />);
    expect(container.querySelector('path[data-series="stock"]')).toBeInTheDocument();
    expect(container.querySelector('path[data-series="nifty"]')).not.toBeInTheDocument();
  });
});

describe('DataTable ordering edge cases', () => {
  interface V {
    id: string;
    v: number | string | null;
  }
  const vcols: Column<V>[] = [
    { id: 'id', header: 'Id', cell: (r) => r.id },
    { id: 'v', header: 'V', cell: (r) => String(r.v), sortValue: (r) => r.v },
  ];
  function order(rows: V[], dir: 'asc' | 'desc'): string[] {
    const { unmount } = render(
      <DataTable label="t" columns={vcols} rows={rows} getKey={(r) => r.id} sort={{ id: 'v', dir }} onSortChange={() => undefined} />,
    );
    const ids = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[0].textContent ?? '');
    unmount();
    return ids;
  }

  it('puts figures before text ascending and after it descending, nulls last both ways', () => {
    const rows: V[] = [
      { id: 'b', v: 'b' },
      { id: 'n', v: null },
      { id: 'two', v: 2 },
      { id: 'a', v: 'a' },
      { id: 'one', v: 1 },
    ];
    expect(order(rows, 'asc')).toEqual(['one', 'two', 'a', 'b', 'n']);
    expect(order(rows, 'desc')).toEqual(['b', 'a', 'two', 'one', 'n']);
  });

  it('puts NaN last both ways, as it does null', () => {
    const rows: V[] = [
      { id: 'nan', v: NaN },
      { id: 'one', v: 1 },
      { id: 'null', v: null },
      { id: 'three', v: 3 },
    ];
    expect(order(rows, 'asc')).toEqual(['one', 'three', 'nan', 'null']);
    expect(order(rows, 'desc')).toEqual(['three', 'one', 'nan', 'null']);
  });

  it('orders Infinity and -Infinity at the ends, and does not turn two of them into a tie that scrambles the rest', () => {
    const rows: V[] = [
      { id: 'inf1', v: Infinity },
      { id: 'five', v: 5 },
      { id: 'ninf', v: -Infinity },
      { id: 'inf2', v: Infinity },
      { id: 'one', v: 1 },
    ];
    expect(order(rows, 'asc')).toEqual(['ninf', 'one', 'five', 'inf1', 'inf2']);
    expect(order(rows, 'desc')).toEqual(['inf1', 'inf2', 'five', 'one', 'ninf']);
  });

  it('treats -0 and 0 as equal, keeping the order given', () => {
    const rows: V[] = [
      { id: 'zero', v: 0 },
      { id: 'negzero', v: -0 },
      { id: 'one', v: 1 },
    ];
    expect(order(rows, 'asc')).toEqual(['zero', 'negzero', 'one']);
    expect(order(rows, 'desc')).toEqual(['one', 'zero', 'negzero']);
  });
});

describe('DataTable keyboard, aria-sort and scrolling', () => {
  it('ignores a held Enter, so a row opens once', () => {
    const onRowActivate = vi.fn();
    render(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} onRowActivate={onRowActivate} />);
    const row = screen.getAllByRole('row')[1];
    fireEvent.keyDown(row, { key: 'Enter' });
    fireEvent.keyDown(row, { key: 'Enter', repeat: true });
    fireEvent.keyDown(row, { key: 'Enter', repeat: true });
    expect(onRowActivate).toHaveBeenCalledTimes(1);
  });

  it('shows aria-sort when a sort is held even with no way to change it, and then headers are not buttons', () => {
    render(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} sort={{ id: 'price', dir: 'desc' }} />);
    expect(screen.getByRole('columnheader', { name: 'Price' })).toHaveAttribute('aria-sort', 'descending');
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'none');
    expect(screen.getByRole('columnheader', { name: 'Symbol' })).not.toHaveAttribute('aria-sort');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('has no aria-sort or buttons when there is neither a sort nor a way to set one', () => {
    render(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} />);
    for (const th of screen.getAllByRole('columnheader')) expect(th).not.toHaveAttribute('aria-sort');
  });

  describe('scroll region', () => {
    const originalRO = globalThis.ResizeObserver;
    function scrollingBy(scrollWidth: number, clientWidth: number) {
      vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(scrollWidth);
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(clientWidth);
    }
    afterEach(() => {
      vi.restoreAllMocks();
      globalThis.ResizeObserver = originalRO;
    });

    it('is a named, focusable region when it scrolls sideways', () => {
      scrollingBy(600, 300);
      render(<DataTable label="Screener" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} />);
      const region = screen.getByRole('region', { name: 'Screener' });
      expect(region).toHaveAttribute('tabindex', '0');
    });

    it('adds no tab stop when it does not scroll', () => {
      scrollingBy(300, 300);
      render(<DataTable label="Screener" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} />);
      expect(screen.queryByRole('region')).not.toBeInTheDocument();
      expect(document.querySelectorAll('[tabindex]')).toHaveLength(0);
    });

    it('adds none without a label, which a region needs to be announced', () => {
      scrollingBy(600, 300);
      render(<DataTable columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} />);
      expect(screen.queryByRole('region')).not.toBeInTheDocument();
    });

    it('adds none when the rows are focusable already', () => {
      scrollingBy(600, 300);
      render(<DataTable label="Screener" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} onRowActivate={() => undefined} />);
      expect(screen.queryByRole('region')).not.toBeInTheDocument();
    });

    it('follows the table as it is resized', () => {
      let notify: () => void = () => undefined;
      globalThis.ResizeObserver = class {
        constructor(cb: () => void) {
          notify = cb;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
      const width = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(300);
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
      render(<DataTable label="Screener" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} />);
      expect(screen.queryByRole('region')).not.toBeInTheDocument();
      width.mockReturnValue(700);
      act(() => notify());
      expect(screen.getByRole('region', { name: 'Screener' })).toHaveAttribute('tabindex', '0');
    });
  });
});

describe('DataTable edge cues and sticky column', () => {
  afterEach(() => vi.restoreAllMocks());

  const scrollBox = () => screen.getByRole('table').parentElement as HTMLElement;
  const frame = () => scrollBox().parentElement as HTMLElement;
  const fades = () => ({
    start: frame().querySelector(`.${tableStyles.fadeStart}`) as HTMLElement,
    end: frame().querySelector(`.${tableStyles.fadeEnd}`) as HTMLElement,
  });

  function scrollingBy(scrollWidth: number, clientWidth: number) {
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(scrollWidth);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(clientWidth);
  }

  it('shows the right-edge cue only while more lies to the right, and the left one only once scrolled', () => {
    scrollingBy(600, 300);
    render(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} />);
    expect(fades().end).toHaveClass(tableStyles.fadeOn);
    expect(fades().start).not.toHaveClass(tableStyles.fadeOn);

    act(() => {
      scrollBox().scrollLeft = 100;
      fireEvent.scroll(scrollBox());
    });
    expect(fades().start).toHaveClass(tableStyles.fadeOn);
    expect(fades().end).toHaveClass(tableStyles.fadeOn);

    act(() => {
      scrollBox().scrollLeft = 300; // 300 + 300 = the whole width
      fireEvent.scroll(scrollBox());
    });
    expect(fades().end).not.toHaveClass(tableStyles.fadeOn);
    expect(fades().start).toHaveClass(tableStyles.fadeOn);
  });

  it('draws no cue when the table fits', () => {
    scrollingBy(300, 300);
    render(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} />);
    expect(fades().end).not.toHaveClass(tableStyles.fadeOn);
    expect(fades().start).not.toHaveClass(tableStyles.fadeOn);
  });

  it('keeps the cues out of the way: decorative, and never taking a click', () => {
    scrollingBy(600, 300);
    render(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} />);
    for (const cue of Object.values(fades())) {
      expect(cue).toHaveAttribute('aria-hidden', 'true');
      expect(getComputedStyle(cue).pointerEvents).toBe('none');
    }
  });

  const STICKY: Column<Row>[] = COLUMNS.map((c) => (c.id === 'symbol' ? { ...c, sticky: true } : c));

  it('marks a sticky column in the header and every row, and shows its rule once scrolled', () => {
    scrollingBy(600, 300);
    render(<DataTable label="t" columns={STICKY} rows={ROWS} getKey={(r) => r.symbol} />);
    expect(screen.getByRole('columnheader', { name: 'Symbol' })).toHaveClass(tableStyles.sticky);
    for (const row of screen.getAllByRole('row').slice(1)) {
      expect(within(row).getAllByRole('cell')[0]).toHaveClass(tableStyles.sticky);
      expect(within(row).getAllByRole('cell')[1]).not.toHaveClass(tableStyles.sticky);
    }
    expect(frame()).not.toHaveAttribute('data-scrolled');
    act(() => {
      scrollBox().scrollLeft = 40;
      fireEvent.scroll(scrollBox());
    });
    expect(frame()).toHaveAttribute('data-scrolled');
  });

  it('leaves the left cue to the sticky column\'s rule', () => {
    scrollingBy(600, 300);
    render(<DataTable label="t" columns={STICKY} rows={ROWS} getKey={(r) => r.symbol} />);
    act(() => {
      scrollBox().scrollLeft = 40;
      fireEvent.scroll(scrollBox());
    });
    expect(fades().start).not.toHaveClass(tableStyles.fadeOn);
  });

  describe('focus ring on a focused row', () => {
    // jsdom's :focus-visible depends on what ran before it, so the rules are read from the stylesheet, not by focusing.
    const row = tableStyles.activatable;
    const rules = (selector: string): string[] =>
      [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .flatMap((rule) => {
          const styled = rule as CSSStyleRule;
          return styled.selectorText?.split(',').some((part) => part.trim() === selector) ? [styled.cssText.replace(/\s+/g, ' ')] : [];
        });
    // The ring's colour is whatever the app's focus ring uses, read from the base styles rather than copied here.
    const RING = /:focus-visible\s*\{[^}]*outline:\s*2px solid (var\(--[a-z-]+\))/.exec(baseCss)?.[1] ?? '';
    // Rules inside @media blocks, by the block's condition.
    const inMedia = (condition: string, selector: string): string[] =>
      [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .filter((rule) => (rule as CSSMediaRule).conditionText === condition || (rule as CSSMediaRule).media?.mediaText === condition)
        .flatMap((rule) => [...(rule as CSSMediaRule).cssRules])
        .flatMap((rule) => {
          const styled = rule as CSSStyleRule;
          return styled.selectorText?.split(',').some((part) => part.trim() === selector) ? [styled.cssText.replace(/\s+/g, ' ')] : [];
        });

    it('uses the same colour as the rest of the app', () => {
      expect(RING).toBe('var(--gold-bright)');
    });

    it('keeps a ring in forced-colors mode, where shadows are dropped: a system-colour outline on the row and the sticky cell', () => {
      for (const selector of [`.${row}:focus-visible`, `.${row}:focus-visible td.${tableStyles.sticky}`]) {
        const found = inMedia('(forced-colors: active)', selector);
        expect(found, selector).toHaveLength(1);
        expect(found[0]).toContain('outline: 2px solid Highlight');
        expect(found[0]).toContain('outline-offset: -2px');
      }
    });

    it('uses no colour of its own in forced-colors mode', () => {
      const all = [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .filter((rule) => (rule as CSSMediaRule).media?.mediaText === '(forced-colors: active)')
        .map((rule) => rule.cssText)
        .join(' ');
      expect(all).not.toMatch(/#[0-9a-f]{3,8}|rgb|var\(--/i);
    });

    it('turns the row outline off: a sticky cell would paint over it', () => {
      const found = rules(`.${row}:focus-visible`);
      expect(found).toHaveLength(1);
      expect(found[0]).toContain('outline: none');
    });

    it('puts the top and bottom of the ring on every cell of the focused row, in the focus colour and 2px', () => {
      const found = rules(`.${row}:focus-visible td`).join();
      expect(found).toContain(`inset 0 2px 0 0 ${RING}`);
      expect(found).toContain(`inset 0 -2px 0 0 ${RING}`);
      expect(found).not.toMatch(/inset -?2px 0/);
    });

    it('closes the ring with the left edge on the first cell and the right edge on the last', () => {
      expect(rules(`.${row}:focus-visible td:first-child`).join()).toContain(`inset 2px 0 0 0 ${RING}`);
      expect(rules(`.${row}:focus-visible td:last-child`).join()).toContain(`inset -2px 0 0 0 ${RING}`);
      expect(rules(`.${row}:focus-visible td:first-child:last-child`).join()).toContain(`inset 0 0 0 2px ${RING}`);
    });

    it('gives the sticky cell the left edge once the table is scrolled, since the first cell has gone', () => {
      const found = rules(`.${tableStyles.frame}[data-scrolled] .${row}:focus-visible td.${tableStyles.sticky}`);
      expect(found.join()).toContain(`inset 2px 0 0 0 ${RING}`);
    });

    it('draws no ring on a row that is not focused', () => {
      render(<DataTable label="t" columns={COLUMNS} rows={ROWS} getKey={(r) => r.symbol} onRowActivate={() => undefined} />);
      for (const cell of within(screen.getAllByRole('row')[1]).getAllByRole('cell')) {
        expect(getComputedStyle(cell).boxShadow).not.toContain('gold-bright');
      }
    });
  });

  it('gives every sortable header the same arrows, plain or with an explanation', () => {
    render(
      <DataTable
        label="t"
        columns={[
          { id: 'name', header: 'Name', cell: (r: Row) => r.name, sortValue: (r: Row) => r.name },
          { id: 'price', header: 'Close', term: 'close', cell: (r: Row) => String(r.price), sortValue: (r: Row) => r.price },
          { id: 'symbol', header: 'Symbol', cell: (r: Row) => r.symbol },
        ]}
        rows={ROWS}
        getKey={(r) => r.symbol}
        onSortChange={() => undefined}
      />,
    );
    const [name, close, symbol] = screen.getAllByRole('columnheader');
    expect(name.querySelector('svg.lucide-arrow-up-down')).not.toBeNull();
    expect(close.querySelector('svg.lucide-arrow-up-down')).not.toBeNull();
    // A column that cannot sort says nothing of the kind.
    expect(symbol.querySelector('svg')).toBeNull();
  });

  it('names a plain sort button by its sort label when it has one', () => {
    render(
      <DataTable
        label="t"
        columns={[{ id: 'spark', header: '30 sessions', sortLabel: '30 sessions change', cell: () => '', sortValue: () => 1 }]}
        rows={ROWS}
        getKey={(r) => r.symbol}
        onSortChange={() => undefined}
      />,
    );
    expect(screen.getByRole('button', { name: 'Sort by 30 sessions change' })).toHaveTextContent('30 sessions');
  });

  it('gives each sort button a target of at least 24px', () => {
    render(
      <DataTable
        label="t"
        columns={[
          { id: 'name', header: 'Name', cell: (r: Row) => r.name, sortValue: (r: Row) => r.name },
          { id: 'price', header: 'Close', term: 'close', cell: (r: Row) => String(r.price), sortValue: (r: Row) => r.price },
        ]}
        rows={ROWS}
        getKey={(r) => r.symbol}
        onSortChange={() => undefined}
      />,
    );
    const plain = getComputedStyle(screen.getByRole('button', { name: 'Name' }));
    expect(parseFloat(plain.minHeight)).toBeGreaterThanOrEqual(24);
    const arrow = getComputedStyle(screen.getByRole('button', { name: 'Sort by Close' }));
    expect(parseFloat(arrow.width)).toBeGreaterThanOrEqual(24);
    expect(parseFloat(arrow.height)).toBeGreaterThanOrEqual(24);
  });
});

describe('PanelError content and fixed copy', () => {
  it.each([
    ['false', false],
    ['null', null],
    ['an empty string', ''],
  ])('treats %s as no cached data', (_name, children) => {
    render(
      <PanelError error={new Error('boom')} onRetry={() => undefined} dataUpdatedAt={Date.UTC(2026, 11, 9, 12, 32)}>
        {children}
      </PanelError>,
    );
    expect(screen.queryByText(/As of your last successful load/)).not.toBeInTheDocument();
    expect(screen.getByText(/Can't reach FinAiMine right now/)).toBeInTheDocument();
  });

  it('does not add attributes drawn from the error', () => {
    const { container } = render(<PanelError error={new Error('secret')} onRetry={() => undefined} />);
    expect(container.innerHTML).not.toContain('secret');
    expect(container.innerHTML).not.toContain('data-error');
  });
});

describe('DataTable windowing', () => {
  const makeRows = (count: number): Row[] =>
    Array.from({ length: count }, (_, i) => ({
      symbol: `S${String(i + 1).padStart(3, '0')}`,
      name: `Company ${String(i + 1).padStart(3, '0')}`,
      price: (count - i) * 10,
    }));

  const makeCols = (onStar?: (symbol: string) => void): Column<Row>[] => [
    {
      id: 'star',
      header: 'Star',
      cell: (r) => (
        <button type="button" onClick={() => onStar?.(r.symbol)}>
          {`Star ${r.symbol}`}
        </button>
      ),
      sizingCell: () => <span aria-hidden="true" />,
    },
    { id: 'symbol', header: 'Symbol', cell: (r) => r.symbol, sortValue: (r) => r.symbol, sizingValue: (r) => r.symbol },
    { id: 'name', header: 'Name', cell: (r) => r.name, sortValue: (r) => r.name, sizingValue: (r) => r.name },
    {
      id: 'price',
      header: 'Price',
      align: 'right',
      cell: (r) => (r.price == null ? DASH : String(r.price)),
      sortValue: (r) => r.price,
      sizingValue: (r) => (r.price == null ? DASH : String(r.price)),
    },
  ];

  it('keeps tables under windowFrom completely unchanged (no aria-rowcount, no aria-rowindex, no spacers)', () => {
    const rows = makeRows(99);
    const { container } = render(
      <DataTable label="Stocks" columns={makeCols()} rows={rows} getKey={(r) => r.symbol} windowFrom={100} onRowActivate={() => undefined} />,
    );
    const table = screen.getByRole('table', { name: 'Stocks' });
    expect(table).not.toHaveAttribute('aria-rowcount');
    expect(table).not.toHaveAttribute('aria-describedby');
    expect(container.querySelectorAll('tr')).toHaveLength(100);
    expect(container.querySelectorAll('[aria-rowindex]')).toHaveLength(0);
    expect(container.querySelectorAll('tbody tr[aria-hidden="true"]')).toHaveLength(0);
  });

  it('windows 503 rows to at most 60 <tr> and exposes aria-rowcount=504 and aria-rowindex', () => {
    const rows = makeRows(503);
    const { container } = render(
      <DataTable label="Stocks" columns={makeCols()} rows={rows} getKey={(r) => r.symbol} windowFrom={100} onRowActivate={() => undefined} />,
    );
    const table = screen.getByRole('table', { name: 'Stocks' });
    expect(table).toHaveAttribute('aria-rowcount', '504');
    expect(table).toHaveAttribute('aria-describedby');
    const descId = table.getAttribute('aria-describedby')!;
    expect(document.getElementById(descId)?.textContent).toMatch(/Arrow|arrow/);
    const allTr = container.querySelectorAll('tr');
    expect(allTr.length).toBeLessThanOrEqual(60);
    expect(allTr.length).toBeGreaterThan(5);
    const headerTr = container.querySelector('thead tr')!;
    expect(headerTr).toHaveAttribute('aria-rowindex', '1');
    const dataRows = Array.from(container.querySelectorAll('tbody tr[data-row-key]'));
    expect(dataRows[0]).toHaveAttribute('aria-rowindex', '2');
    expect(dataRows[1]).toHaveAttribute('aria-rowindex', '3');
    // Only the true last row gets data-last.
    expect(container.querySelectorAll('tbody tr[data-last]')).toHaveLength(0);
  });

  it('reaches row 503 with keyboard (End, ArrowUp, ArrowDown, Home, PageDown, PageUp) and ignores keys inside inner controls', async () => {
    const rows = makeRows(503);
    const onStar = vi.fn();
    const { container } = render(
      <DataTable label="Stocks" columns={makeCols(onStar)} rows={rows} getKey={(r) => r.symbol} windowFrom={100} onRowActivate={() => undefined} />,
    );
    const firstRow = container.querySelector('tbody tr[data-row-key="S001"]') as HTMLElement;
    act(() => {
      firstRow.focus();
    });
    expect(firstRow).toHaveFocus();

    await userEvent.keyboard('{ArrowDown}');
    expect(container.querySelector('tbody tr[data-row-key="S002"]')).toHaveFocus();

    await userEvent.keyboard('{ArrowUp}');
    expect(container.querySelector('tbody tr[data-row-key="S001"]')).toHaveFocus();

    await userEvent.keyboard('{PageDown}');
    const afterPageDown = document.activeElement as HTMLElement;
    expect(Number(afterPageDown.getAttribute('aria-rowindex'))).toBeGreaterThan(2);

    await userEvent.keyboard('{PageUp}');
    expect(container.querySelector('tbody tr[data-row-key="S001"]')).toHaveFocus();

    await userEvent.keyboard('{End}');
    const lastRow = container.querySelector('tbody tr[data-row-key="S503"]') as HTMLElement;
    expect(lastRow).toBeInTheDocument();
    expect(lastRow).toHaveAttribute('aria-rowindex', '504');
    expect(lastRow).toHaveAttribute('data-last');
    expect(lastRow).toHaveFocus();
    expect(container.querySelectorAll('tr').length).toBeLessThanOrEqual(60);

    await userEvent.keyboard('{Home}');
    expect(container.querySelector('tbody tr[data-row-key="S001"]')).toHaveFocus();

    // Pressing ArrowDown inside the star button does not move focus to the next row.
    const starBtn = within(container.querySelector('tbody tr[data-row-key="S001"]') as HTMLElement).getByRole('button', { name: 'Star S001' });
    act(() => {
      starBtn.focus();
    });
    await userEvent.keyboard('{ArrowDown}');
    expect(starBtn).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(starBtn).toHaveFocus();
  });

  it('keeps the focused stock focused at its new position when sort changes', () => {
    const rows = makeRows(503);
    const { container, rerender } = render(
      <DataTable
        label="Stocks"
        columns={makeCols()}
        rows={rows}
        getKey={(r) => r.symbol}
        sort={{ id: 'symbol', dir: 'asc' }}
        onSortChange={() => undefined}
        windowFrom={100}
        onRowActivate={() => undefined}
      />,
    );
    const s001 = container.querySelector('tbody tr[data-row-key="S001"]') as HTMLElement;
    act(() => {
      s001.focus();
    });
    expect(s001).toHaveFocus();

    rerender(
      <DataTable
        label="Stocks"
        columns={makeCols()}
        rows={rows}
        getKey={(r) => r.symbol}
        sort={{ id: 'symbol', dir: 'desc' }}
        onSortChange={() => undefined}
        windowFrom={100}
        onRowActivate={() => undefined}
      />,
    );
    const moved = container.querySelector('tbody tr[data-row-key="S001"]') as HTMLElement;
    expect(moved).toBeInTheDocument();
    expect(moved).toHaveAttribute('aria-rowindex', '504');
    expect(moved).toHaveFocus();
  });

  it('moves focus to the table (not body) when a filter removes the focused stock', () => {
    const rows = makeRows(503);
    const { container, rerender } = render(
      <DataTable
        label="Stocks"
        columns={makeCols()}
        rows={rows}
        getKey={(r) => r.symbol}
        windowFrom={100}
        onRowActivate={() => undefined}
      />,
    );
    const s001 = container.querySelector('tbody tr[data-row-key="S001"]') as HTMLElement;
    act(() => {
      s001.focus();
    });
    expect(s001).toHaveFocus();

    // Filter out S001 while keeping 502 rows.
    rerender(
      <DataTable
        label="Stocks"
        columns={makeCols()}
        rows={rows.slice(1)}
        getKey={(r) => r.symbol}
        windowFrom={100}
        onRowActivate={() => undefined}
      />,
    );
    const table = screen.getByRole('table', { name: 'Stocks' });
    expect(table).toHaveFocus();
    expect(document.body).not.toHaveFocus();
  });

  it('keeps focus when a filter takes the list under the threshold, on the same stock or else the table, never another stock', () => {
    const rows = makeRows(503);
    const table = (shown: Row[]) => (
      <DataTable label="Stocks" columns={makeCols()} rows={shown} getKey={(r) => r.symbol} windowFrom={100} onRowActivate={() => undefined} />
    );
    const { rerender } = render(table(rows));
    act(() => screen.getByRole('button', { name: 'Star S003' }).focus());
    rerender(table(rows.slice(0, 40)));
    expect(screen.getByRole('button', { name: 'Star S003' })).toHaveFocus();

    rerender(table(rows));
    act(() => screen.getByRole('button', { name: 'Star S003' }).focus());
    rerender(table(rows.slice(10, 40)));
    expect(screen.getByRole('table', { name: 'Stocks' })).toHaveFocus();
  });

  it('keeps focus on the same stock when clearing a filter takes the list over the threshold', () => {
    const rows = makeRows(503);
    const table = (shown: Row[]) => (
      <DataTable label="Stocks" columns={makeCols()} rows={shown} getKey={(r) => r.symbol} windowFrom={100} onRowActivate={() => undefined} />
    );
    const { container, rerender } = render(table(rows.slice(300, 340)));
    act(() => (container.querySelector('tbody tr[data-row-key="S310"]') as HTMLElement).focus());
    rerender(table(rows));
    expect(container.querySelector('tbody tr[data-row-key="S310"]')).toHaveFocus();
  });

  it('keeps focus through many random filters that take the list over and under the threshold', () => {
    const rows = makeRows(130);
    const table = (shown: Row[]) => (
      <DataTable label="Stocks" columns={makeCols()} rows={shown} getKey={(r) => r.symbol} windowFrom={100} onRowActivate={() => undefined} />
    );
    // A fixed sequence, so a failure can be repeated.
    let seed = 7;
    const next = (below: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * below);
    };
    const { container, rerender } = render(table(rows));
    const lost: string[] = [];
    for (let round = 0; round < 25; round += 1) {
      rerender(table(rows));
      let long = true;
      const steps: string[] = [];
      for (let step = 0; step < 6; step += 1) {
        const drawn = [...container.querySelectorAll<HTMLElement>('tbody tr')].filter((row) => row.tabIndex === 0);
        if (step === 0 || next(2) === 0) {
          const row = drawn[next(drawn.length)];
          act(() => row?.focus());
          steps.push(`focus ${row?.dataset.rowKey}`);
        }
        const from = next(110);
        long = !long;
        rerender(table(long ? rows : rows.slice(from, from + 20)));
        steps.push(long ? 'all' : `${from}+20`);
        if (document.activeElement === document.body) {
          lost.push(steps.join(', '));
          break;
        }
      }
    }
    expect(lost).toEqual([]);
  });

  it('starts at the top when a filter takes a scrolled list under the threshold', () => {
    const rows = makeRows(503);
    const table = (shown: Row[], key: string) => (
      <DataTable label="Stocks" columns={makeCols()} rows={shown} getKey={(r) => r.symbol} windowFrom={100} resetScrollKey={key} onRowActivate={() => undefined} />
    );
    const { rerender } = render(table(rows, ''));
    const scroller = screen.getByRole('table', { name: 'Stocks' }).parentElement as HTMLElement;
    scroller.scrollTop = 4000;
    rerender(table(rows.slice(0, 40), 'tech'));
    expect(scroller.scrollTop).toBe(0);
  });

  it('does not take focus back after the person has left the row', () => {
    const rows = makeRows(503);
    const table = (shown: Row[]) => (
      <DataTable label="Stocks" columns={makeCols()} rows={shown} getKey={(r) => r.symbol} windowFrom={100} onRowActivate={() => undefined} />
    );
    const { rerender } = render(table(rows));
    const star = screen.getByRole('button', { name: 'Star S003' });
    act(() => star.focus());
    act(() => star.blur());
    rerender(table([...rows].reverse()));
    expect(document.body).toHaveFocus();
  });
});
