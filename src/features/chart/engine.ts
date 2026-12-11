// The one seam between the app and the chart library. Everything outside `kline.ts` talks to this, so the
// workspace and the toolbar can be tested against a fake and the library could be swapped without touching them.
import type { ChartType, IndicatorConfig } from '../../lib/prefs/schema';
import type { Bar } from './bars';

export type DrawingTool =
  | 'trend'
  | 'ray'
  | 'extended'
  | 'hline'
  | 'hray'
  | 'vline'
  | 'channel'
  | 'fib'
  | 'rect'
  | 'text'
  | 'measure';

export interface CompareSeries {
  id: string;
  label: string;
  color: string;
  points: { date: string; close: number | null }[];
}

export interface CrosshairPoint {
  /** `yyyy-mm-dd` of the bar under the crosshair. */
  date: string;
  /** The bar's own figures (`open`, `high`, `low`, `close`, `volume`, `delivery_pct`), `null` where the bar has none. */
  values: Record<string, number | null>;
}

export interface VisibleRange {
  /** `yyyy-mm-dd` of the first and last bar on screen. */
  from: string;
  to: string;
}

export interface ChartEngine {
  setBars(bars: Bar[]): void;
  setType(t: ChartType): void;

  addIndicator(cfg: IndicatorConfig): void;
  updateIndicator(cfg: IndicatorConfig): void;
  removeIndicator(id: string): void;
  /** A non-empty list switches the price axis to percent change from the first visible bar. */
  setCompare(series: CompareSeries[]): void;

  startDrawing(tool: DrawingTool): void;
  getDrawings(): unknown[];
  setDrawings(d: unknown[]): void;
  removeSelectedDrawing(): void;
  clearDrawings(): void;
  setDrawingsLocked(b: boolean): void;
  setDrawingsVisible(b: boolean): void;
  setMagnet(b: boolean): void;

  /** `null` when the pointer leaves the chart. Returns the way to stop listening. */
  onCrosshair(cb: (p: CrosshairPoint | null) => void): () => void;
  onDrawingsChange(cb: () => void): () => void;
  /** Called once the visible range settles after a zoom or a pan, and after new bars load. */
  onVisibleRange(cb: (r: VisibleRange) => void): () => void;

  /** Removes the crosshair and reports `null`, e.g. when focus leaves the chart or the bars change. */
  clearCrosshair(): void;
  /** Moves the crosshair by whole bars: a positive step goes later in time. */
  moveCrosshair(delta: number): void;
  /** A positive step zooms in. */
  zoom(step: number): void;
  scrollToEnd(): void;
  resize(): void;
  destroy(): void;
}
