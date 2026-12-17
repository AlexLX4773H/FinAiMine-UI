import type { Chart, Overlay, OverlayCreate } from 'klinecharts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import { createDrawings, type DrawingsApi } from './kline.drawings';
import type { DrawingSelection, NoteEdit } from './engine';
import { TEXT_OVERLAY } from './overlays/names';
import { chartColors } from './theme';

const colors = chartColors();
const T1 = Date.UTC(2026, 5, 2);
const T2 = Date.UTC(2026, 5, 9);

type Callbacks = Pick<
  OverlayCreate,
  'onDrawEnd' | 'onPressedMoveEnd' | 'onRemoved' | 'onSelected' | 'onDeselected' | 'onDoubleClick' | 'lock' | 'visible' | 'mode'
>;

interface Fake {
  chart: Chart;
  overlays: Array<Record<string, any>>;
  /** Places the last started drawing: its points, and the library's own end-of-drawing call. */
  place(points: Array<{ timestamp: number; value: number }>): Record<string, any>;
  click(overlay: Record<string, any>): void;
  /** What the library does on a right click: the drawing is removed, unless `onRightClick` prevents it. */
  rightClick(overlay: Record<string, any>): void;
  /** A click on empty plot: the library lets go of the selected drawing. */
  clickEmpty(): void;
}

/**
 * The part of the library's overlay store the drawings use: create, find, override, remove (with its `onRemoved`), and its
 * click selection: `onSelected` is only called when the clicked drawing is not the one it already holds.
 */
function fakeChart(): Fake {
  const overlays: Array<Record<string, any>> = [];
  let next = 0;
  let clicked: string | null = null;
  /** The library's `setClickOverlayInfo`: deselect the one held, select the one given, only when they differ. */
  const setClick = (
    overlay: Record<string, any> | null,
    selected: (o: Record<string, any>) => void,
    deselected: (o: Record<string, any>) => void,
  ) => {
    if ((overlay?.id ?? null) === clicked) return;
    const held = clicked === null ? undefined : overlays.find((o) => o.id === clicked);
    clicked = overlay?.id ?? null;
    if (held) deselected(held);
    if (overlay) selected(overlay);
  };
  const matches = (o: Record<string, any>, f?: { id?: string }) => f?.id === undefined || o.id === f.id;
  const merge = (to: Record<string, any>, from: Record<string, any>) => {
    for (const [k, v] of Object.entries(from)) {
      if (v !== null && typeof v === 'object' && !Array.isArray(v) && typeof to[k] === 'object' && to[k] !== null) merge(to[k], v);
      else to[k] = v !== null && typeof v === 'object' && !Array.isArray(v) ? structuredClone(v) : v;
    }
  };
  const chart = {
    createOverlay: (create: Record<string, any>) => {
      const id = `overlay_${(next += 1)}`;
      overlays.push({ ...create, id, currentStep: create.points ? -1 : 1, styles: create.styles ?? null, points: create.points ?? [] });
      return id;
    },
    getOverlays: (f?: { id?: string }) => overlays.filter((o) => matches(o, f)),
    overrideOverlay: (patch: Record<string, any>) => {
      const found = overlays.filter((o) => matches(o, patch as { id?: string }));
      found.forEach((o) => {
        const { id: _id, ...rest } = patch;
        if (rest.styles) {
          o.styles ??= {};
          merge(o.styles, rest.styles);
          delete rest.styles;
        }
        Object.assign(o, rest);
      });
      return found.length > 0;
    },
    removeOverlay: (f?: { id?: string }) => {
      overlays
        .filter((o) => matches(o, f))
        .forEach((o) => {
          o.onRemoved?.({ overlay: o, chart });
          overlays.splice(overlays.indexOf(o), 1);
        });
      return true;
    },
    convertToPixel: () => ({ x: 120, y: 80 }),
    getChartStore: () => ({
      getClickOverlayInfo: () => ({ paneId: 'candle_pane' }),
      setClickOverlayInfo: (info: { overlay: Record<string, any> | null }, selected: (o: Record<string, any>) => void, deselected: (o: Record<string, any>) => void) =>
        setClick(info.overlay, selected, deselected),
    }),
  } as unknown as Chart;
  const asOverlay = (o: Record<string, any>) => o as unknown as Overlay;
  const selectedCb = (o: Record<string, any>) => o.onSelected?.({ overlay: asOverlay(o), chart });
  const deselectedCb = (o: Record<string, any>) => o.onDeselected?.({ overlay: asOverlay(o), chart });
  return {
    chart,
    overlays,
    place(points) {
      const o = overlays[overlays.length - 1];
      o.points = points.map((p) => ({ ...p, dataIndex: 7 }));
      o.currentStep = -1;
      o.onDrawEnd?.({ overlay: o as unknown as Overlay, chart });
      // The library selects what has just been drawn.
      setClick(o, selectedCb, deselectedCb);
      return o;
    },
    click(o) {
      setClick(o, selectedCb, deselectedCb);
    },
    clickEmpty() {
      setClick(null, selectedCb, deselectedCb);
    },
    rightClick(o) {
      let prevented = false;
      o.onRightClick?.({ overlay: o as unknown as Overlay, chart, preventDefault: () => (prevented = true) });
      if (!prevented) chart.removeOverlay({ id: o.id });
    },
  };
}

