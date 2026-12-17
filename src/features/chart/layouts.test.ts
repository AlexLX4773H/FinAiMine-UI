import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULTS, type ChartLayout, type LayoutsState } from '../../lib/prefs/schema';
import { PrefsContext } from '../../lib/prefs/usePref';
import { createMemoryStore, type MemoryStore } from '../../test/memoryStore';
import { LAYOUTS_UNREADABLE, NAME_REQUIRED, NAME_TOO_LONG, nameTaken, useLayouts } from './useLayouts';

const BUILT_IN = DEFAULTS.layouts.default;
const own = (patch: Partial<ChartLayout>): ChartLayout => ({ ...BUILT_IN, ...patch });
const MORNING = own({ type: 'line', range: '1Y' });
const WEEKLY = own({ interval: 'W', range: '5Y', compare: ['nifty50'] });

let store: MemoryStore;

beforeEach(() => {
  vi.useFakeTimers();
  store = createMemoryStore();
});

afterEach(() => vi.useRealTimers());

const wrapper = ({ children }: { children: ReactNode }) => createElement(PrefsContext.Provider, { value: store.controller }, children);

/** What the store holds under `layouts`, once the saving pause has passed. */
const saved = () => store.stored('layouts') as LayoutsState | null;
const settle = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Seeds what was saved before, then reads it the way the page does: the hook mounts once it is known. */
async function mount(initialSymbol: string, seed: Partial<LayoutsState> = {}) {
  if (Object.keys(seed).length > 0) store.seed('layouts', { ...DEFAULTS.layouts, ...seed });
  return mountRead(initialSymbol);
}

/** Mounts over whatever is in the store, as it is, however wrong it is. */
async function mountRead(initialSymbol: string) {
  // The page waits for the saved layouts to be read before the chart mounts; so does this.
  store.controller.subscribe('layouts', () => undefined);
  await settle(0);
  return renderHook(({ symbol }) => useLayouts(symbol), { wrapper, initialProps: { symbol: initialSymbol } });
}

