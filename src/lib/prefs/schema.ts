// What a user saves, and what they get before they have saved anything. The server stores these as opaque JSON
// (contract: `/api/me/state/{key}`), so these shapes are owned here.
import type { CountryId } from '../../app/country/country';

/** Bump when a stored shape changes incompatibly. A local envelope from any other schema reads as empty. */
export const SCHEMA_VERSION = 1;

/** Width bands (design §7.4): >=1440 wide, 1200-1439 desktop, 960-1199 compact, <960 mobile. */
export type Band = 'wide' | 'desktop' | 'compact' | 'mobile';

export const RANGE_KEYS = ['1D', '2D', '1W', '2W', '1M', '2M', '3M', '6M', 'YTD', '1Y', '2Y', '3Y', '5Y', '10Y', 'All'] as const;
export type RangeKey = (typeof RANGE_KEYS)[number];

/** Fund charts have daily NAV only: no 1D/2D intraday ranges. */
export const FUND_RANGE_KEYS = ['1W', '2W', '1M', '2M', '3M', '6M', 'YTD', '1Y', '2Y', '3Y', '5Y', '10Y', 'All'] as const;

export const MAP_RANGES = RANGE_KEYS;
export type MapRange = (typeof MAP_RANGES)[number];

export type ChartType = 'candles' | 'line' | 'area';
export type Interval = 'D' | 'W' | 'M';

/** What a formula on the chart is, so a layout holds it whole: the saved ones and the ones applied once. */
export interface FormulaPlot {
  expr: string;
  style: 'line' | 'histogram';
}

export interface IndicatorConfig {
  id: string;
  kind: string;
  params: number[];
  color: string | null;
  width: 1 | 2;
  visible: boolean;
  pane: 'price' | 'own';
  /** Only on a formula (`kind` is `formula:<name>`). A layout saved before formulas has none anywhere. */
  formula?: FormulaPlot;
}

export interface ChartLayout {
  type: ChartType;
  range: RangeKey;
  interval: Interval;
  indicators: IndicatorConfig[];
  compare: string[];
  paneHeights: Record<string, number>;
}

export interface SavedFormula {
  name: string;
  expr: string;
  plotIn: 'price' | 'own';
  color: string;
  width: 1 | 2;
  style: 'line' | 'histogram';
}

export interface WatchItem {
  kind: 'stock' | 'fund';
  id: string;
}

/** The Nifty 50 is pinned in the UI and never stored here. */
export interface WatchlistState {
  items: WatchItem[];
}

export interface LayoutsState {
  default: ChartLayout;
  perSymbol: Record<string, ChartLayout>;
  named: { name: string; layout: ChartLayout }[];
}

export interface FormulasState {
  items: SavedFormula[];
}

export interface PanelWidths {
  sidebar?: number;
  dock?: number;
}

export interface PrefsState {
  sidebar: Record<Band, 'auto' | 'expanded' | 'rail'>;
  dock: Record<Band, 'auto' | 'open' | 'closed'>;
  explanations: boolean;
  screenerColumns: string[];
  recent: WatchItem[];
  /**
   * The stock page's Details sections the user has folded away (their ids). Absent in prefs saved before the page
   * existed, so read it as `?? []` (all open): the stored value is whatever the server kept.
   */
  sectionsClosed?: string[];
  /**
   * Markets, My Portfolio and Predictions panels the user has minimised (their stable tile ids). Absent in older saved prefs,
   * so read it as `?? []` (all open) and keep unknown ids for newer versions or unavailable panels.
   */
  tilesClosed?: string[];
  /**
   * Custom open widths in pixels for the left and right side bars, shared across width bands. Absent means standard
   * widths (220 / 320); returning a side to its standard width removes its field.
   */
  panelWidths?: PanelWidths;
  /** Last selected market country. Absent in older saved prefs and defaults to India (`in`). */
  country?: CountryId;
}

/** Settings stored per country under `us:prefs` (only these two fields; all other settings stay shared under `prefs`). */
export interface UsPrefsState {
  screenerColumns: string[];
  recent: WatchItem[];
}

/** Drawing overlays are KLineChart's own objects; the chart module owns their shape. */
export interface DrawingsState {
  overlays: unknown[];
}

export const US_PREFIX = 'us:';

export type FixedKey = 'watchlist' | 'layouts' | 'formulas' | 'prefs';
export type UsFixedKey = 'us:watchlist' | 'us:layouts' | 'us:prefs';
export type DrawingsKey = `drawings:${string}`;
export type UsDrawingsKey = `us:drawings:${string}`;
export type AnyDrawingsKey = DrawingsKey | UsDrawingsKey;
export type CountryPrefKey = 'watchlist' | 'layouts' | 'prefs' | DrawingsKey;
export type StateKey = FixedKey | UsFixedKey | AnyDrawingsKey;