let fake: Fake;
let drawings: DrawingsApi;
let changes: number;
let selections: Array<DrawingSelection | null>;
let tools: Array<string | null>;
let notes: NoteEdit[];
/** What `getDrawings()` held at the moment each change was reported: the state, not just the count. */
let seen: unknown[][];

beforeEach(() => {
  fake = fakeChart();
  drawings = createDrawings(fake.chart, colors);
  changes = 0;
  selections = [];
  tools = [];
  notes = [];
  seen = [];
  drawings.onDrawingsChange(() => {
    changes += 1;
    seen.push(drawings.getDrawings());
  });
  drawings.onDrawingSelection((s) => selections.push(s));
  drawings.onDrawingTool((t) => tools.push(t));
  drawings.onNoteEdit((e) => notes.push(e));
});

const A = { timestamp: T1, value: 2941.1 };
const B = { timestamp: T2, value: 2988.35 };

describe('placing a drawing', () => {
  it('starts the tool’s own overlay with no points, and reports one change when it is placed', () => {
    drawings.startDrawing('trend');
    expect(fake.overlays[0].name).toBe('segment');
    expect(fake.overlays[0].points).toEqual([]);
    expect(tools).toEqual(['trend']);
    expect(changes).toBe(0);
    fake.place([A, B]);
    expect(changes).toBe(1);
    expect(tools).toEqual(['trend', null]);
  });

  it('makes the three tools the library has no overlay for, under this app’s own names', () => {
    const names = (['rect', 'text', 'measure'] as const).map((tool) => {
      drawings.startDrawing(tool);
      return fake.overlays[0].name;
    });
    expect(names).toEqual(['finaiRect', 'finaiText', 'finaiMeasure']);
  });

  it('keeps one drawing in progress: a new tool drops a half-placed one, and that is not a change', () => {
    drawings.startDrawing('trend');
    drawings.startDrawing('hline');
    expect(fake.overlays.map((o) => o.name)).toEqual(['horizontalStraightLine']);
    expect(changes).toBe(0);
    drawings.cancelDrawing();
    expect(fake.overlays).toHaveLength(0);
    expect(changes).toBe(0);
    expect(tools).toEqual(['trend', null, 'hline', null]);
  });

  it('reports a drag as one change, when it is let go', () => {
    drawings.startDrawing('trend');
    const o = fake.place([A, B]);
    changes = 0;
    o.onPressedMoveEnd({ overlay: o, chart: fake.chart });
    expect(changes).toBe(1);
  });

  it('starts with the lock and visibility the chart has now, and the magnet’s mode', () => {
    drawings.setMagnet(true);
    drawings.startDrawing('trend');
    expect(fake.overlays[0]).toMatchObject({ lock: false, visible: true, mode: 'weak_magnet' });
  });
});