describe('layouts', () => {
  it('new symbol uses default layout', async () => {
    const { result, rerender } = await mount('TCS', { default: MORNING, perSymbol: { INFY: WEEKLY } });
    expect(result.current.layout).toEqual(MORNING);
    rerender({ symbol: 'INFY' });
    expect(result.current.layout).toEqual(WEEKLY);
    rerender({ symbol: 'WIPRO' });
    expect(result.current.layout).toEqual(MORNING);
    // Showing a stock saves nothing: only a change does.
    await settle();
    expect(store.puts).toHaveLength(0);
  });

  it('uses the built-in default when no default has been saved', async () => {
    const { result } = await mount('TCS');
    expect(result.current.layout).toEqual(BUILT_IN);
  });

  it('changing chart saves per-symbol after debounce', async () => {
    const { result } = await mount('TCS');
    act(() => result.current.dispatch({ type: 'setRange', value: '1Y' }));
    await settle(999);
    expect(store.puts).toHaveLength(0);
    await settle(1);
    expect(store.puts).toHaveLength(1);
    expect(saved()?.perSymbol.TCS).toMatchObject({ range: '1Y', type: 'candles', interval: 'D' });
    // The default is not touched by a change on one stock.
    expect(saved()?.default).toEqual(BUILT_IN);
  });

  it('a burst of changes is one save of the last state', async () => {
    const { result } = await mount('TCS');
    act(() => result.current.dispatch({ type: 'setRange', value: '1Y' }));
    await settle(600);
    act(() => result.current.dispatch({ type: 'setType', value: 'area' }));
    await settle(999);
    expect(store.puts).toHaveLength(0);
    await settle(1);
    expect(store.puts).toHaveLength(1);
    expect(saved()?.perSymbol.TCS).toMatchObject({ range: '1Y', type: 'area' });
  });

  it('a pending save for the stock being left goes to that stock, not to the one shown next', async () => {
    const { result, rerender } = await mount('TCS', { default: MORNING });
    act(() => result.current.dispatch({ type: 'setRange', value: '3Y' }));
    // Half a second later, before the pause is up, the user moves on to another stock.
    await settle(500);
    rerender({ symbol: 'INFY' });
    expect(result.current.layout).toEqual(MORNING);
    expect(result.current.canUndo).toBe(false);
    await settle(1000);
    expect(saved()?.perSymbol.TCS).toMatchObject({ range: '3Y', type: 'line' });
    expect(saved()?.perSymbol.INFY).toBeUndefined();
    // And a change made on the new stock goes to the new stock.
    act(() => result.current.dispatch({ type: 'setType', value: 'area' }));
    await settle();
    expect(saved()?.perSymbol.INFY).toMatchObject({ type: 'area', range: '1Y' });
    expect(saved()?.perSymbol.TCS).toMatchObject({ type: 'line', range: '3Y' });
  });

  it('save as default affects symbols without own layout only', async () => {
    const { result, rerender } = await mount('TCS', { perSymbol: { INFY: WEEKLY } });
    act(() => result.current.dispatch({ type: 'setType', value: 'area' }));
    act(() => void result.current.saveAsDefault());
    await settle();
    expect(saved()?.default).toMatchObject({ type: 'area' });
    // A stock with a layout of its own keeps it.
    expect(saved()?.perSymbol.INFY).toEqual(WEEKLY);
    rerender({ symbol: 'INFY' });
    expect(result.current.layout).toEqual(WEEKLY);
    // One that has none follows the new default.
    rerender({ symbol: 'WIPRO' });
    expect(result.current.layout).toMatchObject({ type: 'area', range: '6M' });
    expect(saved()?.perSymbol.WIPRO).toBeUndefined();
  });

  it('save as default does not give the stock a layout of its own', async () => {
    const { result } = await mount('TCS');
    act(() => void result.current.saveAsDefault());
    await settle();
    expect(saved()?.perSymbol).toEqual({});
  });

  it('named layout apply/rename/delete', async () => {
    const { result } = await mount('TCS', { named: [{ name: 'Morning', layout: MORNING }] });
    act(() => result.current.dispatch({ type: 'setRange', value: '3M' }));
    let outcome = { ok: false } as ReturnType<typeof result.current.saveNamed>;
    act(() => {
      outcome = result.current.saveNamed('  Swing  ');
    });
    expect(outcome).toEqual({ ok: true });
    await settle();
    expect(saved()?.named.map((n) => n.name)).toEqual(['Morning', 'Swing']);
    expect(saved()?.named[1].layout).toMatchObject({ range: '3M' });

    act(() => result.current.applyNamed('Morning'));
    expect(result.current.layout).toEqual(MORNING);
    expect(result.current.activeNamed).toBe('Morning');
    await settle();
    // An applied layout is this stock's layout from then on.
    expect(saved()?.perSymbol.TCS).toEqual(MORNING);

    act(() => {
      outcome = result.current.renameNamed('Swing', 'Quarter');
    });
    expect(outcome).toEqual({ ok: true });
    expect(result.current.named.map((n) => n.name)).toEqual(['Morning', 'Quarter']);
    expect(result.current.named[1].layout).toMatchObject({ range: '3M' });

    act(() => result.current.deleteNamed('Morning'));
    await settle();
    expect(saved()?.named.map((n) => n.name)).toEqual(['Quarter']);
    // The chart keeps what it shows: deleting a name never changes the chart.
    expect(result.current.layout).toEqual(MORNING);
    expect(result.current.activeNamed).toBeNull();
  });

  it('keeps names trimmed and unique, whatever the case, and says why one is refused', async () => {
    const { result } = await mount('TCS', {
      named: [
        { name: 'Morning', layout: MORNING },
        { name: 'Weekly', layout: WEEKLY },
      ],
    });
    const save = (name: string) => {
      let outcome!: ReturnType<typeof result.current.saveNamed>;
      act(() => {
        outcome = result.current.saveNamed(name);
      });
      return outcome;
    };
    expect(save('')).toEqual({ ok: false, error: NAME_REQUIRED });
    expect(save('   ')).toEqual({ ok: false, error: NAME_REQUIRED });
    expect(save('morning')).toEqual({ ok: false, error: nameTaken('morning') });
    expect(save(' WEEKLY ')).toEqual({ ok: false, error: nameTaken('WEEKLY') });
    expect(result.current.named.map((n) => n.name)).toEqual(['Morning', 'Weekly']);

    const rename = (from: string, to: string) => {
      let outcome!: ReturnType<typeof result.current.renameNamed>;
      act(() => {
        outcome = result.current.renameNamed(from, to);
      });
      return outcome;
    };
    // Renaming onto another layout's name is refused, in any case; nothing changes.
    expect(rename('Weekly', 'MORNING')).toEqual({ ok: false, error: nameTaken('MORNING') });
    expect(rename('Weekly', '  ')).toEqual({ ok: false, error: NAME_REQUIRED });
    expect(result.current.named.map((n) => n.name)).toEqual(['Morning', 'Weekly']);
    // A layout may change the case of its own name.
    expect(rename('Weekly', ' weekly ')).toEqual({ ok: true });
    expect(result.current.named.map((n) => n.name)).toEqual(['Morning', 'weekly']);
    await settle();
    expect(saved()?.named.map((n) => n.name)).toEqual(['Morning', 'weekly']);
  });

  it('applying a named layout is one undo step', async () => {
    const { result } = await mount('TCS', { named: [{ name: 'Weekly', layout: WEEKLY }] });
    act(() => result.current.dispatch({ type: 'setType', value: 'area' }));
    const before = result.current.layout;
    act(() => result.current.applyNamed('Weekly'));
    expect(result.current.layout).toEqual(WEEKLY);
    act(() => result.current.undo());
    expect(result.current.layout).toBe(before);
    act(() => result.current.undo());
    expect(result.current.layout).toEqual(BUILT_IN);
    act(() => result.current.redo());
    act(() => result.current.redo());
    expect(result.current.layout).toEqual(WEEKLY);
    // Undo saves what it brings back, as any change does.
    act(() => result.current.undo());
    await settle();
    expect(saved()?.perSymbol.TCS).toEqual(before);
  });

  it('applying the layout the chart already has is not a step', async () => {
    const { result } = await mount('TCS', { named: [{ name: 'Same', layout: own({}) }] });
    act(() => result.current.applyNamed('Same'));
    expect(result.current.canUndo).toBe(false);
  });

  it('shows which named layout the chart matches', async () => {
    const { result } = await mount('TCS', {
      named: [
        { name: 'Morning', layout: MORNING },
        { name: 'Weekly', layout: WEEKLY },
      ],
    });
    expect(result.current.activeNamed).toBeNull();
    act(() => result.current.applyNamed('Weekly'));
    expect(result.current.activeNamed).toBe('Weekly');
    act(() => result.current.dispatch({ type: 'setType', value: 'area' }));
    expect(result.current.activeNamed).toBeNull();
  });

  it('reset removes per-symbol layout', async () => {
    const { result } = await mount('TCS', { default: MORNING, perSymbol: { TCS: WEEKLY, INFY: WEEKLY } });
    expect(result.current.layout).toEqual(WEEKLY);
    expect(result.current.canReset).toBe(true);
    act(() => result.current.resetChart());
    // To the user's default, not the built-in one.
    expect(result.current.layout).toEqual(MORNING);
    await settle();
    expect(saved()?.perSymbol).toEqual({ INFY: WEEKLY });
    expect(result.current.canReset).toBe(false);
  });

  it('reset is one undo step, and undoing it brings the stock layout back', async () => {
    const { result } = await mount('TCS', { perSymbol: { TCS: WEEKLY } });
    act(() => result.current.resetChart());
    await settle();
    expect(saved()?.perSymbol.TCS).toBeUndefined();
    act(() => result.current.undo());
    expect(result.current.layout).toEqual(WEEKLY);
    expect(result.current.canUndo).toBe(false);
    await settle();
    expect(saved()?.perSymbol.TCS).toEqual(WEEKLY);
    // Redoing it removes the stock's layout again.
    act(() => result.current.redo());
    expect(result.current.layout).toEqual(BUILT_IN);
    await settle();
    expect(saved()?.perSymbol.TCS).toBeUndefined();
  });

  it('reset on a stock that follows the default changes nothing and is no step', async () => {
    const { result } = await mount('TCS');
    expect(result.current.canReset).toBe(false);
    act(() => result.current.resetChart());
    expect(result.current.canUndo).toBe(false);
  });

  it('reset leaves the drawings alone, in the chart and in the store', async () => {
    const { result } = await mount('TCS', { perSymbol: { TCS: WEEKLY } });
    store.seed('drawings:TCS', { overlays: [{ id: 'a', name: 'segment' }] });
    act(() => result.current.commitDrawings([{ id: 'a', name: 'segment' }]));
    act(() => result.current.resetChart());
    expect(result.current.drawings).toEqual([{ id: 'a', name: 'segment' }]);
    act(() => result.current.undo());
    expect(result.current.layout).toEqual(WEEKLY);
    expect(result.current.drawings).toEqual([{ id: 'a', name: 'segment' }]);
    await settle();
    expect(store.puts.filter((p) => p.key.startsWith('drawings:'))).toHaveLength(0);
    expect(store.stored('drawings:TCS')).toEqual({ overlays: [{ id: 'a', name: 'segment' }] });
  });

  it('applying a named layout leaves the drawings alone', async () => {
    const { result } = await mount('TCS', { named: [{ name: 'Weekly', layout: WEEKLY }] });
    act(() => result.current.commitDrawings([{ id: 'a' }]));
    act(() => result.current.applyNamed('Weekly'));
    expect(result.current.drawings).toEqual([{ id: 'a' }]);
  });

  it('keeps the applied formulas, panes and pane heights in a saved layout', async () => {
    const withFormula = own({
      indicators: [
        ...BUILT_IN.indicators,
        {
          id: 'formula',
          kind: 'formula:Spread',
          params: [],
          color: '#336699',
          width: 2,
          visible: true,
          pane: 'own',
          formula: { expr: 'close - sma(close, 20)', style: 'histogram' },
        },
      ],
      paneHeights: { formula: 140 },
    });
    const { result } = await mount('TCS', { perSymbol: { TCS: withFormula } });
    act(() => {
      result.current.saveNamed('With formula');
    });
    await settle();
    expect(saved()?.named[0].layout).toEqual(withFormula);
  });
});

