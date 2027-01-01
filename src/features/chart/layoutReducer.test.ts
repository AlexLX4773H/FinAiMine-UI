import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULTS, type ChartLayout } from '../../lib/prefs/schema';
import { catalogEntry } from './indicators/catalog';
import { HISTORY_LIMIT, layoutReducer, sameLayout, useUndoableLayout } from './layoutReducer';

const BASE: ChartLayout = DEFAULTS.layouts.default;
// The reducer is given the colour, so it never reads the design tokens: any strings will do.
const series = ['colour-1', 'colour-2', 'colour-3'];

function add(state: ChartLayout, kind: string, color: string | null = series[0]): ChartLayout {
  return layoutReducer(state, { type: 'addIndicator', kind, color });
}

describe('layoutReducer', () => {
  it('addIndicator ignores a kind that is already on the chart', () => {
    const a = add(BASE, 'sma', series[0]);
    expect(a.indicators[2]).toEqual({ id: 'sma', kind: 'sma', params: [20], color: series[0], width: 1, visible: true, pane: 'price' });
    // Adding a kind that is already there changes nothing (same reference, no undo step).
    expect(add(a, 'sma', series[1])).toBe(a);
    const b = add(a, 'rsi', series[2]);
    expect(b.indicators.slice(BASE.indicators.length)).toHaveLength(2);
    expect(b.indicators[3]).toMatchObject({ kind: 'rsi', params: [14], pane: 'own', color: series[2] });
    // The default layout is never changed in place.
    expect(BASE.indicators).toHaveLength(2);
  });

  it('removeKind removes every indicator of that kind and their pane heights in one step', () => {
    const legacy: ChartLayout = {
      ...BASE,
      indicators: [
        { id: 'sma', kind: 'sma', params: [20], color: series[0], width: 1, visible: true, pane: 'price' },
        { id: 'sma_2', kind: 'sma', params: [50], color: series[1], width: 1, visible: true, pane: 'price' },
        { id: 'rsi', kind: 'rsi', params: [14], color: series[2], width: 1, visible: true, pane: 'own' },
      ],
      paneHeights: { sma: 100, rsi: 140 },
    };
    const next = layoutReducer(legacy, { type: 'removeKind', kind: 'sma' });
    expect(next.indicators.map((i) => i.id)).toEqual(['rsi']);
    expect(next.paneHeights).toEqual({ rsi: 140 });
    expect(layoutReducer(next, { type: 'removeKind', kind: 'sma' })).toBe(next);
  });

  it('copies the catalog defaults, so editing one indicator never edits the catalog', () => {
    const next = add(BASE, 'macd');
    const macd = next.indicators[next.indicators.length - 1];
    expect(macd.params).toEqual([12, 26, 9]);
    expect(macd.params).not.toBe(catalogEntry('macd')?.defaults);
  });

  it('ignores a kind the catalog does not know', () => {
    expect(add(BASE, 'nope')).toBe(BASE);
  });

  it('updates, hides and removes an indicator by id', () => {
    const withSma = add(BASE, 'sma');
    const id = withSma.indicators[2].id;
    const changed = layoutReducer(withSma, { type: 'updateIndicator', id, patch: { params: [50], width: 2 } });
    expect(changed.indicators[2]).toMatchObject({ params: [50], width: 2, visible: true });
    const hidden = layoutReducer(changed, { type: 'updateIndicator', id, patch: { visible: false } });
    expect(hidden.indicators[2].visible).toBe(false);
    expect(hidden.indicators[2].params).toEqual([50]);
    const gone = layoutReducer(hidden, { type: 'removeIndicator', id });
    expect(gone.indicators.map((i) => i.id)).toEqual(['delivery_pct', 'delivery_spikes']);
    // An id that is not there changes nothing, and says so by returning the same layout.
    expect(layoutReducer(gone, { type: 'updateIndicator', id: 'x', patch: { visible: false } })).toBe(gone);
    expect(layoutReducer(gone, { type: 'removeIndicator', id: 'x' })).toBe(gone);
  });

  it('addFormula keeps the whole formula in the layout and replaces a same-named formula in place', () => {
    const formula = { name: 'Gap to average', expr: '(close - sma(close,50)) / atr(14)', plotIn: 'own', color: series[1], width: 2, style: 'histogram' } as const;
    const withRsi = add(BASE, 'rsi', series[0]);
    const a = layoutReducer(withRsi, { type: 'addFormula', kind: 'formula:Gap to average', formula });
    const withHeights = layoutReducer(a, { type: 'setPaneHeights', heights: { formula: 165 } });
    const withMacd = add(withHeights, 'macd', series[2]);
    expect(withMacd.indicators[3]).toEqual({
      id: 'formula',
      kind: 'formula:Gap to average',
      params: [],
      color: series[1],
      width: 2,
      visible: true,
      pane: 'own',
      formula: { expr: '(close - sma(close,50)) / atr(14)', style: 'histogram' },
    });
    // Plotting the same name (ignoring case/extra spaces) replaces it in place: same id, same index, same pane height.
    const replaced = layoutReducer(withMacd, {
      type: 'addFormula',
      kind: 'formula:gap  to average',
      formula: { ...formula, name: 'gap  to average', expr: 'close - sma(close, 20)', plotIn: 'price', style: 'line', color: series[0], width: 1 },
    });
    expect(replaced.indicators).toHaveLength(withMacd.indicators.length);
    expect(replaced.indicators[3]).toEqual({
      id: 'formula',
      kind: 'formula:gap  to average',
      params: [],
      color: series[0],
      width: 1,
      visible: true,
      pane: 'price',
      formula: { expr: 'close - sma(close, 20)', style: 'line' },
    });
    expect(replaced.paneHeights).toEqual({ formula: 165 });
    // Exact same formula again is not a change (no empty undo step).
    expect(layoutReducer(replaced, {
      type: 'addFormula',
      kind: 'formula:gap  to average',
      formula: { ...formula, name: 'gap  to average', expr: 'close - sma(close, 20)', plotIn: 'price', style: 'line', color: series[0], width: 1 },
    })).toBe(replaced);
    // It goes like any indicator: removed by id, with its pane's height.
    expect(layoutReducer(replaced, { type: 'removeIndicator', id: 'formula' }).paneHeights).toEqual({});
  });

  it('takes the height of an indicator\u2019s pane away with the indicator, and leaves the others', () => {
    let s = add(add(BASE, 'rsi'), 'macd');
    s = layoutReducer(s, { type: 'setPaneHeights', heights: { rsi: 150, macd: 90 } });
    const gone = layoutReducer(s, { type: 'removeIndicator', id: 'rsi' });
    expect(gone.paneHeights).toEqual({ macd: 90 });
  });

  it('does not read the design tokens: the colour is the caller\u2019s', () => {
    const empty: ChartLayout = { ...BASE, indicators: [] };
    expect(add(empty, 'sma', 'any-colour').indicators[0].color).toBe('any-colour');
    expect(add(empty, 'delivery_spikes', null).indicators[0].color).toBeNull();
  });

  it('reuses the id of a removed indicator, so undo and redo agree on ids', () => {
    const one = add(BASE, 'sma');
    const none = layoutReducer(one, { type: 'removeIndicator', id: 'sma' });
    expect(add(none, 'sma').indicators[2].id).toBe('sma');
    // Adding a second of the same kind is a no-op.
    expect(add(one, 'sma')).toBe(one);
  });

  it('sets the type, range, interval, compare symbols and pane heights', () => {
    let s = layoutReducer(BASE, { type: 'setType', value: 'line' });
    s = layoutReducer(s, { type: 'setRange', value: '1Y' });
    s = layoutReducer(s, { type: 'setInterval', value: 'W' });
    s = layoutReducer(s, { type: 'setCompare', symbols: ['TCS'] });
    s = layoutReducer(s, { type: 'setPaneHeights', heights: { delivery_pct: 120 } });
    expect(s).toMatchObject({ type: 'line', range: '1Y', interval: 'W', compare: ['TCS'], paneHeights: { delivery_pct: 120 } });
    // The same value again is not a change.
    expect(layoutReducer(s, { type: 'setType', value: 'line' })).toBe(s);
    expect(layoutReducer(s, { type: 'setPaneHeights', heights: { delivery_pct: 120 } })).toBe(s);
  });

  it('fifth compare is refused', () => {
    const four = layoutReducer(BASE, { type: 'setCompare', symbols: ['nifty50', 'TCS', 'INFY', 'fund:120503'] });
    expect(four.compare).toEqual(['nifty50', 'TCS', 'INFY', 'fund:120503']);
    // The fifth is ignored, not swapped in for one of the four, and it is not a step.
    const five = layoutReducer(four, { type: 'setCompare', symbols: [...four.compare, 'HDFCBANK'] });
    expect(five).toBe(four);
    // A list that comes in too long is cut to the first four.
    expect(layoutReducer(BASE, { type: 'setCompare', symbols: ['A', 'B', 'C', 'D', 'E'] }).compare).toEqual(['A', 'B', 'C', 'D']);
  });

  it('keeps no repeat and no blank in the compare list, and treats a repeat as no change', () => {
    const one = layoutReducer(BASE, { type: 'setCompare', symbols: ['tcs', 'TCS', ' '] });
    expect(one.compare).toEqual(['TCS']);
    expect(layoutReducer(one, { type: 'setCompare', symbols: ['TCS', 'tcs'] })).toBe(one);
  });

  it('puts a compare change in the one history, and an undo takes it back', () => {
    const { result } = renderHook(() => useUndoableLayout(BASE));
    act(() => result.current.dispatch({ type: 'setCompare', symbols: ['nifty50'] }));
    expect(result.current.layout.compare).toEqual(['nifty50']);
    expect(result.current.canUndo).toBe(true);
    act(() => result.current.undo());
    expect(result.current.layout.compare).toEqual([]);
    act(() => result.current.redo());
    expect(result.current.layout.compare).toEqual(['nifty50']);
  });

  it('reset returns default layout', () => {
    const changed = add(layoutReducer(BASE, { type: 'setRange', value: '5Y' }), 'rsi');
    expect(layoutReducer(changed, { type: 'reset' })).toEqual(DEFAULTS.layouts.default);
    const mine: ChartLayout = { ...BASE, range: '1M' };
    expect(layoutReducer(changed, { type: 'reset', layout: mine })).toBe(mine);
  });
});