describe('what is saved', () => {
  it('is the finished drawings only, by timestamp and price, in the order they were made', () => {
    drawings.startDrawing('trend');
    fake.place([A, B]);
    drawings.startDrawing('hline');
    fake.place([A]);
    drawings.startDrawing('fib'); // half placed: not a drawing yet
    expect(drawings.getDrawings()).toEqual([
      { name: 'segment', points: [A, B] },
      { name: 'horizontalStraightLine', points: [A] },
    ]);
    expect(JSON.stringify(drawings.getDrawings())).not.toContain('dataIndex');
  });

  it('keeps the order though the library moves a hovered drawing to the top', () => {
    drawings.startDrawing('trend');
    fake.place([A, B]);
    drawings.startDrawing('hline');
    fake.place([A]);
    fake.overlays.reverse();
    expect(drawings.getDrawings().map((d) => (d as { name: string }).name)).toEqual(['segment', 'horizontalStraightLine']);
  });

  it('leaves out the gold handles of the selected drawing', () => {
    drawings.startDrawing('trend');
    const o = fake.place([A, B]);
    expect(o.styles.point.color).toBe(colors.gold);
    expect(drawings.getDrawings()).toEqual([{ name: 'segment', points: [A, B] }]);
  });
});

describe('setting the drawings', () => {
  it('replaces every drawing and says nothing: it is not a change', () => {
    drawings.startDrawing('trend');
    fake.place([A, B]);
    changes = 0;
    drawings.setDrawings([{ name: 'horizontalStraightLine', points: [A] }, { name: 'brush', points: [A] }, 'junk']);
    expect(fake.overlays.map((o) => o.name)).toEqual(['horizontalStraightLine']);
    expect(changes).toBe(0);
    expect(drawings.getDrawings()).toEqual([{ name: 'horizontalStraightLine', points: [A] }]);
    // A drawing that was selected is gone with the rest.
    expect(selections[selections.length - 1]).toBeNull();
  });

  it('puts a drawing back at its timestamp and price, with its own style, whatever the bars are now', () => {
    const styles = { line: { color: colors.series[1], size: 2, style: 'dashed' } };
    drawings.setDrawings([{ name: 'segment', points: [A, B], styles }]);
    expect(fake.overlays[0].points).toEqual([A, B]);
    expect(fake.overlays[0].styles.line).toEqual(styles.line);
    expect(fake.overlays[0].currentStep).toBe(-1);
  });

  it('does not report the removals it makes, so an undo adds no step', () => {
    drawings.setDrawings([{ name: 'segment', points: [A, B] }]);
    drawings.setDrawings([]);
    drawings.setDrawings([{ name: 'segment', points: [A, B] }, { name: 'horizontalStraightLine', points: [A] }]);
    expect(changes).toBe(0);
  });
});

describe('removing', () => {
  beforeEach(() => {
    drawings.setDrawings([{ name: 'segment', points: [A, B] }, { name: 'horizontalStraightLine', points: [A] }, { name: 'verticalStraightLine', points: [A] }]);
  });

  it('removes everything as one change, not one for each', () => {
    drawings.clearDrawings();
    expect(fake.overlays).toHaveLength(0);
    expect(changes).toBe(1);
  });

  it('reports nothing when there was nothing to remove', () => {
    drawings.clearDrawings();
    changes = 0;
    drawings.clearDrawings();
    expect(changes).toBe(0);
  });

  it('removes the selected drawing as one change, and does nothing when none is selected', () => {
    drawings.removeSelectedDrawing();
    expect(fake.overlays).toHaveLength(3);
    fake.click(fake.overlays[1]);
    drawings.removeSelectedDrawing();
    expect(fake.overlays.map((o) => o.name)).toEqual(['segment', 'verticalStraightLine']);
    expect(changes).toBe(1);
    expect(selections[selections.length - 1]).toBeNull();
  });
});

