import { describe, expect, it, vi } from 'vitest';
import { createFakeStateServer } from '../../test/fakeStateServer';
import { createPrefsController } from './controller';
import { normaliseFormulas, normalisePrefs } from './normalise';
import { DEFAULTS, type PrefsState, type SavedFormula } from './schema';
import { createLocalStore, createServerStore } from './store';

const API = 'http://api.test';
const GOOD: PrefsState = {
  sidebar: { wide: 'rail', desktop: 'expanded', compact: 'auto', mobile: 'auto' },
  dock: { wide: 'closed', desktop: 'open', compact: 'auto', mobile: 'auto' },
  explanations: false,
  screenerColumns: ['symbol', 'close'],
  recent: [{ kind: 'stock', id: 'TCS' }],
  sectionsClosed: ['valuation'],
  tilesClosed: ['markets.movers'],
};

describe('normalisePrefs', () => {
  it('leaves a good value as it was', () => {
    expect(normalisePrefs(GOOD)).toEqual(GOOD);
  });

  it('gives the defaults for anything that is not an object', () => {
    for (const raw of [null, undefined, 'x', 7, [], true]) expect(normalisePrefs(raw)).toEqual(DEFAULTS.prefs);
  });

  it('falls back field by field: wrong types, a missing sidebar, a band that is not one', () => {
    const whole = normalisePrefs({
      sidebar: null,
      dock: { wide: 'sideways', desktop: 'open', compact: 3, extra: 'rail' },
      explanations: 'yes',
      screenerColumns: 'symbol',
      recent: [{ kind: 'stock', id: 'TCS' }, { kind: 'bond', id: 'X' }, 'nope', { kind: 'fund', id: '' }, { kind: 'stock', id: 'TCS' }],
      sectionsClosed: [1, 'valuation', null],
      tilesClosed: [2, 'markets.map', 'future.panel', null],
    });
    expect(whole.sidebar).toEqual(DEFAULTS.prefs.sidebar);
    expect(whole.dock).toEqual({ wide: 'auto', desktop: 'open', compact: 'auto', mobile: 'auto' });
    expect(whole.explanations).toBe(true);
    expect(whole.screenerColumns).toEqual(DEFAULTS.prefs.screenerColumns);
    expect(whole.recent).toEqual([{ kind: 'stock', id: 'TCS' }]);
    expect(whole.sectionsClosed).toEqual(['valuation']);
    expect(whole.tilesClosed).toEqual(['markets.map', 'future.panel']);
  });

  it('defaults tilesClosed to empty on old prefs and keeps sectionsClosed intact', () => {
    const { tilesClosed: _old, ...oldPrefs } = GOOD;
    expect(normalisePrefs(oldPrefs)).toEqual({ ...GOOD, tilesClosed: [] });
    expect(normalisePrefs({ ...GOOD, tilesClosed: 'bad' }).tilesClosed).toEqual([]);
    expect(normalisePrefs({ ...GOOD, tilesClosed: ['unknown.future'] }).sectionsClosed).toEqual(['valuation']);
    expect(normalisePrefs({ ...GOOD, tilesClosed: ['unknown.future'] }).tilesClosed).toEqual(['unknown.future']);
  });

  it('keeps fields a newer version of the app added, so saving does not strip them', () => {
    expect(normalisePrefs({ ...GOOD, density: 'tight' })).toEqual({ ...GOOD, density: 'tight' });
  });

  it('normalises panelWidths: rounds, clamps, drops junk, keeps unknown fields, and tolerates old prefs', () => {
    expect('panelWidths' in normalisePrefs(GOOD)).toBe(false);
    expect('panelWidths' in normalisePrefs({ ...GOOD, panelWidths: 'bad' })).toBe(false);
    expect('panelWidths' in normalisePrefs({ ...GOOD, panelWidths: [] })).toBe(false);
    expect('panelWidths' in normalisePrefs({ ...GOOD, panelWidths: { sidebar: NaN, dock: Infinity } })).toBe(false);

    expect(normalisePrefs({ ...GOOD, panelWidths: { sidebar: 260.6, dock: 410.2 } }).panelWidths).toEqual({
      sidebar: 261,
      dock: 410,
    });
    expect(normalisePrefs({ ...GOOD, panelWidths: { sidebar: 10, dock: 9999 } }).panelWidths).toEqual({
      sidebar: 180,
      dock: 640,
    });
    expect(
      normalisePrefs({ ...GOOD, panelWidths: { sidebar: 'wide', dock: -Infinity, futurePanel: 200 } }).panelWidths,
    ).toEqual({ futurePanel: 200 });
  });
});