describe('useUndoableLayout', () => {
  it('undo/redo restores previous layout', () => {
    const { result } = renderHook(() => useUndoableLayout(BASE));
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);

    act(() => result.current.dispatch({ type: 'addIndicator', kind: 'sma', color: series[0] }));
    act(() => result.current.dispatch({ type: 'setRange', value: '1Y' }));
    expect(result.current.layout.range).toBe('1Y');
    expect(result.current.layout.indicators).toHaveLength(3);
    expect(result.current.canUndo).toBe(true);

    act(() => result.current.undo());
    expect(result.current.layout.range).toBe('6M');
    expect(result.current.layout.indicators).toHaveLength(3);
    expect(result.current.canRedo).toBe(true);

    act(() => result.current.undo());
    expect(result.current.layout).toBe(BASE);
    expect(result.current.canUndo).toBe(false);

    act(() => result.current.redo());
    act(() => result.current.redo());
    expect(result.current.layout.range).toBe('1Y');
    expect(result.current.layout.indicators.map((i) => i.id)).toEqual(['delivery_pct', 'delivery_spikes', 'sma']);
    expect(result.current.canRedo).toBe(false);
  });

  it('a new change after an undo drops the steps that were undone', () => {
    const { result } = renderHook(() => useUndoableLayout(BASE));
    act(() => result.current.dispatch({ type: 'setRange', value: '1Y' }));
    act(() => result.current.undo());
    act(() => result.current.dispatch({ type: 'setRange', value: '3M' }));
    expect(result.current.canRedo).toBe(false);
    act(() => result.current.undo());
    expect(result.current.layout.range).toBe('6M');
  });

  it('a change that changes nothing is not a step', () => {
    const { result } = renderHook(() => useUndoableLayout(BASE));
    act(() => result.current.dispatch({ type: 'removeIndicator', id: 'missing' }));
    act(() => result.current.dispatch({ type: 'setRange', value: '6M' }));
    expect(result.current.canUndo).toBe(false);
  });

  it('keeps 50 steps', () => {
    expect(HISTORY_LIMIT).toBe(50);
    const { result } = renderHook(() => useUndoableLayout(BASE));
    const ranges = ['1M', '3M'] as const;
    for (let i = 0; i < 60; i += 1) act(() => result.current.dispatch({ type: 'setRange', value: ranges[i % 2] }));
    let undone = 0;
    while (result.current.canUndo) {
      act(() => result.current.undo());
      undone += 1;
    }
    expect(undone).toBe(50);
  });

  it('makes a run of changes with one merge key a single step', () => {
    const { result } = renderHook(() => useUndoableLayout(add(BASE, 'sma')));
    const patch = (n: number) => ({ type: 'updateIndicator' as const, id: 'sma', patch: { params: [n] } });
    act(() => result.current.dispatch(patch(5), 'sma:one'));
    act(() => result.current.dispatch(patch(50), 'sma:one'));
    act(() => result.current.dispatch(patch(500), 'sma:one'));
    expect(result.current.layout.indicators[2].params).toEqual([500]);
    act(() => result.current.undo());
    expect(result.current.layout.indicators[2].params).toEqual([20]);
    expect(result.current.canUndo).toBe(false);
    // Another key, or no key, starts a new step.
    act(() => result.current.dispatch(patch(5), 'sma:two'));
    act(() => result.current.dispatch(patch(6), 'sma:three'));
    act(() => result.current.dispatch(patch(7)));
    act(() => result.current.dispatch(patch(8)));
    act(() => result.current.undo());
    expect(result.current.layout.indicators[2].params).toEqual([7]);
  });

  it('can be reset and the reset undone', () => {
    const { result } = renderHook(() => useUndoableLayout(BASE));
    act(() => result.current.dispatch({ type: 'addIndicator', kind: 'rsi', color: series[0] }));
    act(() => result.current.dispatch({ type: 'reset' }));
    expect(result.current.layout).toEqual(BASE);
    act(() => result.current.undo());
    expect(result.current.layout.indicators).toHaveLength(3);
  });

  it('a reset to a layout the chart already has is not a step, whatever order its keys were made in', () => {
    const { result } = renderHook(() => useUndoableLayout(BASE));
    const same: ChartLayout = JSON.parse(JSON.stringify(BASE));
    act(() => result.current.dispatch({ type: 'reset', layout: same }));
    expect(result.current.canUndo).toBe(false);
    expect(sameLayout({ ...BASE, paneHeights: { a: 1, b: 2 } }, { ...BASE, paneHeights: { b: 2, a: 1 } })).toBe(true);
    expect(sameLayout(BASE, { ...BASE, compare: ['TCS'] })).toBe(false);
  });

  it('restart begins another stock\u2019s history with no steps and no drawings', () => {
    const { result } = renderHook(() => useUndoableLayout(BASE));
    act(() => result.current.dispatch({ type: 'setType', value: 'area' }));
    act(() => result.current.commitDrawings([{ id: 'a' }]));
    const other: ChartLayout = { ...BASE, range: '1Y' };
    act(() => result.current.restart(other));
    expect(result.current.layout).toBe(other);
    expect(result.current.drawings).toEqual([]);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });

  it('keeps undo, redo and dispatch stable between renders', () => {
    const { result, rerender } = renderHook(() => useUndoableLayout(BASE));
    const first = result.current;
    rerender();
    expect(result.current.undo).toBe(first.undo);
    expect(result.current.redo).toBe(first.redo);
    expect(result.current.dispatch).toBe(first.dispatch);
  });
});