describe('the selection', () => {
  it('turns the handles gold for the selected drawing and back to platinum for the one let go', () => {
    drawings.setDrawings([{ name: 'segment', points: [A, B] }, { name: 'horizontalStraightLine', points: [A] }]);
    const [first, second] = fake.overlays;
    fake.click(first);
    expect(first.styles.point).toMatchObject({ color: colors.gold, borderColor: colors.gold });
    first.onDeselected({ overlay: first, chart: fake.chart });
    fake.click(second);
    expect(first.styles.point).toMatchObject({ color: colors.platinum, borderColor: colors.platinum });
    expect(second.styles.point.color).toBe(colors.gold);
  });

  it('reports the selected drawing with its tool and its style, platinum at 1px until it is styled', () => {
    drawings.setDrawings([{ name: 'fibonacciLine', points: [A, B] }]);
    fake.click(fake.overlays[0]);
    expect(selections[selections.length - 1]).toEqual({
      id: fake.overlays[0].id,
      tool: 'fib',
      style: { color: colors.platinum, width: 1, line: 'solid' },
    });
  });

  it('styles the selected drawing in one colour, and reports it as one change', () => {
    drawings.setDrawings([{ name: 'finaiRect', points: [A, B] }]);
    fake.click(fake.overlays[0]);
    drawings.styleSelectedDrawing({ color: colors.series[2], width: 3, line: 'dashed' });
    const { styles } = fake.overlays[0];
    expect(styles.line).toEqual({ color: colors.series[2], size: 3, style: 'dashed' });
    expect(styles.rect).toMatchObject({ borderColor: colors.series[2], borderSize: 3, borderStyle: 'dashed' });
    expect(styles.text).toMatchObject({ color: colors.series[2] });
    expect(changes).toBe(1);
    expect(selections[selections.length - 1]?.style).toEqual({ color: colors.series[2], width: 3, line: 'dashed' });
    // And it is saved with the drawing, without the handles.
    expect(drawings.getDrawings()).toEqual([{ name: 'finaiRect', points: [A, B], styles: expect.objectContaining({ line: styles.line }) }]);
    expect(JSON.stringify(drawings.getDrawings())).not.toContain('"point"');
  });

  it('changes one part of the style and keeps the rest, and refuses a width it has no button for', () => {
    drawings.setDrawings([{ name: 'segment', points: [A, B], styles: { line: { color: colors.series[0], size: 2, style: 'dashed' } } }]);
    fake.click(fake.overlays[0]);
    drawings.styleSelectedDrawing({ color: colors.series[3] });
    expect(fake.overlays[0].styles.line).toEqual({ color: colors.series[3], size: 2, style: 'dashed' });
    drawings.styleSelectedDrawing({ width: 9 });
    expect(fake.overlays[0].styles.line.size).toBe(2);
  });

  it('cannot style, delete or select a locked drawing, and nothing stays selected when the lock goes on', () => {
    drawings.setDrawings([{ name: 'segment', points: [A, B] }]);
    fake.click(fake.overlays[0]);
    drawings.setDrawingsLocked(true);
    expect(selections[selections.length - 1]).toBeNull();
    expect(fake.overlays[0].lock).toBe(true);
    // The library selects on a click whether or not the drawing is locked: nothing is selected, and no handle is gold.
    selections.length = 0;
    fake.click(fake.overlays[0]);
    expect(selections).toEqual([]);
    expect(fake.overlays[0].styles?.point?.color).not.toBe(colors.gold);
    changes = 0;
    drawings.styleSelectedDrawing({ width: 3 });
    drawings.removeSelectedDrawing();
    expect(fake.overlays).toHaveLength(1);
    expect(changes).toBe(0);
    // A drawing made after the lock is not locked out of being placed.
    drawings.setDrawingsLocked(false);
    expect(fake.overlays[0].lock).toBe(false);
  });

  it('does not reach into a chart store whose click calls are not functions (a library change), and still lets go', () => {
    drawings.startDrawing('trend');
    fake.place([A, B]);
    // The names are there but are not what they were: `in` would say yes, and the call would throw.
    (fake.chart as unknown as { getChartStore: () => unknown }).getChartStore = () => ({ getClickOverlayInfo: 'moved', setClickOverlayInfo: {} });
    expect(() => drawings.setDrawingsLocked(true)).not.toThrow();
    expect(selections[selections.length - 1]).toBeNull();
  });

  it('hides and shows every drawing, and none stays selected while they are hidden', () => {
    drawings.setDrawings([{ name: 'segment', points: [A, B] }]);
    fake.click(fake.overlays[0]);
    drawings.setDrawingsVisible(false);
    expect(fake.overlays[0].visible).toBe(false);
    expect(selections[selections.length - 1]).toBeNull();
    drawings.setDrawingsVisible(true);
    expect(fake.overlays[0].visible).toBe(true);
  });

  it('gives drawings made later the lock, visibility and magnet it has been given', () => {
    drawings.setMagnet(true);
    drawings.setDrawingsVisible(false);
    drawings.setDrawings([{ name: 'segment', points: [A, B] }]);
    expect(fake.overlays[0]).toMatchObject({ visible: false, mode: 'weak_magnet', lock: false });
  });
});

