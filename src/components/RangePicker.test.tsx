import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Harness } from '../test/harness';
import { RangePicker, type RangePickerOption } from './RangePicker';

const OPTIONS: ReadonlyArray<RangePickerOption<'1W' | '1M' | '1Y' | '5Y'>> = [
  { value: '1W', label: '1W' },
  { value: '1M', label: '1M' },
  { value: '1Y', label: '1Y' },
  { value: '5Y', label: '5Y', unavailable: 'Only 14 months of history' },
];

describe('RangePicker', () => {
  it('segmented form lets keyboard reach unavailable options with their reason and refuses selection', async () => {
    const onValueChange = vi.fn();
    render(
      <Harness>
        <RangePicker label="Range" value="1M" onValueChange={onValueChange} options={OPTIONS} compact={false} />
      </Harness>,
    );
    const group = screen.getByRole('radiogroup', { name: 'Range' });
    const fiveY = within(group).getByRole('radio', { name: '5Y' });
    expect(fiveY).toHaveAttribute('aria-disabled', 'true');
    expect(fiveY).not.toBeDisabled();
    fiveY.focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Only 14 months of history');
    await userEvent.keyboard('{Enter}');
    await userEvent.click(fiveY);
    expect(onValueChange).not.toHaveBeenCalled();
    await userEvent.click(within(group).getByRole('radio', { name: '1Y' }));
    expect(onValueChange).toHaveBeenCalledWith('1Y');
  });

  it('dropdown form keeps unavailable options keyboard-reachable with their reason, refuses selection, and returns focus', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onValueChange = vi.fn();
    const user = userEvent.setup();
    render(
      <Harness>
        <RangePicker
          label="Range"
          value="1M"
          onValueChange={onValueChange}
          options={OPTIONS}
          compact
          portalContainer={host}
        />
      </Harness>,
    );
    const trigger = screen.getByRole('button', { name: 'Range: 1M' });
    await user.click(trigger);
    const menu = within(host).getByRole('menu');
    const items = within(menu).getAllByRole('menuitemradio');
    expect(items).toHaveLength(4);
    expect(items[1]).toHaveAttribute('aria-checked', 'true');
    const fiveY = items[3];
    expect(fiveY).toHaveAttribute('aria-disabled', 'true');
    expect(fiveY).toHaveTextContent('Only 14 months of history');

    // Opening via click focuses the menu content first; four ArrowDowns reach the 4th item (5Y),
    // which stays reachable by keyboard even though it is unavailable.
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(fiveY).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(within(host).getByRole('menu')).toBeInTheDocument();

    // Selecting an available item updates and returns focus to the trigger.
    await user.keyboard('{ArrowUp}{Enter}');
    expect(onValueChange).toHaveBeenCalledWith('1Y');
    expect(within(host).queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();

    // Escape closes and returns focus to trigger.
    await user.click(trigger);
    expect(within(host).getByRole('menu')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    host.remove();
  });
});
