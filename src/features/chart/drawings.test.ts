import { describe, expect, it } from 'vitest';
import { isStateKey } from '../../lib/prefs/schema';
import {
  MAX_DRAWINGS,
  MAX_NOTE_LENGTH,
  drawingsKey,
  isSavedDrawing,
  measureReadout,
  nearestIndex,
  sameDrawings,
  sanitiseDrawings,
  serialiseOverlay,
} from './drawings';
import { TOOLS, overlayForTool, toolForOverlay, toolForShortcut, toolTitle } from './drawingTools';
import { fundDrawingsOwner } from './fundLayout';
import { MEASURE_OVERLAY, RECT_OVERLAY, TEXT_OVERLAY } from './overlays/names';

const JUN_2 = Date.UTC(2025, 5, 2);
const JUN_6 = Date.UTC(2025, 5, 6);

describe('the tools', () => {
  it('has the eleven tools of the design, each with its own library overlay', () => {
    expect(TOOLS.map((t) => t.tool)).toEqual(['trend', 'ray', 'extended', 'hline', 'hray', 'vline', 'channel', 'fib', 'rect', 'text', 'measure']);
    expect(TOOLS.map((t) => t.overlay)).toEqual([
      'segment',
      'rayLine',
      'straightLine',
      'horizontalStraightLine',
      'horizontalRayLine',
      'verticalStraightLine',
      'parallelStraightLine',
      'fibonacciLine',
      RECT_OVERLAY,
      TEXT_OVERLAY,
      MEASURE_OVERLAY,
    ]);
    expect(new Set(TOOLS.map((t) => t.overlay)).size).toBe(TOOLS.length);
    // Every one can be saved and restored: exactly one number of points makes a drawing of it.
    TOOLS.forEach((t) => {
      const accepted = [1, 2, 3].filter((n) =>
        isSavedDrawing({
          name: t.overlay,
          points: Array.from({ length: n }, (_, i) => ({ timestamp: JUN_2 + i, value: 1 })),
          ...(t.tool === 'text' ? { extendData: 'note' } : {}),
        }),
      );
      expect(accepted, t.label).toHaveLength(1);
    });
    expect(toolForOverlay('segment')).toBe('trend');
    expect(overlayForTool('fib')).toBe('fibonacciLine');
  });

  it('gives Alt T, Alt H and Alt F to the trend line, the horizontal line and Fibonacci, and no other tool a shortcut', () => {
    expect(TOOLS.filter((t) => t.shortcut).map((t) => [t.tool, t.shortcut])).toEqual([
      ['trend', 'Alt+T'],
      ['hline', 'Alt+H'],
      ['fib', 'Alt+F'],
    ]);
    expect(toolTitle(TOOLS[0])).toBe('Trend line (Alt T)');
    expect(toolTitle(TOOLS[1])).toBe('Ray');
  });

  it('reads the physical key, so Alt T still works where Alt changes what the key types', () => {
    const press = (code: string, over: Partial<Parameters<typeof toolForShortcut>[0]> = {}) =>
      toolForShortcut({ code, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, ...over });
    expect(press('KeyT')).toBe('trend');
    expect(press('KeyH')).toBe('hline');
    expect(press('KeyF')).toBe('fib');
    expect(press('KeyX')).toBeNull();
    expect(press('KeyT', { altKey: false })).toBeNull();
    expect(press('KeyT', { ctrlKey: true })).toBeNull();
    expect(press('KeyT', { shiftKey: true })).toBeNull();
  });
});

