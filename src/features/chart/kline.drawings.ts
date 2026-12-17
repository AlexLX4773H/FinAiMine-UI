// The drawings half of the KLineChart adapter: tools, selection, style, persistence-shaped data. `kline.ts` creates one of
// these per chart and hands its methods on. See KLINE_NOTES.md ("Drawings (Task 16)") for why each library call is what it is.
import type { Chart, Overlay, OverlayCreate } from 'klinecharts';
import { isDrawingName, MAX_NOTE_LENGTH, sanitiseDrawings, serialiseOverlay, type SavedDrawing } from './drawings';
import { overlayForTool, toolForOverlay, WIDTHS } from './drawingTools';
import type { ChartEngine, DrawingSelection, DrawingStyle, DrawingTool, NoteEdit } from './engine';
import { TEXT_OVERLAY } from './overlays/names';
import { noteText } from './overlays/textNote';
import { withAlpha, type ChartColors } from './theme';

const PRICE_PANE = 'candle_pane';
/** A rectangle's or a measure's fill: it sits behind the candles' own colours, so it is faint. */
const FILL_ALPHA = 0.12;

/**
 * The part of the library's chart store that holds which overlay was click-selected. It is not in the public `Chart` type,
 * but the chart `init` returns has it (`getChartStore`). See KLINE_NOTES.md: it is the only way to forget a click selection.
 */
interface ClickStore {
  getClickOverlayInfo: () => { paneId: string };
  setClickOverlayInfo: (
    info: { paneId: string; overlay: Overlay | null; figureType: string; figureIndex: number; figure: unknown },
    selected: () => void,
    deselected: () => void,
  ) => void;
}

const hasClickStore = (store: unknown): store is ClickStore =>
  typeof store === 'object' &&
  store !== null &&
  typeof (store as Partial<ClickStore>).getClickOverlayInfo === 'function' &&
  typeof (store as Partial<ClickStore>).setClickOverlayInfo === 'function';

export type DrawingsApi = Pick<
  ChartEngine,
  | 'startDrawing'
  | 'cancelDrawing'
  | 'getDrawings'
  | 'setDrawings'
  | 'removeSelectedDrawing'
  | 'cycleDrawing'
  | 'deselectDrawing'
  | 'clearDrawings'
  | 'styleSelectedDrawing'
  | 'finishNote'
  | 'setDrawingsLocked'
  | 'setDrawingsVisible'
  | 'setMagnet'
  | 'onDrawingsChange'
  | 'onDrawingTool'
  | 'onDrawingSelection'
  | 'onNoteEdit'
> & { dispose(): void };

/** How a drawing is painted for a style: its line, and the fill and outline of a box, in the one colour. */
function stylesFor(style: DrawingStyle) {
  const box = { color: withAlpha(style.color, FILL_ALPHA), borderColor: style.color, borderSize: style.width, borderStyle: style.line };
  return {
    line: { color: style.color, size: style.width, style: style.line },
    rect: box,
    polygon: box,
    text: { color: style.color, borderColor: style.color },
  };
}

const isStyleWidth = (w: unknown): w is DrawingStyle['width'] => WIDTHS.some((x) => x === w);