describe('selecting from the keyboard', () => {
  const three = () => drawings.setDrawings([
    { name: 'segment', points: [A, B] },
    { name: 'horizontalStraightLine', points: [A] },
    { name: 'finaiRect', points: [A, B] },
  ]);

  it('starts at the first drawing going forward and the last going back, and says which of how many', () => {
    three();
    expect(drawings.cycleDrawing(1)).toEqual({ tool: 'trend', index: 1, count: 3 });
    drawings.deselectDrawing();
    expect(drawings.cycleDrawing(-1)).toEqual({ tool: 'rect', index: 3, count: 3 });
  });

  it('steps through the drawings in the order they were made, and wraps round', () => {
    three();
    const said = [1, 1, 1, 1].map(() => drawings.cycleDrawing(1)?.index);
    expect(said).toEqual([1, 2, 3, 1]);
    expect(drawings.cycleDrawing(-1)).toMatchObject({ index: 3 });
  });

  it('gives the drawing the treatment of a click: gold handles and a selection report with its style', () => {
    three();
    drawings.cycleDrawing(1);
    expect(fake.overlays[0].styles.point.color).toBe(colors.gold);
    expect(selections[selections.length - 1]).toEqual({
      id: fake.overlays[0].id,
      tool: 'trend',
      style: { color: colors.platinum, width: 1, line: 'solid' },
    });
    // The next one takes the gold, and the one let go goes back to platinum.
    drawings.cycleDrawing(1);
    expect(fake.overlays[0].styles.point.color).toBe(colors.platinum);
    expect(fake.overlays[1].styles.point.color).toBe(colors.gold);
    expect(selections[selections.length - 1]?.tool).toBe('hline');
  });

  it('leaves the drawings as they were: it is not a change', () => {
    three();
    changes = 0;
    drawings.cycleDrawing(1);
    drawings.cycleDrawing(1);
    drawings.deselectDrawing();
    expect(changes).toBe(0);
    expect(drawings.getDrawings()).toHaveLength(3);
  });

  it('deletes the drawing it selected, as one change', () => {
    three();
    drawings.cycleDrawing(1);
    drawings.cycleDrawing(1);
    drawings.removeSelectedDrawing();
    expect(fake.overlays.map((o) => o.name)).toEqual(['segment', 'finaiRect']);
    expect(changes).toBe(1);
    expect(selections[selections.length - 1]).toBeNull();
  });

  it('lets go of the selection on deselect, and the drawing stays', () => {
    three();
    drawings.cycleDrawing(1);
    drawings.deselectDrawing();
    expect(selections[selections.length - 1]).toBeNull();
    expect(fake.overlays).toHaveLength(3);
    expect(fake.overlays[0].styles.point.color).toBe(colors.platinum);
  });

  it('a click after it picks the clicked drawing up and lets the keyboard one go', () => {
    three();
    drawings.cycleDrawing(1);
    fake.click(fake.overlays[2]);
    expect(fake.overlays[0].styles.point.color).toBe(colors.platinum);
    expect(fake.overlays[2].styles.point.color).toBe(colors.gold);
    expect(selections[selections.length - 1]?.tool).toBe('rect');
  });

  it('a click on empty plot after it lets the keyboard selection go', () => {
    three();
    drawings.cycleDrawing(1);
    fake.clickEmpty();
    expect(selections[selections.length - 1]).toBeNull();
    expect(fake.overlays[0].styles.point.color).toBe(colors.platinum);
  });

  it('can select again by click the drawing it had selected, once it has let go', () => {
    three();
    drawings.cycleDrawing(1);
    drawings.deselectDrawing();
    fake.click(fake.overlays[0]);
    expect(selections[selections.length - 1]?.tool).toBe('trend');
  });

  it('has nothing to select with no drawings, with them locked or with them hidden', () => {
    expect(drawings.cycleDrawing(1)).toBeNull();
    three();
    drawings.setDrawingsLocked(true);
    expect(drawings.cycleDrawing(1)).toBeNull();
    drawings.setDrawingsLocked(false);
    drawings.setDrawingsVisible(false);
    expect(drawings.cycleDrawing(1)).toBeNull();
    drawings.setDrawingsVisible(true);
    expect(drawings.cycleDrawing(1)).toMatchObject({ index: 1, count: 3 });
  });

  it('does not count a half-placed drawing, or a note that has no words yet', () => {
    drawings.setDrawings([{ name: 'segment', points: [A, B] }]);
    drawings.startDrawing('trend');
    expect(drawings.cycleDrawing(1)).toEqual({ tool: 'trend', index: 1, count: 1 });
  });
});

