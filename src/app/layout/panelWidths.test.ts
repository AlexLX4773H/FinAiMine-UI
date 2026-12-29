import { describe, expect, it } from 'vitest';
import { DEFAULTS, type PrefsState } from '../../lib/prefs/schema';
import {
  clampPanelWidth,
  hasCustomPanelWidths,
  maxPanelWidth,
  normalisePanelWidth,
  PANEL_WIDTH_LIMITS,
  resolvePanelWidths,
  withPanelWidth,
  withoutPanelWidths,
} from './panelWidths';

const BASE: PrefsState = DEFAULTS.prefs;

describe('normalisePanelWidth', () => {
  it('rounds finite numbers and clamps them to the side range', () => {
    expect(normalisePanelWidth('sidebar', 250.4)).toBe(250);
    expect(normalisePanelWidth('sidebar', 250.6)).toBe(251);
    expect(normalisePanelWidth('sidebar', 100)).toBe(PANEL_WIDTH_LIMITS.sidebar.min);
    expect(normalisePanelWidth('sidebar', 900)).toBe(PANEL_WIDTH_LIMITS.sidebar.max);
    expect(normalisePanelWidth('dock', 100)).toBe(PANEL_WIDTH_LIMITS.dock.min);
    expect(normalisePanelWidth('dock', 900)).toBe(PANEL_WIDTH_LIMITS.dock.max);
  });

  it('drops anything that is not a finite number', () => {
    for (const bad of [undefined, null, '260', true, NaN, Infinity, -Infinity, {}, []]) {
      expect(normalisePanelWidth('sidebar', bad)).toBeUndefined();
      expect(normalisePanelWidth('dock', bad)).toBeUndefined();
    }
  });
});

describe('maxPanelWidth and clampPanelWidth', () => {
  it('reserves at least 480px for the page while respecting panel limits', () => {
    expect(maxPanelWidth('sidebar', 1600, 320)).toBe(400);
    expect(maxPanelWidth('dock', 1600, 220)).toBe(640);
    expect(maxPanelWidth('dock', 1200, 220)).toBe(500);
    expect(maxPanelWidth('sidebar', 1200, 500)).toBe(220);
    expect(maxPanelWidth('dock', 1200, 56)).toBe(640);
    // Even on very small windows, never drops below the panel minimum.
    expect(maxPanelWidth('sidebar', 700, 320)).toBe(180);
    expect(maxPanelWidth('dock', 700, 220)).toBe(280);
  });

  it('clamps candidate widths to [min, maxAllowed]', () => {
    expect(clampPanelWidth('sidebar', 150, 320)).toBe(180);
    expect(clampPanelWidth('sidebar', 350, 320)).toBe(320);
    expect(clampPanelWidth('dock', 550.7, 500)).toBe(500);
    expect(clampPanelWidth('dock', 200, 500)).toBe(280);
  });
});

describe('resolvePanelWidths', () => {
  it('uses defaults when nothing is saved', () => {
    expect(
      resolvePanelWidths({ viewportWidth: 1600, sidebarState: 'expanded', dockState: 'open' }),
    ).toEqual({ sidebarOpenWidth: 220, dockOpenWidth: 320, sidebarMax: 400, dockMax: 640 });
  });

  it('clamps rendered widths on small windows without losing saved values on resize back up', () => {
    const saved = { sidebar: 400, dock: 640 };
    const small = resolvePanelWidths({ viewportWidth: 1200, sidebarState: 'expanded', dockState: 'open', saved });
    expect(small.sidebarOpenWidth).toBe(400);
    expect(small.dockOpenWidth).toBe(320);
    expect(1200 - small.sidebarOpenWidth - small.dockOpenWidth).toBe(480);
    expect(small.sidebarMax).toBe(400);
    expect(small.dockMax).toBe(320);

    const wide = resolvePanelWidths({ viewportWidth: 1600, sidebarState: 'expanded', dockState: 'open', saved });
    expect(wide.sidebarOpenWidth).toBe(400);
    expect(wide.dockOpenWidth).toBe(640);
    expect(1600 - wide.sidebarOpenWidth - wide.dockOpenWidth).toBe(560);
  });

  it('counts the collapsed rail or strip width when calculating the open bar limit', () => {
    const railAndDock = resolvePanelWidths({
      viewportWidth: 1200,
      sidebarState: 'rail',
      dockState: 'open',
      saved: { dock: 640 },
    });
    expect(railAndDock.dockOpenWidth).toBe(640);
    expect(railAndDock.dockMax).toBe(640);

    const expandedAndStrip = resolvePanelWidths({
      viewportWidth: 960,
      sidebarState: 'expanded',
      dockState: 'closed',
      saved: { sidebar: 400 },
    });
    expect(expandedAndStrip.sidebarOpenWidth).toBe(400);
    expect(expandedAndStrip.sidebarMax).toBe(400);

    const tinyWindow = resolvePanelWidths({
      viewportWidth: 860,
      sidebarState: 'expanded',
      dockState: 'closed',
      saved: { sidebar: 400 },
    });
    expect(tinyWindow.sidebarOpenWidth).toBe(344);
    expect(tinyWindow.sidebarMax).toBe(344);
  });

  it('ignores the dock width when the dock is not rendered (data outage / page)', () => {
    const layout = resolvePanelWidths({
      viewportWidth: 900,
      sidebarState: 'expanded',
      dockState: 'page',
      saved: { sidebar: 400, dock: 640 },
    });
    expect(layout.sidebarOpenWidth).toBe(400);
    expect(layout.sidebarMax).toBe(400);
  });
});

describe('panel width pref updaters', () => {
  it('detects custom widths and ignores standard values', () => {
    expect(hasCustomPanelWidths(undefined)).toBe(false);
    expect(hasCustomPanelWidths({})).toBe(false);
    expect(hasCustomPanelWidths({ sidebar: 220, dock: 320 })).toBe(false);
    expect(hasCustomPanelWidths({ sidebar: 260 })).toBe(true);
    expect(hasCustomPanelWidths({ dock: 400 })).toBe(true);
  });

  it('sets clamped values, removes default fields, and deletes panelWidths when empty', () => {
    const withSidebar = withPanelWidth(BASE, 'sidebar', 300.4);
    expect(withSidebar.panelWidths).toEqual({ sidebar: 300 });
    expect(withPanelWidth(withSidebar, 'sidebar', 300)).toBe(withSidebar);

    const withBoth = withPanelWidth(withSidebar, 'dock', 900);
    expect(withBoth.panelWidths).toEqual({ sidebar: 300, dock: 640 });

    const dockReset = withPanelWidth(withBoth, 'dock', 320);
    expect(dockReset.panelWidths).toEqual({ sidebar: 300 });

    const allReset = withPanelWidth(dockReset, 'sidebar', 220);
    expect('panelWidths' in allReset).toBe(false);
    expect(withPanelWidth(BASE, 'sidebar', 220)).toBe(BASE);
  });

  it('resets both sides in one update while preserving unknown keys', () => {
    const seeded: PrefsState = {
      ...BASE,
      panelWidths: { sidebar: 300, dock: 450, futureBar: 120 } as PrefsState['panelWidths'],
    };
    const cleared = withoutPanelWidths(seeded);
    expect(cleared.panelWidths).toEqual({ futureBar: 120 });
    expect(withoutPanelWidths(cleared)).toBe(cleared);

    const onlyKnown: PrefsState = { ...BASE, panelWidths: { sidebar: 300, dock: 450 } };
    expect('panelWidths' in withoutPanelWidths(onlyKnown)).toBe(false);
  });
});
