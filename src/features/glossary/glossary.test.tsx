import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrefsController, type PrefsController } from '../../lib/prefs/controller';
import type { PrefsStore } from '../../lib/prefs/store';
import { PrefsContext } from '../../lib/prefs/usePref';
import { Explain } from './Explain';
import { TERMS, type TermId } from './terms';

// Section 8.8, in its order. A term added or dropped in terms.ts must change this list on purpose.
const EXPECTED_TERMS = [
  'close',
  'day_change',
  'vs_nifty',
  'range_52w',
  'volume',
  'delivery_pct',
  'delivery_spike',
  'rsi_14',
  'sma',
  'ema',
  'golden_cross',
  'macd',
  'bollinger_bands',
  'atr_14',
  'volatility_20d',
  'piotroski',
  'magic_formula',
  'pe',
  'pb',
  'eps',
  'market_cap',
  'dividend_yield',
  'profit_margin',
  'debt_equity',
  'nav',
  'annualised_yield',
  'worst_fall',
  'sentiment_score',
  'model_estimate',
  'baseline',
  'direction_accuracy',
] as const satisfies readonly TermId[];

const emptyStore: PrefsStore = {
  get: async () => ({ value: null, version: 0 }),
  put: async (_key, _value, version) => version + 1,
};

let controller: PrefsController | null = null;

function mount(ui: ReactElement, options: { explanations?: boolean } = {}) {
  controller = createPrefsController(emptyStore);
  if (options.explanations === false) controller.update('prefs', (p) => ({ ...p, explanations: false }));
  return render(<PrefsContext.Provider value={controller}>{ui}</PrefsContext.Provider>);
}

afterEach(() => {
  controller?.dispose();
  controller = null;
  vi.useRealTimers();
});

describe('glossary terms', () => {
  it('covers exactly the terms of section 8.8 plus the new indicators', () => {
    expect(Object.keys(TERMS).sort()).toEqual([...EXPECTED_TERMS].sort());
    expect(EXPECTED_TERMS).toHaveLength(31);
  });

  it('every TermId has meaning under 200 chars', () => {
    for (const [id, term] of Object.entries(TERMS)) {
      expect(term.label.trim(), id).not.toBe('');
      expect(term.meaning.length, id).toBeGreaterThan(20);
      expect(term.meaning.length, id).toBeLessThan(200);
    }
  });

  it('rsi read() wording at 71.2 mentions 70', () => {
    const text = TERMS.rsi_14.read?.(71.2) ?? '';
    expect(text).toContain('71.2');
    expect(text).toContain('70');
    expect(text).toMatch(/stretched/);
  });

  it('rsi read() says something different below 30 and in between', () => {
    expect(TERMS.rsi_14.read?.(24.3)).toContain('30');
    expect(TERMS.rsi_14.read?.(24.3)).toMatch(/fallen/);
    const middle = TERMS.rsi_14.read?.(52) ?? '';
    expect(middle).toContain('30');
    expect(middle).toContain('70');
    // Exactly on the line is not "above" it.
    expect(TERMS.rsi_14.read?.(70)).not.toMatch(/stretched/);
  });

  it('rsi read() judges the figure as printed', () => {
    // 70.04 prints as 70.0, which is not above 70; 70.06 prints as 70.1, which is.
    expect(TERMS.rsi_14.read?.(70.04)).not.toMatch(/stretched|above/);
    expect(TERMS.rsi_14.read?.(70.06)).toMatch(/^70\.1 is above 70/);
    expect(TERMS.rsi_14.read?.(29.96)).not.toMatch(/oversold|below/);
    expect(TERMS.rsi_14.read?.(29.94)).toMatch(/^29\.9 is below 30/);
    expect(TERMS.rsi_14.read?.(29.94)).toContain('oversold');
  });

  it('delivery_spike quotes the contract rule verbatim', () => {
    expect(TERMS.delivery_spike.meaning).toContain('Delivery % at least 1.5 times its 20-session average.');
  });

  it('model_estimate ends with "Not financial advice."', () => {
    expect(TERMS.model_estimate.meaning.endsWith('Not financial advice.')).toBe(true);
  });

  it('readings use the format helpers and the true minus', () => {
    expect(TERMS.delivery_spike.read?.(1.84)).toBe('Delivery was 1.8 times its 20-session average.');
    expect(TERMS.day_change.read?.(1.24)).toBe('Up 1.24% from the previous close.');
    expect(TERMS.day_change.read?.(-0.4)).toBe('Down 0.40% from the previous close.');
    expect(TERMS.day_change.read?.(0)).toBe('Unchanged from the previous close.');
    expect(TERMS.vs_nifty.read?.(1.2)).toBe('Ahead of the Nifty 50 by 1.20 percentage points.');
    expect(TERMS.vs_nifty.read?.(-3.456)).toBe('Behind the Nifty 50 by 3.46 percentage points.');
    expect(TERMS.vs_nifty.read?.(0)).toBe('Level with the Nifty 50.');
    expect(TERMS.range_52w.read?.(0.874)).toBe('The latest close is 87% of the way from the 52-week low to the high.');
    expect(TERMS.direction_accuracy.read?.(54.26)).toBe('54.3% of its counted guesses got the direction right.');
  });
});