describe('a text note', () => {
  const place = () => {
    drawings.startDrawing('text');
    return fake.place([A]);
  };

  it('asks for its words when it is placed, where it sits, and is not a drawing or a change until it has them', () => {
    const o = place();
    expect(notes).toEqual([{ id: o.id, text: '', x: 120, y: 80 }]);
    expect(changes).toBe(0);
    expect(drawings.getDrawings()).toEqual([]);
  });

  it('is a drawing, and one change, once it has its words', () => {
    const o = place();
    drawings.finishNote(o.id, '  Breakout above 2,950  ');
    expect(changes).toBe(1);
    expect(drawings.getDrawings()).toEqual([{ name: TEXT_OVERLAY, points: [A], extendData: 'Breakout above 2,950' }]);
  });

  it('keeps the words as the text they are, and cuts them to the length a note may be', () => {
    const o = place();
    drawings.finishNote(o.id, `<img src=x onerror=alert(1)>${'x'.repeat(200)}`);
    const [saved] = drawings.getDrawings() as Array<{ extendData: string }>;
    expect(saved.extendData).toHaveLength(120);
    expect(saved.extendData.startsWith('<img src=x onerror=alert(1)>')).toBe(true);
  });

  it('goes when it is given up with no words, without a change', () => {
    const o = place();
    drawings.finishNote(o.id, null);
    expect(fake.overlays).toHaveLength(0);
    const p = place();
    drawings.finishNote(p.id, '   ');
    expect(fake.overlays).toHaveLength(0);
    expect(changes).toBe(0);
  });

  it('asks again on a double click, keeps its words when given up, and goes with a change when emptied', () => {
    const o = place();
    drawings.finishNote(o.id, 'Earnings');
    changes = 0;
    notes.length = 0;
    o.onDoubleClick({ overlay: o, chart: fake.chart });
    expect(notes).toEqual([{ id: o.id, text: 'Earnings', x: 120, y: 80 }]);
    drawings.finishNote(o.id, null);
    expect(drawings.getDrawings()).toHaveLength(1);
    expect(changes).toBe(0);
    drawings.finishNote(o.id, 'Earnings');
    expect(changes).toBe(0);
    drawings.finishNote(o.id, 'Earnings 14 Jan');
    expect(changes).toBe(1);
    drawings.finishNote(o.id, '');
    expect(fake.overlays).toHaveLength(0);
    expect(changes).toBe(2);
  });
});

describe('what the change reports when a drawing is removed', () => {
  const three = [
    { name: 'segment', points: [A, B] },
    { name: 'horizontalStraightLine', points: [A] },
    { name: 'verticalStraightLine', points: [A] },
  ];
  const names = (list: unknown[]) => list.map((d) => (d as { name: string }).name);

  it('has the drawing already gone when Del removes it: the library reports before it takes the overlay out', () => {
    drawings.setDrawings(three);
    fake.click(fake.overlays[2]);
    drawings.removeSelectedDrawing();
    expect(seen).toHaveLength(1);
    expect(names(seen[0])).toEqual(['segment', 'horizontalStraightLine']);
    expect(names(drawings.getDrawings())).toEqual(['segment', 'horizontalStraightLine']);
  });

  it('has a note gone when its words are emptied', () => {
    drawings.setDrawings([{ name: TEXT_OVERLAY, points: [A], extendData: 'Earnings' }, ...three]);
    drawings.finishNote(fake.overlays[0].id, '   ');
    expect(seen).toHaveLength(1);
    expect(names(seen[0])).toEqual(['segment', 'horizontalStraightLine', 'verticalStraightLine']);
  });

  it('does not remove on a right click, as the library would: nothing is changed or reported', () => {
    drawings.setDrawings(three);
    fake.rightClick(fake.overlays[0]);
    expect(fake.overlays).toHaveLength(3);
    expect(seen).toEqual([]);
    expect(changes).toBe(0);
  });

  it('would have lost the drawing from the saved list had the library removed it on its own (a removal it reports)', () => {
    drawings.setDrawings(three);
    const gone = fake.overlays[1];
    fake.chart.removeOverlay({ id: gone.id });
    expect(seen).toHaveLength(1);
    expect(names(seen[0])).toEqual(['segment', 'verticalStraightLine']);
  });

  it('keeps the removed drawing out of a later read, and the others in their order', async () => {
    drawings.setDrawings(three);
    fake.chart.removeOverlay({ id: fake.overlays[0].id });
    await Promise.resolve();
    expect(names(drawings.getDrawings())).toEqual(['horizontalStraightLine', 'verticalStraightLine']);
  });
});

