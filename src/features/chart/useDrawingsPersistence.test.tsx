import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFake, type Fake } from '../../test/chartFakes';
import { createMemoryStore, type MemoryStore } from '../../test/memoryStore';
import { PrefsContext } from '../../lib/prefs/usePref';
import { useDrawingsPersistence } from './useDrawingsPersistence';

const LINE = { name: 'segment', points: [{ timestamp: Date.UTC(2026, 5, 2), value: 2941.1 }, { timestamp: Date.UTC(2026, 5, 9), value: 2988.35 }] };
const HLINE = { name: 'horizontalStraightLine', points: [{ timestamp: Date.UTC(2026, 6, 1), value: 3000 }] };

let store: MemoryStore;
let fake: Fake;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  store = createMemoryStore();
  fake = makeFake();
});

afterEach(() => vi.useRealTimers());

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function setup(symbol: string) {
  const wrapper = ({ children }: { children: ReactNode }) => <PrefsContext.Provider value={store.controller}>{children}</PrefsContext.Provider>;
  return renderHook(({ symbol: s }) => useDrawingsPersistence(fake.engine, s), { wrapper, initialProps: { symbol } });
}

/** The chart reports a finished change, with these drawings on it. */
function chartDraws(...drawings: unknown[]) {
  act(() => {
    fake.drawings.value = drawings;
    fake.drawingChange.slice().forEach((cb) => cb());
  });
}