interface FixedValues {
  watchlist: WatchlistState;
  layouts: LayoutsState;
  formulas: FormulasState;
  prefs: PrefsState;
  'us:watchlist': WatchlistState;
  'us:layouts': LayoutsState;
  'us:prefs': UsPrefsState;
}

export type StateValue<K extends StateKey> = K extends AnyDrawingsKey
  ? DrawingsState
  : K extends FixedKey | UsFixedKey
    ? FixedValues[K]
    : never;

export const FIXED_KEYS: readonly FixedKey[] = ['watchlist', 'layouts', 'formulas', 'prefs'];
export const US_FIXED_KEYS: readonly UsFixedKey[] = ['us:watchlist', 'us:layouts', 'us:prefs'];

// The same pattern the server enforces (contract), so a key the server would answer 400 to is never sent.
// Formulas are always shared across countries: `us:formulas` is never accepted.
const KEY_PATTERN = /^((us:)?(watchlist|layouts|prefs|drawings:[A-Z0-9&-]{1,20})|formulas)$/;

export function isStateKey(key: string): key is StateKey {
  return KEY_PATTERN.test(key);
}

export function isUsKey(key: StateKey): boolean {
  return key.startsWith(US_PREFIX);
}

export function isDrawingsKey(key: StateKey): key is AnyDrawingsKey {
  return key.startsWith('drawings:') || key.startsWith('us:drawings:');
}

export function baseKey(key: StateKey): FixedKey | DrawingsKey {
  return (isUsKey(key) ? key.slice(US_PREFIX.length) : key) as FixedKey | DrawingsKey;
}

export function keyForCountry<K extends CountryPrefKey>(country: CountryId, key: K): K | `us:${K}` {
  return country === 'us' ? `${US_PREFIX}${key}` : key;
}

/** In development the defaults are frozen, so an updater that mutates its argument fails loudly instead of corrupting them. */
function guarded<T>(value: T): T {
  if (import.meta.env.DEV && typeof value === 'object' && value !== null) {
    Object.values(value).forEach(guarded);
    Object.freeze(value);
  }
  return value;
}

const DEFAULT_LAYOUT: ChartLayout = {
  type: 'candles',
  range: '6M',
  interval: 'D',
  indicators: [
    { id: 'delivery_pct', kind: 'delivery_pct', params: [], color: null, width: 1, visible: true, pane: 'own' },
    { id: 'delivery_spikes', kind: 'delivery_spikes', params: [], color: null, width: 1, visible: true, pane: 'price' },
  ],
  compare: [],
  paneHeights: {},
};

// Optional screener columns (1W, sentiment, model, P/E, market cap, volatility, 52-week) start hidden (design §8.2).
const DEFAULT_SCREENER_COLUMNS = [
  'symbol',
  'name',
  'close',
  'ret_1d_pct',
  'ret_1m_pct',
  'ret_1y_pct',
  'excess_1m_pts',
  'rsi_14',
  'delivery_pct',
  'spark_30',
];

export const DEFAULTS: { [K in FixedKey]: StateValue<K> } = guarded({
  watchlist: { items: [] },
  layouts: { default: DEFAULT_LAYOUT, perSymbol: {}, named: [] },
  formulas: { items: [] },
  prefs: {
    sidebar: { wide: 'auto', desktop: 'auto', compact: 'auto', mobile: 'auto' },
    dock: { wide: 'auto', desktop: 'auto', compact: 'auto', mobile: 'auto' },
    explanations: true,
    screenerColumns: DEFAULT_SCREENER_COLUMNS,
    recent: [],
    sectionsClosed: [],
    tilesClosed: [],
  },
});

const US_DEFAULT_LAYOUT: ChartLayout = {
  type: 'candles',
  range: '6M',
  interval: 'D',
  indicators: [],
  compare: [],
  paneHeights: {},
};

const US_DEFAULT_SCREENER_COLUMNS = DEFAULT_SCREENER_COLUMNS.filter((id) => id !== 'delivery_pct');

export const US_DEFAULTS: { [K in UsFixedKey]: StateValue<K> } = guarded({
  'us:watchlist': { items: [] },
  'us:layouts': { default: US_DEFAULT_LAYOUT, perSymbol: {}, named: [] },
  'us:prefs': {
    screenerColumns: US_DEFAULT_SCREENER_COLUMNS,
    recent: [],
  },
});

const EMPTY_DRAWINGS: DrawingsState = guarded({ overlays: [] });

/** What a key holds before anything is saved. The same object every time, so callers can compare it by identity. */
export function defaultFor<K extends StateKey>(key: K): StateValue<K> {
  if (isDrawingsKey(key)) return EMPTY_DRAWINGS as StateValue<K>;
  if (isUsKey(key)) return US_DEFAULTS[key as UsFixedKey] as StateValue<K>;
  return DEFAULTS[key as FixedKey] as StateValue<K>;
}