describe('a locked drawing', () => {
  it('is not removed by a right click either, and nothing is selected by a click on it', () => {
    drawings.setDrawings([{ name: 'segment', points: [A, B] }]);
    drawings.setDrawingsLocked(true);
    fake.rightClick(fake.overlays[0]);
    fake.click(fake.overlays[0]);
    expect(fake.overlays).toHaveLength(1);
    expect(selections.filter((s) => s !== null)).toEqual([]);
    expect(changes).toBe(0);
  });

  it('has no gold in its handles, not even a hovered one, and has the library\u2019s back once unlocked', () => {
    drawings.setDrawings([{ name: 'segment', points: [A, B] }]);
    drawings.setDrawingsLocked(true);
    expect(fake.overlays[0].styles.point).toMatchObject({ color: colors.platinum, activeColor: colors.platinum });
    drawings.setDrawings([{ name: 'segment', points: [A, B] }]);
    expect(fake.overlays[0].styles.point.activeColor).toBe(colors.platinum);
    drawings.setDrawingsLocked(false);
    expect(fake.overlays[0].styles.point.activeColor).toBe(colors.gold);
  });

  it('is selected again by a click on the same drawing after a lock and an unlock', () => {
    drawings.startDrawing('trend');
    fake.place([A, B]); // drawn, and so selected
    expect(selections[selections.length - 1]?.tool).toBe('trend');
    drawings.setDrawingsLocked(true);
    drawings.setDrawingsLocked(false);
    expect(selections[selections.length - 1]).toBeNull();
    fake.click(fake.overlays[0]);
    expect(selections[selections.length - 1]).toMatchObject({ tool: 'trend' });
    expect(fake.overlays[0].styles.point.color).toBe(colors.gold);
  });

  it('is selected again by a click on the same drawing after a hide and a show', () => {
    drawings.setDrawings([{ name: 'segment', points: [A, B] }]);
    fake.click(fake.overlays[0]);
    drawings.setDrawingsVisible(false);
    drawings.setDrawingsVisible(true);
    fake.click(fake.overlays[0]);
    expect(selections[selections.length - 1]).toMatchObject({ tool: 'trend' });
  });

  it('is selected by the next click after a click on it was refused because it was locked', () => {
    drawings.setDrawings([{ name: 'segment', points: [A, B] }]);
    drawings.setDrawingsLocked(true);
    fake.click(fake.overlays[0]);
    expect(selections.filter((x) => x !== null)).toEqual([]);
    drawings.setDrawingsLocked(false);
    fake.click(fake.overlays[0]);
    expect(selections[selections.length - 1]).toMatchObject({ tool: 'trend' });
  });

  it('still lets a click on empty plot let go of a selection, and select again after it', () => {
    drawings.setDrawings([{ name: 'segment', points: [A, B] }]);
    fake.click(fake.overlays[0]);
    fake.clickEmpty();
    expect(selections[selections.length - 1]).toBeNull();
    fake.click(fake.overlays[0]);
    expect(selections[selections.length - 1]).toMatchObject({ tool: 'trend' });
  });

  it('is selected again once it is unlocked', () => {
    drawings.setDrawings([{ name: 'segment', points: [A, B] }]);
    drawings.setDrawingsLocked(true);
    drawings.setDrawingsLocked(false);
    fake.click(fake.overlays[0]);
    expect(selections[selections.length - 1]?.tool).toBe('trend');
  });
});