describe('a drawing as saved', () => {
  const overlay = (dataIndex: number) => ({
    name: 'segment',
    points: [
      { dataIndex, timestamp: JUN_2, value: 2941.1 },
      { dataIndex: dataIndex + 4, timestamp: JUN_6, value: 2988.35 },
    ],
    styles: { line: { color: '#6e9bd1', size: 2, style: 'dashed' }, point: { color: '#d4af37' } },
    extendData: undefined,
  });

  it('is anchored by timestamp and price, never by data index, so it is the same on any bar size', () => {
    // The same trend line on daily bars (indexes 40 and 44) and, after the interval is changed, on weekly ones (8 and 9).
    const daily = serialiseOverlay(overlay(40));
    const weekly = serialiseOverlay({ ...overlay(8), points: [{ dataIndex: 8, timestamp: JUN_2, value: 2941.1 }, { dataIndex: 9, timestamp: JUN_6, value: 2988.35 }] });
    expect(weekly).toEqual(daily);
    expect(daily.points).toEqual([
      { timestamp: JUN_2, value: 2941.1 },
      { timestamp: JUN_6, value: 2988.35 },
    ]);
    expect(JSON.stringify(daily)).not.toContain('dataIndex');
  });

  it('keeps the drawing\u2019s own style and leaves out the handles, which belong to the selection', () => {
    const saved = serialiseOverlay(overlay(0));
    expect(saved.styles).toEqual({ line: { color: '#6e9bd1', size: 2, style: 'dashed' } });
  });

  it('puts a drawing on the nearest bar of whatever size the chart has now, without changing what is saved', () => {
    const daily = [0, 1, 2, 3, 4].map((d) => ({ timestamp: Date.UTC(2025, 5, 2 + d) }));
    const weekly = [{ timestamp: Date.UTC(2025, 5, 6) }, { timestamp: Date.UTC(2025, 5, 13) }];
    expect(nearestIndex(daily, JUN_2)).toBe(0);
    expect(nearestIndex(daily, JUN_6)).toBe(4);
    // Monday 2 June and Friday 6 June are in the same week, and the week's bar is dated its last session.
    expect(nearestIndex(weekly, JUN_2)).toBe(0);
    expect(nearestIndex(weekly, JUN_6)).toBe(0);
    expect(nearestIndex(weekly, Date.UTC(2025, 5, 12))).toBe(1);
    expect(nearestIndex([], JUN_2)).toBe(-1);
  });

  it('is checked before it is drawn: a known name, the right number of finite points, plain words', () => {
    const line = { name: 'segment', points: [{ timestamp: JUN_2, value: 1 }, { timestamp: JUN_6, value: 2 }] };
    expect(isSavedDrawing(line)).toBe(true);
    expect(isSavedDrawing({ ...line, name: 'brush' })).toBe(false);
    expect(isSavedDrawing({ ...line, points: line.points.slice(0, 1) })).toBe(false);
    expect(isSavedDrawing({ ...line, points: [{ timestamp: JUN_2, value: Number.NaN }, line.points[1]] })).toBe(false);
    expect(isSavedDrawing({ ...line, points: [{ timestamp: '2025-06-02', value: 1 }, line.points[1]] })).toBe(false);
    expect(isSavedDrawing(null)).toBe(false);
    // A note has words, as text.
    const note = { name: TEXT_OVERLAY, points: [{ timestamp: JUN_2, value: 1 }] };
    expect(isSavedDrawing({ ...note, extendData: 'Breakout' })).toBe(true);
    expect(isSavedDrawing({ ...note, extendData: '   ' })).toBe(false);
    expect(isSavedDrawing({ ...note, extendData: { html: '<b>x</b>' } })).toBe(false);
    expect(isSavedDrawing(note)).toBe(false);
  });

  it('keeps a horizontal ray with its two points: the second one gives the way it points', () => {
    const p = { timestamp: JUN_2, value: 100 };
    const ray = { name: 'horizontalRayLine', points: [p, { timestamp: JUN_6, value: 100 }] };
    expect(isSavedDrawing(ray)).toBe(true);
    expect(isSavedDrawing({ ...ray, points: [p] })).toBe(false);
  });

  it('is cleaned when read back: what is not a drawing is dropped, a note is plain text, and the list is bounded', () => {
    const good = { name: 'horizontalStraightLine', points: [{ timestamp: JUN_2, value: 100 }] };
    expect(sanitiseDrawings('nope')).toEqual([]);
    expect(sanitiseDrawings([good, { name: 'evil', points: [] }, 7, null])).toEqual([good]);
    const long = 'x'.repeat(MAX_NOTE_LENGTH + 30);
    const [note] = sanitiseDrawings([{ name: TEXT_OVERLAY, points: [{ timestamp: JUN_2, value: 1 }], extendData: long }]);
    expect((note.extendData as string).length).toBe(MAX_NOTE_LENGTH);
    // Markup stays as the characters it is: it is only ever drawn on a canvas.
    const [markup] = sanitiseDrawings([{ name: TEXT_OVERLAY, points: [{ timestamp: JUN_2, value: 1 }], extendData: '<img src=x onerror=alert(1)>' }]);
    expect(markup.extendData).toBe('<img src=x onerror=alert(1)>');
    // Extra fields (a data index, a handle style) are not kept.
    const [cleaned] = sanitiseDrawings([{ ...good, points: [{ timestamp: JUN_2, value: 100, dataIndex: 5 }], styles: { point: { color: 'x' }, line: { color: 'y' } }, other: 1 }]);
    expect(cleaned).toEqual({ ...good, styles: { line: { color: 'y' } } });
    expect(sanitiseDrawings(Array.from({ length: MAX_DRAWINGS + 20 }, () => good))).toHaveLength(MAX_DRAWINGS);
  });

  it('tells when two lists are the same, so a change that changes nothing is not a step', () => {
    const a = [{ name: 'segment', points: [{ timestamp: 1, value: 2 }] }];
    expect(sameDrawings(a, JSON.parse(JSON.stringify(a)))).toBe(true);
    expect(sameDrawings(a, [])).toBe(false);
    expect(sameDrawings([], [])).toBe(true);
  });

  it('is saved under the stock\u2019s own key', () => {
    expect(drawingsKey('RELIANCE')).toBe('drawings:RELIANCE');
    expect(drawingsKey('m&m')).toBe('drawings:M&M');
  });

  it('keeps a fund\u2019s drawings apart from those of a stock with the same digits', () => {
    const fund = drawingsKey(fundDrawingsOwner('900101'));
    expect(fund).toBe('drawings:FUND-900101');
    expect(fund).not.toBe(drawingsKey('900101'));
    // A key the server accepts, so it is saved and not refused.
    expect(isStateKey(fund)).toBe(true);
    // A stock symbol that is all digits is saved under its own key, as before.
    expect(drawingsKey('900101')).toBe('drawings:900101');
  });
});