describe('useUndoableLayout with drawings', () => {
  const line = { name: 'segment', points: [{ timestamp: 1, value: 2 }] };
  const other = { name: 'horizontalStraightLine', points: [{ timestamp: 3, value: 4 }] };
  const setup = () => renderHook(() => useUndoableLayout(BASE));

  it('starts with no drawings, and holds the ones committed', () => {
    const { result } = setup();
    expect(result.current.drawings).toEqual([]);
    act(() => result.current.commitDrawings([line]));
    expect(result.current.drawings).toEqual([line]);
    expect(result.current.canUndo).toBe(true);
  });

  it('undoes the most recent change of either kind, then the one before it', () => {
    const { result } = setup();
    act(() => result.current.dispatch({ type: 'setRange', value: '1Y' }));
    act(() => result.current.commitDrawings([line]));
    act(() => result.current.dispatch({ type: 'setType', value: 'line' }));
    act(() => result.current.commitDrawings([line, other]));
    const undoTo = () => [result.current.layout.range, result.current.layout.type, result.current.drawings.length];
    expect(undoTo()).toEqual(['1Y', 'line', 2]);
    act(() => result.current.undo());
    expect(undoTo()).toEqual(['1Y', 'line', 1]);
    act(() => result.current.undo());
    expect(undoTo()).toEqual(['1Y', 'candles', 1]);
    act(() => result.current.undo());
    expect(undoTo()).toEqual(['1Y', 'candles', 0]);
    act(() => result.current.undo());
    expect(undoTo()).toEqual(['6M', 'candles', 0]);
    expect(result.current.canUndo).toBe(false);
    // And all the way forward again.
    for (let i = 0; i < 4; i += 1) act(() => result.current.redo());
    expect(undoTo()).toEqual(['1Y', 'line', 2]);
    expect(result.current.drawings).toEqual([line, other]);
    expect(result.current.canRedo).toBe(false);
  });

  it('leaves the drawings as they are when a layout change is undone, and the layout when a drawing change is', () => {
    const { result } = setup();
    act(() => result.current.commitDrawings([line]));
    act(() => result.current.dispatch({ type: 'setRange', value: '1Y' }));
    act(() => result.current.undo());
    expect(result.current.layout.range).toBe('6M');
    expect(result.current.drawings).toEqual([line]);
    act(() => result.current.dispatch({ type: 'setRange', value: '3M' }));
    act(() => result.current.undo());
    act(() => result.current.undo());
    expect(result.current.drawings).toEqual([]);
    expect(result.current.layout.range).toBe('6M');
  });

  it('makes no step of drawings that are what they were', () => {
    const { result } = setup();
    act(() => result.current.commitDrawings([]));
    expect(result.current.canUndo).toBe(false);
    act(() => result.current.commitDrawings([line]));
    act(() => result.current.commitDrawings([{ ...line }]));
    act(() => result.current.undo());
    expect(result.current.canUndo).toBe(false);
  });

  it('a new drawing after an undo drops the steps that were undone', () => {
    const { result } = setup();
    act(() => result.current.commitDrawings([line]));
    act(() => result.current.undo());
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.commitDrawings([other]));
    expect(result.current.canRedo).toBe(false);
  });

  it('keeps 50 steps of the two kinds together', () => {
    const { result } = setup();
    const ranges = ['1M', '3M'] as const;
    for (let i = 0; i < 40; i += 1) {
      act(() => result.current.dispatch({ type: 'setRange', value: ranges[i % 2] }));
      act(() => result.current.commitDrawings(Array.from({ length: i + 1 }, () => line)));
    }
    let undone = 0;
    while (result.current.canUndo) {
      act(() => result.current.undo());
      undone += 1;
    }
    expect(undone).toBe(HISTORY_LIMIT);
  });

  it('loading the saved drawings is where the history starts for them: not a step', () => {
    const { result } = setup();
    act(() => result.current.dispatch({ type: 'setRange', value: '1Y' }));
    act(() => result.current.loadDrawings([line]));
    expect(result.current.drawings).toEqual([line]);
    // Only the range change can be undone, and it leaves the drawings alone.
    act(() => result.current.undo());
    expect(result.current.canUndo).toBe(false);
    expect(result.current.drawings).toEqual([line]);
  });

  it('forgets the steps of another stock\u2019s drawings when it loads this one\u2019s, and keeps the layout steps', () => {
    const { result } = setup();
    act(() => result.current.commitDrawings([line]));
    act(() => result.current.dispatch({ type: 'setRange', value: '1Y' }));
    act(() => result.current.commitDrawings([line, other]));
    act(() => result.current.undo());
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.loadDrawings([other]));
    expect(result.current.canRedo).toBe(false);
    expect(result.current.drawings).toEqual([other]);
    act(() => result.current.undo());
    expect(result.current.layout.range).toBe('6M');
    expect(result.current.canUndo).toBe(false);
    expect(result.current.drawings).toEqual([other]);
  });

  it('loading what is already there changes nothing', () => {
    const { result } = setup();
    const before = result.current;
    act(() => result.current.loadDrawings([]));
    expect(result.current).toBe(before);
  });

  it('keeps commitDrawings and loadDrawings stable between renders', () => {
    const { result, rerender } = setup();
    const first = result.current;
    rerender();
    expect(result.current.commitDrawings).toBe(first.commitDrawings);
    expect(result.current.loadDrawings).toBe(first.loadDrawings);
  });
});
