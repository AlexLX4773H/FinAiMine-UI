import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Harness } from '../../test/harness';
import type { Bar } from './bars';
import { Toolbar } from './Toolbar';

function history(from: string, to: string): Bar[] {
  const out: Bar[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += 86_400_000) {
    out.push({
      date: new Date(t).toISOString().slice(0, 10),
      open: 1,
      high: 2,
      low: 1,
      close: 2,
      volume: 1,
      delivery_pct: null,
      delivery_spike: false,
      avg_sentiment: null,
      news_count: null,
    });
  }
  return out;
}

function setup(over: Partial<Parameters<typeof Toolbar>[0]> = {}) {
  const props = {
    bars: history('2025-10-09', '2026-12-09'), // 14 months
    range: '6M' as const,
    onRange: vi.fn(),
    interval: 'D' as const,
    onInterval: vi.fn(),
    type: 'candles' as const,
    onType: vi.fn(),
    fullscreen: false,
    canFullscreen: true,
    onFullscreen: vi.fn(),
    ...over,
  };
  render(
    <Harness>
      <Toolbar {...props} />
    </Harness>,
  );
  return props;
}

describe('Toolbar', () => {
  it('marks the current range and changes it on a click', async () => {
    const props = setup();
    const ranges = screen.getByRole('radiogroup', { name: 'Range' });
    expect(within(ranges).getByRole('radio', { name: '6M' })).toBeChecked();
    await userEvent.click(within(ranges).getByRole('radio', { name: '1M' }));
    expect(props.onRange).toHaveBeenCalledWith('1M');
  });

  it('disables a range the history does not cover and says why', async () => {
    const props = setup();
    const ranges = screen.getByRole('radiogroup', { name: 'Range' });
    const threeYears = within(ranges).getByRole('radio', { name: '3Y' });
    expect(threeYears).toBeDisabled();
    expect(threeYears).toHaveAttribute('title', 'Only 14 months of history');
    expect(within(ranges).getByRole('radio', { name: '1Y' })).toBeEnabled();
    await userEvent.click(threeYears);
    expect(props.onRange).not.toHaveBeenCalled();
  });

  it('switches the interval', async () => {
    const props = setup();
    const interval = screen.getByRole('radiogroup', { name: 'Interval' });
    expect(within(interval).getByRole('radio', { name: 'Daily' })).toBeChecked();
    await userEvent.click(within(interval).getByRole('radio', { name: 'Weekly' }));
    expect(props.onInterval).toHaveBeenCalledWith('W');
    await userEvent.click(within(interval).getByRole('radio', { name: 'Monthly' }));
    expect(props.onInterval).toHaveBeenLastCalledWith('M');
  });

  it('picks a chart type from a menu', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: /Chart type/ }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Area' }));
    expect(props.onType).toHaveBeenCalledWith('area');
  });

  it('names the chart type that is showing', () => {
    setup({ type: 'line' });
    expect(screen.getByRole('button', { name: 'Chart type: Line' })).toBeInTheDocument();
  });

  it('keeps undo and redo off with a reason, and still reachable from the keyboard', async () => {
    setup();
    expect(screen.getByRole('button', { name: 'Redo' })).toHaveAttribute('aria-disabled', 'true');
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toHaveAttribute('aria-disabled', 'true');
    undo.focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Coming in a later release');
  });

  it('toggles fullscreen and reports its state', async () => {
    const props = setup();
    const button = screen.getByRole('button', { name: 'Fullscreen' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button);
    expect(props.onFullscreen).toHaveBeenCalledOnce();
  });

  it('shows fullscreen as pressed while it is on', () => {
    setup({ fullscreen: true });
    expect(screen.getByRole('button', { name: 'Fullscreen' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('turns fullscreen off where the browser cannot do it', () => {
    setup({ canFullscreen: false });
    expect(screen.getByRole('button', { name: 'Fullscreen' })).toHaveAttribute('aria-disabled', 'true');
  });
});