const RSI = { id: 'rsi', kind: 'rsi', params: [14], color: null, width: 1, visible: true, pane: 'own' };

describe('saved layouts that are not whole', () => {
  it('a stock layout with no pane heights, no type and no compare list is completed', async () => {
    store.seed('layouts', { default: {}, perSymbol: { TCS: { indicators: [RSI] } }, named: [] });
    const { result } = await mountRead('TCS');
    expect(result.current.layout).toEqual({ ...BUILT_IN, indicators: [RSI] });
    expect(result.current.layout.paneHeights).toEqual({});
  });

  it('a saved value with no named list, no stocks and no default still gives a chart and a menu', async () => {
    store.seed('layouts', {});
    const { result } = await mountRead('TCS');
    expect(result.current.layout).toEqual(BUILT_IN);
    expect(result.current.named).toEqual([]);
    expect(result.current.activeNamed).toBeNull();
    let outcome!: ReturnType<typeof result.current.saveNamed>;
    act(() => {
      outcome = result.current.saveNamed('First');
    });
    expect(outcome).toEqual({ ok: true });
    await settle();
    // What is written back is whole.
    expect(saved()).toEqual({ default: BUILT_IN, perSymbol: {}, named: [{ name: 'First', layout: BUILT_IN }] });
  });

  it('junk in every place is repaired and never thrown at', async () => {
    store.seed('layouts', {
      default: 'x',
      perSymbol: { TCS: { type: 'renko', indicators: [null, 7, { id: 'rsi' }], paneHeights: 'tall', compare: 5 }, INFY: 3 },
      named: [{ name: 4, layout: {} }, { name: 'Ok', layout: { range: 'forever' } }, null],
    });
    const { result, rerender } = await mountRead('TCS');
    expect(result.current.layout).toEqual({ ...BUILT_IN, indicators: [] });
    expect(result.current.named).toEqual([{ name: 'Ok', layout: BUILT_IN }]);
    expect(result.current.canReset).toBe(true);
    rerender({ symbol: 'INFY' });
    expect(result.current.layout).toEqual(BUILT_IN);
    act(() => result.current.applyNamed('Ok'));
    expect(result.current.activeNamed).toBe('Ok');
  });

  it('a layout applied from a partial named layout is whole', async () => {
    store.seed('layouts', { default: {}, perSymbol: {}, named: [{ name: 'Slim', layout: { indicators: [RSI], interval: 'W' } }] });
    const { result } = await mountRead('TCS');
    act(() => result.current.applyNamed('Slim'));
    expect(result.current.layout).toEqual({ ...BUILT_IN, interval: 'W', indicators: [RSI] });
  });
});

