// The price axis writes its tick labels along the same strip the last-price chip sits on (the chip, and the line under it that
// names the session). Where a tick falls under the chip the two print over each other, so that tick is left out. The ticks
// either side stay, and the chip itself names the price there.
import type { AxisCreateTicksCallback, Chart } from 'klinecharts';

/** How far above the price the chip reaches, with half a tick label, in px. */
export const CHIP_ABOVE = 15;
/** How far below the price the chip and its date line reach, with half a tick label, in px. */
export const CHIP_BELOW = 33;

/** The ticks callback for the price pane's axis: the library's own ticks, less any that the last-price chip would cover. */
export function ticksClearOfLastPrice(chart: Chart): AxisCreateTicksCallback {
  return ({ range, bounding, defaultTicks }) => {
    const list = chart.getDataList();
    const last = list[list.length - 1];
    if (last === undefined || !Number.isFinite(last.close) || range.range === 0) return defaultTicks;
    // `from` and `range` are in price on the price axis and on the percent axis alike (`realFrom` is the percent there), and
    // both are linear in price, so the chip sits where the last close does.
    const y = (1 - (last.close - range.from) / range.range) * bounding.height;
    return defaultTicks.filter((tick) => tick.coord < y - CHIP_ABOVE || tick.coord > y + CHIP_BELOW);
  };
}

/** Room kept above and below a fixed scale, in pixels before the pane is scaled to fit: one legend row fits above the top label. */
export const FIXED_SCALE_GAP = { top: 44, bottom: 10 };

/** The same labels whatever is on screen, for a scale that never changes (a score out of 9). */
export function fixedTicks(values: readonly number[]): AxisCreateTicksCallback {
  return ({ range, bounding, defaultTicks }) => {
    if (range.range === 0) return defaultTicks;
    return values.map((value) => ({ text: String(value), value, coord: (1 - (value - range.from) / range.range) * bounding.height }));
  };
}
