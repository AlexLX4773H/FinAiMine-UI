import type { PanelWidths, PrefsState } from '../../lib/prefs/schema';
import type { DockState, SidebarState } from './bands';

export type PanelSide = 'sidebar' | 'dock';

export interface PanelWidthLimits {
  readonly default: number;
  readonly min: number;
  readonly max: number;
}

/** Allowed open-width ranges for the left and right side bars, in pixels. */
export const PANEL_WIDTH_LIMITS: Record<PanelSide, PanelWidthLimits> = {
  sidebar: { default: 220, min: 180, max: 400 },
  dock: { default: 320, min: 280, max: 640 },
};

/** Fixed collapsed widths used to calculate the room left for the page. */
export const SIDEBAR_RAIL_WIDTH = 56;
export const DOCK_STRIP_WIDTH = 36;

/** Minimum width the page column must always keep. */
export const MIN_PAGE_WIDTH = 480;

/** Distance each Left or Right arrow press moves a border. */
export const PANEL_RESIZE_STEP = 16;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Reads a saved width: finite numbers only, rounded and clamped to the side's range; anything else is dropped. */
export function normalisePanelWidth(side: PanelSide, raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  const { min, max } = PANEL_WIDTH_LIMITS[side];
  return clamp(Math.round(raw), min, max);
}

/** Largest width currently possible for `side`, keeping at least `MIN_PAGE_WIDTH` for the page. */
export function maxPanelWidth(side: PanelSide, viewportWidth: number, otherWidth: number): number {
  const { min, max } = PANEL_WIDTH_LIMITS[side];
  const available = Math.floor(viewportWidth - otherWidth - MIN_PAGE_WIDTH);
  return clamp(available, min, max);
}

/** Rounds and clamps a candidate width to `[min, maxAllowed]`. */
export function clampPanelWidth(side: PanelSide, value: number, maxAllowed: number): number {
  const { min } = PANEL_WIDTH_LIMITS[side];
  const upper = Math.max(min, maxAllowed);
  return clamp(Math.round(value), min, upper);
}

export interface PanelWidthLayout {
  /** Open width to use for the sidebar (clamped to fit the window, never overwriting saved prefs). */
  sidebarOpenWidth: number;
  /** Open width to use for the dock (clamped to fit the window, never overwriting saved prefs). */
  dockOpenWidth: number;
  /** Current maximum possible width for the sidebar given the dock's rendered width. */
  sidebarMax: number;
  /** Current maximum possible width for the dock given the sidebar's rendered width. */
  dockMax: number;
}

export interface ResolvePanelWidthsInput {
  viewportWidth: number;
  sidebarState: SidebarState;
  dockState: DockState;
  saved?: PanelWidths;
}

/**
 * Computes the rendered open widths and current maxima for both side bars so the page keeps at least
 * `MIN_PAGE_WIDTH` without changing the saved widths.
 */
export function resolvePanelWidths({
  viewportWidth,
  sidebarState,
  dockState,
  saved,
}: ResolvePanelWidthsInput): PanelWidthLayout {
  const sidebarDesired = normalisePanelWidth('sidebar', saved?.sidebar) ?? PANEL_WIDTH_LIMITS.sidebar.default;
  const dockDesired = normalisePanelWidth('dock', saved?.dock) ?? PANEL_WIDTH_LIMITS.dock.default;

  const sidebarExpanded = sidebarState === 'expanded';
  const dockOpen = dockState === 'open';
  const sidebarFixed = sidebarState === 'rail' ? SIDEBAR_RAIL_WIDTH : 0;
  const dockFixed = dockState === 'closed' || dockState === 'overlay' ? DOCK_STRIP_WIDTH : 0;

  let sidebarOpenWidth = sidebarDesired;
  let dockOpenWidth = dockDesired;

  if (sidebarExpanded && dockOpen) {
    // Shrink the dock first so the navigation bar stays at its chosen width until the dock reaches its minimum.
    const sidebarCap = maxPanelWidth('sidebar', viewportWidth, PANEL_WIDTH_LIMITS.dock.min);
    sidebarOpenWidth = Math.min(sidebarDesired, sidebarCap);
    const dockCap = maxPanelWidth('dock', viewportWidth, sidebarOpenWidth);
    dockOpenWidth = Math.min(dockDesired, dockCap);
  } else if (sidebarExpanded) {
    sidebarOpenWidth = Math.min(sidebarDesired, maxPanelWidth('sidebar', viewportWidth, dockFixed));
  } else if (dockOpen) {
    dockOpenWidth = Math.min(dockDesired, maxPanelWidth('dock', viewportWidth, sidebarFixed));
  }

  const sidebarRendered = sidebarExpanded ? sidebarOpenWidth : sidebarFixed;
  const dockRendered = dockOpen ? dockOpenWidth : dockFixed;

  return {
    sidebarOpenWidth,
    dockOpenWidth,
    sidebarMax: maxPanelWidth('sidebar', viewportWidth, dockRendered),
    dockMax: maxPanelWidth('dock', viewportWidth, sidebarRendered),
  };
}

/** True when either side bar is saved at a width other than its standard width. */
export function hasCustomPanelWidths(panelWidths?: PanelWidths): boolean {
  if (!panelWidths) return false;
  const sidebar = normalisePanelWidth('sidebar', panelWidths.sidebar);
  const dock = normalisePanelWidth('dock', panelWidths.dock);
  return (
    (sidebar !== undefined && sidebar !== PANEL_WIDTH_LIMITS.sidebar.default) ||
    (dock !== undefined && dock !== PANEL_WIDTH_LIMITS.dock.default)
  );
}

/** Updates one side bar's saved width; setting it back to its standard width removes that field. */
export function withPanelWidth(prev: PrefsState, side: PanelSide, width: number): PrefsState {
  const { default: defaultWidth, min, max } = PANEL_WIDTH_LIMITS[side];
  const nextWidth = clamp(Math.round(width), min, max);
  const existing = prev.panelWidths;

  if (nextWidth === defaultWidth) {
    if (!existing || !(side in existing)) return prev;
    const nextWidths: PanelWidths & Record<string, unknown> = { ...existing };
    delete nextWidths[side];
    if (Object.keys(nextWidths).length === 0) {
      const { panelWidths: _removed, ...rest } = prev;
      return rest;
    }
    return { ...prev, panelWidths: nextWidths };
  }

  if (existing?.[side] === nextWidth) return prev;
  return { ...prev, panelWidths: { ...existing, [side]: nextWidth } };
}

/** Removes both saved side bar widths in one update, keeping any unknown fields inside `panelWidths`. */
export function withoutPanelWidths(prev: PrefsState): PrefsState {
  const existing = prev.panelWidths;
  if (!existing || (!('sidebar' in existing) && !('dock' in existing))) return prev;
  const nextWidths: PanelWidths & Record<string, unknown> = { ...existing };
  delete nextWidths.sidebar;
  delete nextWidths.dock;
  if (Object.keys(nextWidths).length === 0) {
    const { panelWidths: _removed, ...rest } = prev;
    return rest;
  }
  return { ...prev, panelWidths: nextWidths };
}