describe('the price range measure', () => {
  it('says the move in rupees and percent, signed, and how many sessions it spans', () => {
    // 2,941.10 to 2,988.35 is +47.25, which is 1.6065% of the first price.
    expect(measureReadout({ value: 2941.1 }, { value: 2988.35 }, 11)).toEqual({
      change: '\u0394\u20B9 +47.25',
      percent: '\u0394% +1.61%',
      span: '11 sessions',
    });
  });

  it('writes a fall with U+2212, never a hyphen', () => {
    const down = measureReadout({ value: 200 }, { value: 190 }, 3);
    expect(down.change).toBe('\u0394\u20B9 \u221210.00');
    expect(down.percent).toBe('\u0394% \u22125.00%');
    expect(down.change).not.toContain('-');
  });

  it('counts the other way round the same, and says one session in the singular', () => {
    expect(measureReadout({ value: 100 }, { value: 100 }, -1)).toEqual({ change: '\u0394\u20B9 0.00', percent: '\u0394% 0.00%', span: '1 session' });
    expect(measureReadout({ value: 100 }, { value: 101 }, -7).span).toBe('7 sessions');
  });

  it('reads at the precision it is given: a NAV change is 4 dp, a price change stays 2 dp', () => {
    // 86.4312 to 86.4744 is +0.0432; at 2 dp that would be a misleading +0.04.
    expect(measureReadout({ value: 86.4312 }, { value: 86.4744 }, 3, 'session', 4)).toEqual({
      change: '\u0394\u20B9 +0.0432',
      percent: '\u0394% +0.05%',
      span: '3 sessions',
    });
    expect(measureReadout({ value: 86.4744 }, { value: 86.4312 }, 3, 'session', 4).change).toBe('\u0394\u20B9 \u22120.0432');
    expect(measureReadout({ value: 86.4312 }, { value: 86.4744 }, 3).change).toBe('\u0394\u20B9 +0.04');
  });

  it('names a week or a month when the bars are those, and shows a dash where there is nothing to divide by', () => {
    expect(measureReadout({ value: 100 }, { value: 110 }, 4, 'week').span).toBe('4 weeks');
    expect(measureReadout({ value: 100 }, { value: 110 }, 1, 'month').span).toBe('1 month');
    expect(measureReadout({ value: 0 }, { value: 5 }, 2).percent).toBe('\u0394% \u2014');
  });
});
