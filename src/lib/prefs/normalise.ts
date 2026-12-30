// What the server keeps under `prefs` and `formulas` is opaque JSON: older than the code that reads it, from a newer
// version, hand-edited, or half written. Everything read from a store (the server's or the browser's, a first read or the
// value a conflict brings) goes through here, so the app only ever sees a whole value. Nothing here throws, and a good
// value comes out equal to what went in. Fields this version does not know are kept, so saving never strips what a
// newer one wrote.
//
// This is the gate, not a schema version: the `version` the server stores beside a value is its optimistic-concurrency
// counter (API contract), and the wire format is not changed. Layouts and drawings have their own readers
// (`normaliseLayouts`, the drawings hook) at the chart.
import { isCountryId } from '../../app/country/country';
import { normalisePanelWidth } from '../../app/layout/panelWidths';
import { seriesSlot } from '../../features/chart/theme';
import {
  DEFAULTS,
  US_DEFAULTS,
  type Band,
  type FormulasState,
  type PanelWidths,
  type PrefsState,
  type SavedFormula,
  type UsPrefsState,
  type WatchItem,
} from './schema';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find((a) => a === value) ?? fallback;
}

// A record that must name every band, so a band added to the schema fails the compiler here until it is read.
const BANDS = Object.keys({ wide: true, desktop: true, compact: true, mobile: true } satisfies Record<Band, true>) as Band[];

function perBand<T extends string>(raw: unknown, allowed: readonly T[], fallback: Record<Band, T>): Record<Band, T> {
  const source = isRecord(raw) ? raw : {};
  return Object.fromEntries(BANDS.map((band) => [band, oneOf(source[band], allowed, fallback[band])])) as Record<Band, T>;
}

const strings = (raw: unknown): string[] | null => (Array.isArray(raw) ? raw.filter((s): s is string => typeof s === 'string') : null);

function recent(raw: unknown): WatchItem[] {
  if (!Array.isArray(raw)) return [];
  const items: WatchItem[] = [];
  for (const entry of raw as unknown[]) {
    if (!isRecord(entry)) continue;
    const { kind, id } = entry;
    if ((kind !== 'stock' && kind !== 'fund') || typeof id !== 'string' || id === '') continue;
    if (!items.some((seen) => seen.kind === kind && seen.id === id)) items.push({ kind, id });
  }
  return items;
}

function panelWidths(raw: unknown): PanelWidths | undefined {
  if (!isRecord(raw)) return undefined;
  const { sidebar: rawSidebar, dock: rawDock, ...unknown } = raw;
  const next: PanelWidths & Record<string, unknown> = { ...unknown };
  const sidebar = normalisePanelWidth('sidebar', rawSidebar);
  const dock = normalisePanelWidth('dock', rawDock);
  if (sidebar !== undefined) next.sidebar = sidebar;
  if (dock !== undefined) next.dock = dock;
  return Object.keys(next).length > 0 ? next : undefined;
}

/** The saved settings, whole: every field is its own where it is valid and the default where it is not. */
export function normalisePrefs(raw: unknown): PrefsState {
  const source = isRecord(raw) ? raw : {};
  const { panelWidths: rawPanelWidths, country: rawCountry, ...rest } = source;
  const base = DEFAULTS.prefs;
  const widths = panelWidths(rawPanelWidths);
  return {
    ...rest,
    sidebar: perBand(source.sidebar, ['auto', 'expanded', 'rail'], base.sidebar),
    dock: perBand(source.dock, ['auto', 'open', 'closed'], base.dock),
    explanations: typeof source.explanations === 'boolean' ? source.explanations : base.explanations,
    screenerColumns: strings(source.screenerColumns) ?? base.screenerColumns,
    recent: recent(source.recent),
    sectionsClosed: strings(source.sectionsClosed) ?? [],
    tilesClosed: strings(source.tilesClosed) ?? [],
    ...(widths !== undefined ? { panelWidths: widths } : {}),
    ...(isCountryId(rawCountry) ? { country: rawCountry } : {}),
  };
}

function formula(raw: unknown): SavedFormula | null {
  if (!isRecord(raw)) return null;
  const { name, expr, color } = raw;
  // A formula with no name or no expression cannot be listed or drawn.
  if (typeof name !== 'string' || name.trim() === '' || typeof expr !== 'string' || expr.trim() === '') return null;
  return {
    ...raw,
    name,
    expr,
    plotIn: oneOf(raw.plotIn, ['price', 'own'], 'own'),
    color: typeof color === 'string' && color !== '' ? color : (seriesSlot(0) ?? 'currentColor'),
    width: raw.width === 2 ? 2 : 1,
    style: oneOf(raw.style, ['line', 'histogram'], 'line'),
  };
}

/** The saved US settings, whole: only `screenerColumns` and `recent` (no shared fields, no fund items), with US defaults. */
export function normaliseUsPrefs(raw: unknown): UsPrefsState {
  const source = isRecord(raw) ? raw : {};
  const {
    sidebar: _sidebar,
    dock: _dock,
    explanations: _explanations,
    sectionsClosed: _sectionsClosed,
    tilesClosed: _tilesClosed,
    panelWidths: _panelWidths,
    country: _country,
    screenerColumns: rawColumns,
    recent: rawRecent,
    ...unknown
  } = source;
  const base = US_DEFAULTS['us:prefs'];
  return {
    ...unknown,
    screenerColumns: strings(rawColumns) ?? base.screenerColumns,
    recent: recent(rawRecent).filter((item) => item.kind === 'stock'),
  };
}

/** The saved formulas, whole: the ones that can be drawn, in the order they were saved. Nothing else is removed or renamed. */
export function normaliseFormulas(raw: unknown): FormulasState {
  const list = isRecord(raw) && Array.isArray(raw.items) ? (raw.items as unknown[]) : [];
  const items: SavedFormula[] = [];
  for (const entry of list) {
    const whole = formula(entry);
    if (whole) items.push(whole);
  }
  return { ...(isRecord(raw) ? raw : {}), items };
}