describe('normaliseFormulas', () => {
  const FORMULA: SavedFormula = { name: 'Gap', expr: 'close - open', plotIn: 'own', color: 'tomato', width: 2, style: 'histogram' };

  it('leaves good formulas as they were', () => {
    expect(normaliseFormulas({ items: [FORMULA] })).toEqual({ items: [FORMULA] });
  });

  it('gives no formulas for anything that is not a list of them', () => {
    for (const raw of [null, undefined, 'x', [], {}, { items: 'x' }, { items: {} }]) expect(normaliseFormulas(raw)).toEqual({ items: [] });
  });

  it('drops what cannot be drawn, completes what can, and renames nothing', () => {
    const { items } = normaliseFormulas({
      items: [
        FORMULA,
        null,
        { name: 'No expression' },
        { expr: 'close', name: '' },
        { name: 'gap', expr: 'close' },
        { name: 'Odd', expr: 'close', plotIn: 'moon', width: 9, style: 'bars', color: 4 },
      ],
    });
    expect(items.map((i) => i.name)).toEqual(['Gap', 'gap', 'Odd']);
    const odd = items[2];
    expect(odd).toMatchObject({ expr: 'close', plotIn: 'own', width: 1, style: 'line' });
    expect(typeof odd.color).toBe('string');
    expect(odd.color).not.toBe('');
  });
});

describe('what the controller reads from either store goes through them', () => {
  it('malformed prefs and formulas from the server come out whole', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const server = createFakeStateServer();
      server.seed('prefs', { sidebar: 'wide', explanations: 1, recent: 4 }, 2);
      server.seed('formulas', { items: [{ name: 'Gap' }, { name: 'Ok', expr: 'close' }] }, 2);
      const controller = createPrefsController(createServerStore(API, server.fetchFn));
      controller.subscribe('prefs', () => undefined);
      controller.subscribe('formulas', () => undefined);
      await vi.advanceTimersByTimeAsync(0);
      expect(controller.snapshot('prefs').value).toEqual(DEFAULTS.prefs);
      expect(controller.snapshot('formulas').value.items.map((i) => i.name)).toEqual(['Ok']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('so do malformed prefs in local storage', async () => {
    const storage = window.localStorage;
    storage.clear();
    storage.setItem('finaimine:alex:prefs', JSON.stringify({ schema: 1, version: 3, value: { dock: [], sidebar: { wide: 7 } } }));
    const controller = createPrefsController(createLocalStore('alex', storage));
    controller.subscribe('prefs', () => undefined);
    await vi.waitFor(() => expect(controller.snapshot('prefs').status).toBe('ready'));
    expect(controller.snapshot('prefs').value).toEqual(DEFAULTS.prefs);
    storage.clear();
  });

  it("a conflict's stored value is read the same way", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const server = createFakeStateServer();
      const controller = createPrefsController(createServerStore(API, server.fetchFn));
      controller.subscribe('prefs', () => undefined);
      await vi.advanceTimersByTimeAsync(0);
      server.saveElsewhere('prefs', { sidebar: null, explanations: false });
      controller.update('prefs', (prev) => ({ ...prev, recent: [{ kind: 'stock', id: 'TCS' }] }));
      await vi.advanceTimersByTimeAsync(500);
      const saved = server.stored('prefs').value as PrefsState;
      expect(saved.explanations).toBe(false);
      expect(saved.sidebar).toEqual(DEFAULTS.prefs.sidebar);
      expect(saved.recent).toEqual([{ kind: 'stock', id: 'TCS' }]);
    } finally {
      vi.useRealTimers();
    }
  });
});