describe('when the saved layouts could not be read', () => {
  const REAL = own({ type: 'area', range: '3Y' });

  it('shows the default chart and writes nothing: no change, no default, no name, no reset', async () => {
    store.seed('layouts', { ...DEFAULTS.layouts, perSymbol: { TCS: REAL }, named: [{ name: 'Mine', layout: MORNING }] });
    store.failReads('layouts');
    const { result } = await mountRead('TCS');
    expect(result.current.unreadable).toBe(true);
    expect(result.current.layout).toEqual(BUILT_IN);
    // The chart still works, for now.
    act(() => result.current.dispatch({ type: 'setRange', value: '1Y' }));
    expect(result.current.layout.range).toBe('1Y');
    act(() => void result.current.saveAsDefault());
    act(() => result.current.deleteNamed('Mine'));
    act(() => result.current.resetChart());
    let outcome!: ReturnType<typeof result.current.saveNamed>;
    act(() => {
      outcome = result.current.saveNamed('New');
    });
    expect(outcome).toEqual({ ok: false, error: LAYOUTS_UNREADABLE });
    act(() => {
      outcome = result.current.renameNamed('Mine', 'Other');
    });
    expect(outcome).toEqual({ ok: false, error: LAYOUTS_UNREADABLE });
    await settle(5000);
    expect(store.puts).toHaveLength(0);
    expect(store.stored('layouts')).toEqual({ ...DEFAULTS.layouts, perSymbol: { TCS: REAL }, named: [{ name: 'Mine', layout: MORNING }] });
  });

  it('takes up what is saved once a later read works, and writes only after that', async () => {
    store.seed('layouts', { ...DEFAULTS.layouts, perSymbol: { TCS: REAL } });
    store.failReads('layouts');
    const { result } = await mountRead('TCS');
    await settle(0); // mounting looked again, and that failed too
    act(() => result.current.dispatch({ type: 'setRange', value: '1Y' }));
    store.healReads('layouts');
    // Anything that looks again, as the page does when it is opened again.
    store.controller.subscribe('layouts', () => undefined);
    await settle(0);
    expect(result.current.unreadable).toBe(false);
    expect(result.current.layout).toEqual(REAL);
    expect(result.current.canUndo).toBe(false);
    await settle();
    expect(store.puts).toHaveLength(0);
    act(() => result.current.dispatch({ type: 'setType', value: 'line' }));
    await settle();
    expect(saved()?.perSymbol.TCS).toEqual({ ...REAL, type: 'line' });
  });

  it('a save that failed after a good read is not an unreadable layout: changes go on being kept', async () => {
    const { result } = await mount('TCS');
    store.failWrites('layouts');
    act(() => result.current.dispatch({ type: 'setRange', value: '1Y' }));
    await settle();
    expect(result.current.unreadable).toBe(false);
    let outcome!: ReturnType<typeof result.current.saveNamed>;
    act(() => {
      outcome = result.current.saveNamed('Still works');
    });
    expect(outcome).toEqual({ ok: true });
  });
});

