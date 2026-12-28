import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

function base(over: Partial<Parameters<typeof Toolbar>[0]> = {}) {
  return {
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
    canUndo: false,
    canRedo: false,
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    ...over,
  };
}

function setup(over: Partial<Parameters<typeof Toolbar>[0]> = {}) {
  const props = base(over);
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

  it('turns off a range the history does not cover, keeps it reachable, and says why', async () => {
    const props = setup();
    const ranges = screen.getByRole('radiogroup', { name: 'Range' });
    const threeYears = within(ranges).getByRole('radio', { name: '3Y' });
    expect(threeYears).toHaveAttribute('aria-disabled', 'true');
    expect(threeYears).not.toBeDisabled();
    expect(within(ranges).getByRole('radio', { name: '1Y' })).not.toHaveAttribute('aria-disabled');
    threeYears.focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Only 14 months of history');
    await userEvent.keyboard('{Enter}');
    await userEvent.click(threeYears);
    expect(props.onRange).not.toHaveBeenCalled();
  });

  it('gives each unavailable range the same reason', async () => {
    setup();
    const ranges = screen.getByRole('radiogroup', { name: 'Range' });
    within(ranges).getByRole('radio', { name: '5Y' }).focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Only 14 months of history');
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

  it('turns off weekly and monthly bars on 1W/2W and monthly bars on 1M while keeping them focusable with reasons', async () => {
    const props = setup({ range: '1W' });
    const interval = screen.getByRole('radiogroup', { name: 'Interval' });
    const weekly = within(interval).getByRole('radio', { name: 'Weekly' });
    const monthly = within(interval).getByRole('radio', { name: 'Monthly' });
    expect(weekly).toHaveAttribute('aria-disabled', 'true');
    expect(monthly).toHaveAttribute('aria-disabled', 'true');
    weekly.focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Weekly bars need 1 month or more');
    await userEvent.click(weekly);
    await userEvent.click(monthly);
    expect(props.onInterval).not.toHaveBeenCalled();

    const view = render(
      <Harness>
        <Toolbar {...base({ range: '1M' })} />
      </Harness>,
    );
    const intervals = view.container.querySelectorAll('[role="radiogroup"][aria-label="Interval"]');
    const second = intervals[intervals.length - 1] as HTMLElement;
    expect(within(second).getByRole('radio', { name: 'Weekly' })).not.toHaveAttribute('aria-disabled');
    const monthOn1M = within(second).getByRole('radio', { name: 'Monthly' });
    expect(monthOn1M).toHaveAttribute('aria-disabled', 'true');
    monthOn1M.focus();
    const tips = await screen.findAllByRole('tooltip');
    expect(tips.some((t) => t.textContent?.includes('Monthly bars need 2 months or more'))).toBe(true);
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

  it('keeps undo and redo off with a reason while there is nothing to go back to, and still reachable from the keyboard', async () => {
    const props = setup();
    const redo = screen.getByRole('button', { name: 'Redo' });
    expect(redo).toHaveAttribute('aria-disabled', 'true');
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toHaveAttribute('aria-disabled', 'true');
    undo.focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Nothing to undo');
    await userEvent.click(undo);
    await userEvent.click(redo);
    expect(props.onUndo).not.toHaveBeenCalled();
    expect(props.onRedo).not.toHaveBeenCalled();
  });

  it('undoes and redoes when there is something to go back to', async () => {
    const props = setup({ canUndo: true, canRedo: true });
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).not.toHaveAttribute('aria-disabled');
    await userEvent.click(undo);
    await userEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(props.onUndo).toHaveBeenCalledOnce();
    expect(props.onRedo).toHaveBeenCalledOnce();
    undo.focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Undo (Ctrl Z)');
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

  it('draws its menu and tooltips inside the element it is given, so they show in fullscreen', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    setup({ portalContainer: host });
    await userEvent.click(screen.getByRole('button', { name: /Chart type/ }));
    expect(within(host).getByRole('menu')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    screen.getByRole('button', { name: 'Undo' }).focus();
    // The chart type button's own tooltip may still be up, as focus came back to it: look for undo's among them.
    await waitFor(() => expect(within(host).getAllByRole('tooltip').map((t) => t.textContent)).toContain('Nothing to undo'));
    host.remove();
  });

  it('turns fullscreen off where the browser cannot do it', () => {
    setup({ canFullscreen: false });
    expect(screen.getByRole('button', { name: 'Fullscreen' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('has no overflow menu while the drawing tools are shown, and says in one when they are not', async () => {
    const view = render(
      <Harness>
        <Toolbar {...base()} />
      </Harness>,
    );
    expect(screen.queryByRole('button', { name: 'More' })).not.toBeInTheDocument();
    view.unmount();
    setup({ drawingToolsHidden: true });
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByText('Drawing tools need a larger screen.')).toBeInTheDocument();
  });

  describe('when the bar is narrower than the buttons need', () => {
    /** jsdom has no layout: say how wide the toolbar's container is. */
    const barWidth = (px: number) => vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(px);
    afterEach(() => vi.restoreAllMocks());

    it('moves undo and redo into the overflow menu, with their shortcuts, and keeps fullscreen out', async () => {
      barWidth(700);
      const props = setup({ canUndo: true, canRedo: false });
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Redo' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Fullscreen' })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'More' }));
      const undo = screen.getByRole('menuitem', { name: /Undo/ });
      expect(undo).toHaveTextContent('Ctrl Z');
      expect(undo).toHaveAttribute('aria-keyshortcuts', 'Control+Z');
      expect(screen.getByRole('menuitem', { name: /Redo/ })).toHaveTextContent('Ctrl Shift Z');
      // Nothing to redo: the item is off, as the button was.
      expect(screen.getByRole('menuitem', { name: /Redo/ })).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(undo);
      expect(props.onUndo).toHaveBeenCalledOnce();
      expect(props.onRedo).not.toHaveBeenCalled();
    });

    it('under the compact width, the layout button and undo and redo are in More, and the layout menu is opened from there', async () => {
      barWidth(852);
      const onOpenChange = vi.fn();
      const slots: Array<{ compact: boolean; open: boolean | undefined }> = [];
      setup({
        canUndo: true,
        layouts: (slot) => {
          slots.push({ compact: slot.compact, open: slot.open });
          return (
            <button type="button" data-testid="layouts" onClick={() => onOpenChange(true)}>
              layouts {slot.compact ? 'anchor' : 'button'} {String(slot.open)}
            </button>
          );
        },
      });
      expect(slots[slots.length - 1]).toEqual({ compact: true, open: false });
      // Not in the toolbar's own row: inside the end group, over More.
      expect(screen.getByTestId('layouts').closest('[data-chart-toolbar] > div')).not.toBeNull();
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'More' }));
      const layout = screen.getByRole('menuitem', { name: 'Layout…' });
      expect(layout).toHaveAttribute('aria-haspopup', 'menu');
      expect(screen.getByRole('menuitem', { name: /Undo/ })).toHaveTextContent('Ctrl Z');
      expect(screen.getByRole('menuitem', { name: /Redo/ })).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+Z Control+Y');
      await userEvent.click(layout);
      // The menu has closed and handed focus over, and then the layout menu is told to open.
      await waitFor(() => expect(slots[slots.length - 1]).toEqual({ compact: true, open: true }));
    });

    it('keeps the layout button on the bar from the compact width up', () => {
      barWidth(1000);
      const slots: boolean[] = [];
      setup({
        layouts: (slot) => {
          slots.push(slot.compact);
          return <button type="button">Layout</button>;
        },
      });
      expect(slots.every((compact) => !compact)).toBe(true);
      expect(screen.getByRole('button', { name: 'Layout' })).toBeInTheDocument();
    });

    it("a fund's bar keeps its layout button on the bar at the same width", () => {
      barWidth(852);
      setup({
        reduced: true,
        layouts: (slot) => <button type="button">{slot.compact ? 'in menu' : 'Layout'}</button>,
      });
      expect(screen.getByRole('button', { name: 'Layout' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    });

    it('on a phone, leaves the ranges and one overflow menu in the first row: chart type and fullscreen move into the menu', async () => {
      barWidth(366);
      const props = setup({ canUndo: true });
      expect(screen.queryByRole('button', { name: /^Chart type/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Fullscreen' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
      expect(document.querySelector('[data-chart-toolbar]')).toHaveAttribute('data-phone', 'true');
      await userEvent.click(screen.getByRole('button', { name: 'More' }));
      expect(screen.getByRole('menuitemradio', { name: 'Candles' })).toBeChecked();
      await userEvent.click(screen.getByRole('menuitemradio', { name: 'Line' }));
      expect(props.onType).toHaveBeenCalledWith('line');
      await userEvent.click(screen.getByRole('button', { name: 'More' }));
      await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Fullscreen' }));
      expect(props.onFullscreen).toHaveBeenCalledOnce();
      await userEvent.click(screen.getByRole('button', { name: 'More' }));
      expect(screen.getByRole('menuitem', { name: /Undo/ })).toBeInTheDocument();
    });

    it('on a phone, a fund bar (no chart type) keeps the other items in the menu', async () => {
      barWidth(366);
      setup({ reduced: true });
      await userEvent.click(screen.getByRole('button', { name: 'More' }));
      expect(screen.queryByRole('menuitemradio', { name: 'Candles' })).not.toBeInTheDocument();
      expect(screen.getByRole('menuitemcheckbox', { name: 'Fullscreen' })).toBeInTheDocument();
    });

    it('keeps them on the bar when it is wide enough', () => {
      barWidth(1000);
      setup();
      expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'More' })).not.toBeInTheDocument();
    });

    it('switches the ranges to a dropdown below the range threshold and keeps Segmented above it', async () => {
      barWidth(1200);
      const props = setup();
      expect(screen.queryByRole('radiogroup', { name: 'Range' })).not.toBeInTheDocument();
      const trigger = screen.getByRole('button', { name: 'Range: 6M' });
      await userEvent.click(trigger);
      const threeY = screen.getByRole('menuitemradio', { name: /3Y/ });
      expect(threeY).toHaveAttribute('aria-disabled', 'true');
      expect(threeY).toHaveTextContent('Only 14 months of history');
      await userEvent.click(screen.getByRole('menuitemradio', { name: '1Y' }));
      expect(props.onRange).toHaveBeenCalledWith('1Y');
    });

    it('keeps the full Segmented control when the bar is wide enough', () => {
      barWidth(1300);
      setup();
      expect(screen.getByRole('radiogroup', { name: 'Range' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Range:/ })).not.toBeInTheDocument();
    });

    it('follows the bar as it is resized', async () => {
      const width = barWidth(1000);
      let notify: () => void = () => undefined;
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(cb: () => void) {
            notify = cb;
          }
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
      setup();
      expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
      width.mockReturnValue(900);
      await act(async () => notify());
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
      vi.unstubAllGlobals();
    });
  });
});