export function createDrawings(chart: Chart, colors: ChartColors): DrawingsApi {
  const base: DrawingStyle = { color: colors.platinum, width: 1, line: 'solid' };
  // The handles of the selected drawing are gold (selection only); every other drawing's are platinum.
  const SELECTED_POINT = { color: colors.gold, borderColor: colors.gold, activeColor: colors.gold, activeBorderColor: colors.gold };
  const RESTING_POINT = { color: colors.platinum, borderColor: colors.platinum, activeColor: colors.gold, activeBorderColor: colors.gold };
  // A locked drawing cannot be picked up, so not even a hovered handle is gold: gold means a selection.
  const LOCKED_POINT = { color: colors.platinum, borderColor: colors.platinum, activeColor: colors.platinum, activeBorderColor: colors.platinum };

  let locked = false;
  let visible = true;
  let magnet = false;
  let selectedId: string | null = null;
  /** The drawing being placed, between `startDrawing` and its last point. */
  let placingId: string | null = null;
  /** A new note that has no words yet: it is not a drawing until it has. */
  let pendingNote: string | null = null;
  let activeTool: DrawingTool | null = null;
  /** While above 0, changes to the drawings are the adapter's own and are not reported. */
  let silent = 0;
  // The order drawings were made in, for saving: the library's own order moves with hover.
  const order = new Map<string, number>();
  let counter = 0;
  // The library tells `onRemoved` before it takes the overlay out of its store, so a drawing being removed is still in
  // `getOverlays()` while the change is reported. It is left out of `getDrawings()` until the removal is done.
  const removing = new Set<string>();

  const changeListeners = new Set<() => void>();
  const toolListeners = new Set<(tool: DrawingTool | null) => void>();
  const selectionListeners = new Set<(selection: DrawingSelection | null) => void>();
  const noteListeners = new Set<(edit: NoteEdit) => void>();

  const notify = () => {
    if (silent === 0) changeListeners.forEach((cb) => cb());
  };
  const quietly = <T>(fn: () => T): T => {
    silent += 1;
    try {
      return fn();
    } finally {
      silent -= 1;
    }
  };

  const setTool = (tool: DrawingTool | null) => {
    if (tool === activeTool) return;
    activeTool = tool;
    toolListeners.forEach((cb) => cb(tool));
  };

  const find = (id: string): Overlay | undefined => chart.getOverlays({ id })[0];
  const track = (id: string | null) => {
    if (id !== null && !order.has(id)) order.set(id, (counter += 1));
  };

  /** A drawing that is whole: placed, and for a note, with its words. */
  const finished = (o: Overlay) => o.currentStep === -1 && isDrawingName(o.name) && (o.name !== TEXT_OVERLAY || noteText(o.extendData) !== '');

  const readStyle = (o: Overlay): DrawingStyle => {
    const line = (o.styles as { line?: { color?: unknown; size?: unknown; style?: unknown } } | null)?.line;
    return {
      color: typeof line?.color === 'string' ? line.color : base.color,
      width: isStyleWidth(line?.size) ? line.size : base.width,
      line: line?.style === 'dashed' ? 'dashed' : 'solid',
    };
  };

  const emitSelection = () => {
    const o = selectedId === null ? undefined : find(selectedId);
    const tool = o ? toolForOverlay(o.name) : null;
    const next: DrawingSelection | null = o && tool ? { id: o.id, tool, style: readStyle(o) } : null;
    selectionListeners.forEach((cb) => cb(next));
  };
  const select = (id: string | null) => {
    if (selectedId === id) return;
    selectedId = id;
    emitSelection();
  };

  const restingPoint = () => (locked ? LOCKED_POINT : RESTING_POINT);

  /**
   * Makes the library forget which drawing was clicked. It only calls `onSelected` when the clicked drawing differs from the
   * one it holds, so a selection we let go of (a lock, a hide) or refuse (a click on a locked drawing) has to be let go of
   * there too, or the same drawing could not be selected by a click again until another place was clicked. It is the
   * library's own "click on nothing", without our callbacks: we have already dealt with the selection ourselves.
   */
  const forgetClick = () => {
    const store = (chart as unknown as { getChartStore?: () => unknown }).getChartStore?.();
    if (!hasClickStore(store)) return;
    const nothing = () => undefined;
    store.setClickOverlayInfo({ paneId: store.getClickOverlayInfo().paneId, overlay: null, figureType: 'none', figureIndex: -1, figure: null }, nothing, nothing);
  };

  /**
   * Tells the library the drawing is the one clicked, as a click would have, without our callbacks (the selection is made
   * here). Then a click on empty plot, or on another drawing, lets this one go through its own `onDeselected`, and a click on
   * this one is not taken for a new selection.
   */
  const rememberClick = (o: Overlay) => {
    const store = (chart as unknown as { getChartStore?: () => unknown }).getChartStore?.();
    if (!hasClickStore(store)) return;
    const nothing = () => undefined;
    const figure = { key: 'point_0', type: 'circle', attrs: {} };
    store.setClickOverlayInfo({ paneId: store.getClickOverlayInfo().paneId, overlay: o, figureType: 'point', figureIndex: 0, figure }, nothing, nothing);
  };

  /** Lets go of the selection from here: the library keeps the drawing click-selected, so its handles go back to platinum. */
  const deselect = () => {
    const id = selectedId;
    if (id !== null && find(id)) chart.overrideOverlay({ id, styles: { point: restingPoint() } });
    forgetClick();
    select(null);
  };

  /** Asks for a note's words, at the place of its point. */
  const askForWords = (o: Overlay) => {
    const point = o.points[0];
    const px = chart.convertToPixel({ timestamp: point?.timestamp, value: point?.value }, { paneId: PRICE_PANE }) as { x?: number; y?: number };
    const edit: NoteEdit = { id: o.id, text: noteText(o.extendData), x: px.x ?? 0, y: px.y ?? 0 };
    noteListeners.forEach((cb) => cb(edit));
  };

  const overlayOptions = (): Partial<OverlayCreate> => ({
    lock: locked,
    visible,
    mode: magnet ? 'weak_magnet' : 'normal',
    onDrawEnd: ({ overlay }) => {
      placingId = null;
      setTool(null);
      if (overlay.name === TEXT_OVERLAY) {
        // A note is not a drawing until it has its words: its change is reported when it gets them.
        pendingNote = overlay.id;
        askForWords(overlay);
      } else {
        notify();
      }
    },
    onPressedMoveEnd: () => notify(),
    onDoubleClick: ({ overlay }) => {
      if (overlay.name === TEXT_OVERLAY && finished(overlay)) askForWords(overlay);
    },
    onRemoved: ({ overlay }) => {
      if (placingId === overlay.id) {
        placingId = null;
        setTool(null);
      }
      if (pendingNote === overlay.id) pendingNote = null;
      order.delete(overlay.id);
      removing.add(overlay.id);
      queueMicrotask(() => removing.delete(overlay.id));
      if (selectedId === overlay.id) {
        selectedId = null;
        emitSelection();
      }
      // Dropping a drawing that was never finished (a half-placed one, a note with no words) is not a change.
      if (finished(overlay)) notify();
    },
    // The library has no menu on a right click, it removes the drawing: drawings here are deleted with Del or the style bar.
    onRightClick: ({ preventDefault }) => preventDefault?.(),
    onSelected: ({ overlay }) => {
      // The library selects on a click whether or not the drawing is locked: a locked one is left as it is.
      if (locked || overlay.lock) {
        forgetClick();
        return;
      }
      // One the keyboard selected is not the library's to let go of, so it is let go of here.
      if (selectedId !== null && selectedId !== overlay.id && find(selectedId)) {
        chart.overrideOverlay({ id: selectedId, styles: { point: restingPoint() } });
      }
      chart.overrideOverlay({ id: overlay.id, styles: { point: SELECTED_POINT } });
      select(overlay.id);
    },
    onDeselected: ({ overlay }) => {
      chart.overrideOverlay({ id: overlay.id, styles: { point: restingPoint() } });
      if (selectedId === overlay.id) select(null);
    },
  });

  const cancelDrawing = () => {
    const id = placingId;
    placingId = null;
    if (id !== null) quietly(() => chart.removeOverlay({ id }));
    setTool(null);
  };

  const removeAll = () => {
    placingId = null;
    pendingNote = null;
    order.clear();
    chart.removeOverlay();
    if (selectedId !== null) select(null);
    setTool(null);
  };

  return {
    startDrawing(tool) {
      cancelDrawing();
      const id = chart.createOverlay({ name: overlayForTool(tool), ...overlayOptions() }) as string | null;
      if (id === null) return;
      track(id);
      placingId = id;
      setTool(tool);
    },

    cancelDrawing,

    getDrawings() {
      return chart
        .getOverlays()
        .filter((o) => finished(o) && !removing.has(o.id))
        .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
        .map((o): SavedDrawing => serialiseOverlay(o));
    },

    setDrawings(saved) {
      quietly(removeAll);
      sanitiseDrawings(saved).forEach((d) => {
        const id = chart.createOverlay({
          name: d.name,
          points: d.points,
          ...(d.styles ? { styles: d.styles as OverlayCreate['styles'] } : {}),
          ...(d.extendData !== undefined ? { extendData: d.extendData } : {}),
          ...overlayOptions(),
        }) as string | null;
        track(id);
        if (id !== null && locked) chart.overrideOverlay({ id, styles: { point: LOCKED_POINT } });
      });
    },

    cycleDrawing(step) {
      // What a click could select: whole drawings that are not locked, and none at all while they are locked or hidden.
      const list =
        locked || !visible
          ? []
          : chart
              .getOverlays()
              .filter((o) => finished(o) && !removing.has(o.id) && !o.lock && toolForOverlay(o.name) !== null)
              .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
      if (list.length === 0) return null;
      const at = selectedId === null ? -1 : list.findIndex((o) => o.id === selectedId);
      const next = at === -1 ? (step === 1 ? 0 : list.length - 1) : (at + step + list.length) % list.length;
      const chosen = list[next];
      const tool = toolForOverlay(chosen.name);
      if (tool === null) return null;
      if (selectedId !== null && selectedId !== chosen.id && find(selectedId)) {
        chart.overrideOverlay({ id: selectedId, styles: { point: restingPoint() } });
      }
      chart.overrideOverlay({ id: chosen.id, styles: { point: SELECTED_POINT } });
      rememberClick(chosen);
      select(chosen.id);
      return { tool, index: next + 1, count: list.length };
    },

    deselectDrawing() {
      deselect();
    },

    removeSelectedDrawing() {
      if (selectedId === null) return;
      const o = find(selectedId);
      if (o && !o.lock) chart.removeOverlay({ id: o.id });
    },

    clearDrawings() {
      const had = chart.getOverlays().some(finished);
      quietly(removeAll);
      if (had) notify();
    },

    styleSelectedDrawing(patch) {
      const o = selectedId === null ? undefined : find(selectedId);
      if (!o || o.lock) return;
      const current = readStyle(o);
      const next: DrawingStyle = {
        color: typeof patch.color === 'string' ? patch.color : current.color,
        width: isStyleWidth(patch.width) ? patch.width : current.width,
        line: patch.line ?? current.line,
      };
      chart.overrideOverlay({ id: o.id, styles: stylesFor(next) });
      emitSelection();
      notify();
    },

    finishNote(id, text) {
      const o = find(id);
      if (!o) return;
      const isNew = pendingNote === id;
      if (isNew) pendingNote = null;
      if (text === null) {
        // A new note that was given up has no words, so it goes; an old one stays as it was.
        if (isNew) chart.removeOverlay({ id });
        return;
      }
      const words = text.trim().slice(0, MAX_NOTE_LENGTH);
      if (words === '') {
        chart.removeOverlay({ id });
        return;
      }
      const changed = words !== noteText(o.extendData);
      chart.overrideOverlay({ id, extendData: words });
      if (changed) notify();
    },

    setDrawingsLocked(b) {
      locked = b;
      chart.overrideOverlay({ lock: b, styles: { point: b ? LOCKED_POINT : RESTING_POINT } });
      // A locked drawing cannot be selected, so none stays selected.
      if (b) deselect();
    },

    setDrawingsVisible(b) {
      visible = b;
      chart.overrideOverlay({ visible: b });
      if (!b) deselect();
    },

    setMagnet(b) {
      magnet = b;
      chart.overrideOverlay({ mode: b ? 'weak_magnet' : 'normal' });
    },

    onDrawingsChange(cb) {
      changeListeners.add(cb);
      return () => changeListeners.delete(cb);
    },

    onDrawingTool(cb) {
      toolListeners.add(cb);
      return () => toolListeners.delete(cb);
    },

    onDrawingSelection(cb) {
      selectionListeners.add(cb);
      return () => selectionListeners.delete(cb);
    },

    onNoteEdit(cb) {
      noteListeners.add(cb);
      return () => noteListeners.delete(cb);
    },

    dispose() {
      changeListeners.clear();
      toolListeners.clear();
      selectionListeners.clear();
      noteListeners.clear();
    },
  };
}