describe('a save that failed', () => {
  it('over layouts that were read never makes them unreadable, so the next change is still tried', async () => {
    const { result } = await mount('TCS', { perSymbol: { TCS: WEEKLY }, named: [{ name: 'Mine', layout: MORNING }] });
    store.failWrites('layouts');
    act(() => result.current.dispatch({ type: 'setType', value: 'area' }));
    await settle();
    expect(store.controller.snapshot('layouts').status).toBe('error');
    expect(store.controller.snapshot('layouts').readFailed).toBe(false);
    expect(result.current.unreadable).toBe(false);
    // Nothing is blocked: the layouts are still on screen and the next change is sent (and lost the same way).
    expect(result.current.named).toEqual([{ name: 'Mine', layout: MORNING }]);
    act(() => result.current.dispatch({ type: 'setRange', value: '1M' }));
    expect(result.current.layout).toMatchObject({ type: 'area', range: '1M' });
  });
});

describe('names that are refused', () => {
  it('says so when the name turns out to be taken by a newer value than the one on screen', async () => {
    const { result } = await mount('TCS');
    let outcome!: ReturnType<typeof result.current.saveNamed>;
    act(() => {
      // Another tab saved it, and the update has not reached the screen yet.
      store.controller.update('layouts', (prev) => ({ ...prev, named: [{ name: 'Dup', layout: MORNING }] }));
      outcome = result.current.saveNamed('dup');
    });
    expect(outcome).toEqual({ ok: false, error: nameTaken('dup') });
    expect(saved()?.named ?? []).toHaveLength(0);
    await settle();
    expect(saved()?.named).toEqual([{ name: 'Dup', layout: MORNING }]);
  });

  it('says so when a rename is onto a name a newer value holds', async () => {
    const { result } = await mount('TCS', { named: [{ name: 'Morning', layout: MORNING }] });
    let outcome!: ReturnType<typeof result.current.renameNamed>;
    act(() => {
      store.controller.update('layouts', (prev) => ({ ...prev, named: [...prev.named, { name: 'Taken', layout: WEEKLY }] }));
      outcome = result.current.renameNamed('Morning', 'taken');
    });
    expect(outcome).toEqual({ ok: false, error: nameTaken('taken') });
    await settle();
    expect(saved()?.named.map((n) => n.name)).toEqual(['Morning', 'Taken']);
  });

  it('refuses a name over the cap with the reason, instead of cutting it short', async () => {
    const { result } = await mount('TCS');
    let outcome!: ReturnType<typeof result.current.saveNamed>;
    act(() => {
      outcome = result.current.saveNamed('x'.repeat(41));
    });
    expect(outcome).toEqual({ ok: false, error: NAME_TOO_LONG });
    act(() => {
      outcome = result.current.saveNamed('x'.repeat(40));
    });
    expect(outcome).toEqual({ ok: true });
  });
});