describe('useDrawingsPersistence', () => {
  it('loads the stock’s drawings onto the chart once, and is ready then', async () => {
    store.seed('drawings:RELIANCE', { overlays: [LINE] });
    const { result } = setup('RELIANCE');
    expect(result.current.ready).toBe(false);
    expect(result.current.loaded).toBeNull();
    await settle();
    expect(result.current.ready).toBe(true);
    expect(result.current.loaded).toEqual([LINE]);
    expect(fake.engine.setDrawings).toHaveBeenCalledTimes(1);
    expect(fake.engine.setDrawings).toHaveBeenCalledWith([LINE]);
  });

  it('drawings saved per symbol key, a second after the last change', async () => {
    setup('RELIANCE');
    await settle();
    chartDraws(LINE);
    await settle(999);
    expect(store.puts).toEqual([]);
    await settle(1);
    expect(store.puts).toEqual([{ key: 'drawings:RELIANCE', value: { overlays: [LINE] } }]);
  });

  it('saves a change under the stock it was made on when the symbol changes before the pause is over', async () => {
    const view = setup('RELIANCE');
    await settle();
    chartDraws(LINE);
    await settle(300);
    view.rerender({ symbol: 'TCS' });
    await settle(1000);
    expect(store.puts).toEqual([{ key: 'drawings:RELIANCE', value: { overlays: [LINE] } }]);
    expect(store.stored('drawings:TCS')).toBeNull();
  });

  it('never writes one stock’s drawings to another, whichever way the save and the switch race', async () => {
    const view = setup('RELIANCE');
    await settle();
    const stale = fake.drawingChange[0];
    chartDraws(LINE);
    // The switch: the chart now holds TCS's drawings, put there by the load.
    store.seed('drawings:TCS', { overlays: [HLINE] });
    view.rerender({ symbol: 'TCS' });
    await settle();
    expect(fake.engine.setDrawings).toHaveBeenLastCalledWith([HLINE]);
    expect(fake.drawingChange).toHaveLength(1);
    // A report from the chart that was still on its way for the stock just left. It is TCS's drawings the chart has now.
    fake.drawings.value = [HLINE];
    stale();
    await settle(3000);
    expect(store.puts).toEqual([{ key: 'drawings:RELIANCE', value: { overlays: [LINE] } }]);
    expect(store.stored('drawings:RELIANCE')).toEqual({ overlays: [LINE] });
    expect(store.stored('drawings:TCS')).toEqual({ overlays: [HLINE] });
  });

  it('saves nothing for the new stock until its own drawings are on the chart', async () => {
    const view = setup('RELIANCE');
    await settle();
    chartDraws(LINE);
    await settle(1000);
    const release = store.hold('drawings:TCS');
    view.rerender({ symbol: 'TCS' });
    await settle();
    expect(view.result.current.ready).toBe(false);
    // The chart still shows RELIANCE's drawing, and nothing listens for a change on it.
    expect(fake.drawingChange).toHaveLength(0);
    expect(view.result.current.save).toBeInstanceOf(Function);
    view.result.current.save([LINE]);
    await settle(3000);
    expect(store.puts).toHaveLength(1);
    release();
    await settle();
    expect(view.result.current.ready).toBe(true);
    expect(fake.engine.setDrawings).toHaveBeenLastCalledWith([]);
    expect(store.puts).toHaveLength(1);
  });

  it('comes back to a stock with the drawings it left, and loads them again', async () => {
    const view = setup('RELIANCE');
    await settle();
    chartDraws(LINE);
    await settle(1000);
    view.rerender({ symbol: 'TCS' });
    await settle();
    view.rerender({ symbol: 'RELIANCE' });
    await settle();
    expect(fake.engine.setDrawings).toHaveBeenLastCalledWith([LINE]);
    expect(view.result.current.loaded).toEqual([LINE]);
  });

  it('saves a change the chart did not report, such as an undo, under the stock now shown', async () => {
    const view = setup('TCS');
    await settle();
    act(() => view.result.current.save([HLINE]));
    await settle(1000);
    expect(store.puts).toEqual([{ key: 'drawings:TCS', value: { overlays: [HLINE] } }]);
  });

  it('puts only drawings the app can make on the chart, and only those in the saved value', async () => {
    store.seed('drawings:TCS', { overlays: [LINE, { name: 'brush', points: [] }, 'x'] });
    setup('TCS');
    await settle();
    expect(fake.engine.setDrawings).toHaveBeenCalledWith([LINE]);
    chartDraws(LINE, { name: 'brush', points: [] }, HLINE);
    await settle(1000);
    expect(store.puts).toEqual([{ key: 'drawings:TCS', value: { overlays: [LINE, HLINE] } }]);
  });

  it('leaves the chart without drawings, and the saved ones untouched, when they cannot be read', async () => {
    store.seed('drawings:TCS', { overlays: [LINE] });
    store.failReads('drawings:TCS');
    const { result } = setup('TCS');
    await settle();
    expect(result.current.ready).toBe(false);
    expect(result.current.unreadable).toBe(true);
    expect(fake.engine.setDrawings).not.toHaveBeenCalled();
    act(() => result.current.save([HLINE]));
    await settle(3000);
    expect(store.puts).toEqual([]);
  });

  it('stops listening to the chart when it unmounts', async () => {
    const view = setup('TCS');
    await settle();
    expect(fake.drawingChange).toHaveLength(1);
    view.unmount();
    expect(fake.drawingChange).toHaveLength(0);
  });

  it('saves nothing for a report that changed nothing, such as a click on a drawing', async () => {
    store.seed('drawings:TCS', { overlays: [LINE] });
    setup('TCS');
    await settle();
    chartDraws(LINE);
    chartDraws(LINE, HLINE);
    chartDraws(LINE, HLINE);
    await settle(3000);
    expect(store.puts).toEqual([{ key: 'drawings:TCS', value: { overlays: [LINE, HLINE] } }]);
  });

  it('saves a delete: the drawing that is gone is not in what is written', async () => {
    store.seed('drawings:TCS', { overlays: [LINE, HLINE] });
    setup('TCS');
    await settle();
    chartDraws(HLINE);
    await settle(1000);
    expect(store.puts).toEqual([{ key: 'drawings:TCS', value: { overlays: [HLINE] } }]);
  });

  it('takes the drawings when the change is reported, so a replay after a conflict writes the same ones', async () => {
    setup('TCS');
    await settle();
    chartDraws(LINE);
    // The chart moves on, and the server has been written to elsewhere, so the put conflicts and is replayed.
    fake.drawings.value = [HLINE];
    store.seed('drawings:TCS', { overlays: [] });
    await settle(3000);
    expect(store.puts).toEqual([{ key: 'drawings:TCS', value: { overlays: [LINE] } }]);
  });
});