describe('<Explain>', () => {
  it('is a button that keeps the label as its name and does not claim to be a dialog trigger', () => {
    mount(<Explain term="rsi_14">RSI 14</Explain>);
    const trigger = screen.getByRole('button', { name: 'RSI 14' });
    expect(trigger).toHaveAttribute('type', 'button');
    // The popover never takes focus, so "dialog" would promise a move that does not happen.
    expect(trigger).not.toHaveAttribute('aria-haspopup');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('popover opens on focus and closes on Escape', async () => {
    const user = userEvent.setup();
    mount(<Explain term="rsi_14" value={71.2}>RSI 14</Explain>);
    await user.tab();
    const trigger = screen.getByRole('button', { name: 'RSI 14' });
    expect(trigger).toHaveFocus();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(TERMS.rsi_14.label);
    expect(dialog).toHaveTextContent(TERMS.rsi_14.meaning);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    // The description is the meaning and the reading; the label is the name, so it is not read twice.
    expect(trigger).toHaveAccessibleDescription(`${TERMS.rsi_14.meaning} ${TERMS.rsi_14.read?.(71.2)}`);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    // Focus stays on (or returns to) the trigger, and does not reopen it.
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Escape with focus inside the popover returns focus to the trigger', async () => {
    const user = userEvent.setup();
    mount(<Explain term="rsi_14">RSI 14</Explain>);
    await user.tab();
    const dialog = await screen.findByRole('dialog');
    act(() => dialog.focus());
    expect(dialog).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'RSI 14' })).toHaveFocus();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the reading when the term has one and the value is finite', async () => {
    const user = userEvent.setup();
    mount(<Explain term="rsi_14" value={71.2}>RSI 14</Explain>);
    await user.tab();
    expect(await screen.findByRole('dialog')).toHaveTextContent(TERMS.rsi_14.read?.(71.2) ?? 'missing');
  });

  it.each([
    ['no value', undefined],
    ['null', null],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
  ])('shows no reading for %s', async (_name, value) => {
    const user = userEvent.setup();
    mount(<Explain term="rsi_14" value={value}>RSI 14</Explain>);
    await user.tab();
    const dialog = await screen.findByRole('dialog');
    // The label and the meaning, and nothing after them.
    expect(dialog.querySelectorAll('p')).toHaveLength(2);
    expect(dialog).not.toHaveTextContent('stretched');
  });

  it('shows no reading for a term that has none, even with a value', async () => {
    const user = userEvent.setup();
    mount(<Explain term="volume" value={12345}>Volume</Explain>);
    await user.tab();
    const dialog = await screen.findByRole('dialog');
    // The label and the meaning, and nothing after them.
    expect(dialog.querySelectorAll('p')).toHaveLength(2);
    expect(dialog).not.toHaveTextContent('12345');
  });

  it('click opens it and a second click closes it, with no flicker from the focus the click causes', async () => {
    const user = userEvent.setup();
    mount(<Explain term="volume">Volume</Explain>);
    const trigger = screen.getByRole('button', { name: 'Volume' });
    await user.click(trigger);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(trigger);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Enter opens it from the keyboard once Escape has closed it', async () => {
    const user = userEvent.setup();
    mount(<Explain term="volume">Volume</Explain>);
    await user.tab();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('Enter on a popover that focus already opened leaves it open; Escape closes it and Enter opens it again', async () => {
    const user = userEvent.setup();
    mount(<Explain term="volume">Volume</Explain>);
    await user.tab();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard(' ');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('Tab away closes it', async () => {
    const user = userEvent.setup();
    mount(
      <>
        <Explain term="volume">Volume</Explain>
        <button type="button">Next</button>
      </>,
    );
    await user.tab();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a tap (touch pointer) opens it and ignores hover', async () => {
    mount(<Explain term="volume">Volume</Explain>);
    const trigger = screen.getByRole('button', { name: 'Volume' });
    fireEvent.pointerOver(trigger, { pointerType: 'touch' });
    fireEvent.pointerEnter(trigger, { pointerType: 'touch' });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 450));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.pointerDown(trigger, { pointerType: 'touch' });
    fireEvent.click(trigger, { detail: 1 });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  describe('hover', () => {
    // Fake timers and user-event do not mix under vitest (Testing Library only drives jest's clock), so these
    // events are sent by hand. pointerEnter and pointerLeave are what the browser sends for a mouse.
    const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
    const tap = (element: HTMLElement) => {
      fireEvent.pointerDown(element, { pointerType: 'mouse' });
      fireEvent.click(element, { detail: 1 });
    };

    beforeEach(() => {
      vi.useFakeTimers();
    });

    it('opens after 400 ms, not before', () => {
      mount(<Explain term="volume">Volume</Explain>);
      const trigger = screen.getByRole('button', { name: 'Volume' });
      fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
      advance(399);
      expect(screen.queryByRole('dialog')).toBeNull();
      advance(1);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      // Hover never takes focus from wherever it was.
      expect(trigger).not.toHaveFocus();
    });

    it('never opens when the pointer leaves before 400 ms', () => {
      mount(<Explain term="volume">Volume</Explain>);
      const trigger = screen.getByRole('button', { name: 'Volume' });
      fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
      advance(300);
      fireEvent.pointerLeave(trigger, { pointerType: 'mouse' });
      advance(1000);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('closes 150 ms after the pointer leaves', () => {
      mount(<Explain term="volume">Volume</Explain>);
      const trigger = screen.getByRole('button', { name: 'Volume' });
      fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
      advance(400);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      fireEvent.pointerLeave(trigger, { pointerType: 'mouse' });
      advance(149);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      advance(1);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('stays open while the pointer moves from the trigger into the popover', () => {
      mount(<Explain term="volume">Volume</Explain>);
      const trigger = screen.getByRole('button', { name: 'Volume' });
      fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
      advance(400);
      const dialog = screen.getByRole('dialog');
      fireEvent.pointerLeave(trigger, { pointerType: 'mouse' });
      advance(100);
      fireEvent.pointerEnter(dialog, { pointerType: 'mouse' });
      advance(1000);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      fireEvent.pointerLeave(dialog, { pointerType: 'mouse' });
      advance(149);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      advance(1);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('Escape closes a hover-opened popover and leaves focus in the field the user was typing in', () => {
      mount(
        <>
          <input aria-label="Search" />
          <Explain term="volume">Volume</Explain>
        </>,
      );
      const input = screen.getByRole('textbox', { name: 'Search' });
      act(() => input.focus());
      fireEvent.pointerEnter(screen.getByRole('button', { name: 'Volume' }), { pointerType: 'mouse' });
      advance(400);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(input).toHaveFocus();
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(input).toHaveFocus();
    });

    it('hovering A then B leaves only B open', () => {
      mount(
        <>
          <Explain term="volume">Volume</Explain> <Explain term="close">Close</Explain>
        </>,
      );
      const a = screen.getByRole('button', { name: 'Volume' });
      const b = screen.getByRole('button', { name: 'Close' });
      fireEvent.pointerEnter(a, { pointerType: 'mouse' });
      advance(400);
      expect(screen.getByRole('dialog')).toHaveTextContent(TERMS.volume.meaning);
      fireEvent.pointerLeave(a, { pointerType: 'mouse' });
      fireEvent.pointerEnter(b, { pointerType: 'mouse' });
      advance(150);
      expect(screen.queryByRole('dialog')).toBeNull();
      advance(250);
      const dialogs = screen.getAllByRole('dialog');
      expect(dialogs).toHaveLength(1);
      expect(dialogs[0]).toHaveTextContent(TERMS.close.meaning);
      expect(dialogs[0]).not.toHaveTextContent(TERMS.volume.meaning);
    });

    it('leaves no timer, error or warning behind when it unmounts mid-hover', () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { unmount } = mount(<Explain term="volume">Volume</Explain>);
      const trigger = screen.getByRole('button', { name: 'Volume' });
      fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
      advance(1000);
      expect(errors).not.toHaveBeenCalled();
      expect(warnings).not.toHaveBeenCalled();
      errors.mockRestore();
      warnings.mockRestore();
    });

    it('a mouse click on a hover-opened popover closes it (touch and mouse clicks toggle)', () => {
      mount(<Explain term="volume">Volume</Explain>);
      const trigger = screen.getByRole('button', { name: 'Volume' });
      fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
      advance(400);
      tap(trigger);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('does not open on hover when explanations are off, but a click still does', () => {
      mount(<Explain term="volume">Volume</Explain>, { explanations: false });
      const trigger = screen.getByRole('button', { name: 'Volume' });
      fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
      advance(2000);
      expect(screen.queryByRole('dialog')).toBeNull();
      tap(trigger);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
  });

  describe('explanations pref', () => {
    it('shows a dotted underline while on', () => {
      mount(<Explain term="volume">Volume</Explain>);
      const trigger = screen.getByRole('button', { name: 'Volume' });
      expect(trigger).toHaveAttribute('data-explain', 'on');
      const style = getComputedStyle(trigger);
      expect(style.textDecorationLine).toBe('underline');
      expect(style.textDecorationStyle).toBe('dotted');
    });

    it('underline hidden when explanations are off but popover still reachable by focus', async () => {
      const user = userEvent.setup();
      mount(<Explain term="volume">Volume</Explain>, { explanations: false });
      const trigger = screen.getByRole('button', { name: 'Volume' });
      expect(trigger).toHaveAttribute('data-explain', 'off');
      expect(getComputedStyle(trigger).textDecorationLine).toBe('none');
      expect(getComputedStyle(trigger).textDecorationLine).not.toBe('underline');

      await user.tab();
      expect(trigger).toHaveFocus();
      expect(await screen.findByRole('dialog')).toHaveTextContent(TERMS.volume.meaning);
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
      await user.keyboard('{Enter}');
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('looks like the text around it: it inherits the font and has no button chrome', () => {
      mount(<Explain term="volume">Volume</Explain>);
      const style = getComputedStyle(screen.getByRole('button', { name: 'Volume' }));
      expect(style.borderTopWidth).toMatch(/^0(px)?$/);
      expect(style.backgroundColor).toMatch(/^(transparent|rgba\(0, 0, 0, 0\))?$/);
      expect(style.paddingTop).toMatch(/^0(px)?$/);
    });
  });
});
