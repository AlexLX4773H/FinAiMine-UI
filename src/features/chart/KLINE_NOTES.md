# KLineChart notes (verified against the installed package)

Installed: `klinecharts` **10.1.1** (`node_modules/klinecharts/package.json`; `version()` returns `"10.1.1"`).

**Pinned exactly** (`"klinecharts": "10.1.1"`, no range): the adapter reaches into the library's chart store (see "Drawings") and its overlay internals, and the unit tests mock the library, so they cannot see those change. An upgrade must run `e2e/chart.spec.ts` (`npx playwright test chart`), which drives the real library, before it is merged.
Types: `node_modules/klinecharts/dist/index.d.ts`. Every call below was run in a real browser against that build, except where marked "read from source".

## Gate result: PASS

| Gate feature | Result | Evidence |
|---|---|---|
| Indicator in the price pane | yes | `createIndicator({ name: 'MA', calcParams: [20], paneId: 'candle_pane' }, true)` returned an id; `getIndicators()` lists it with `paneId: 'candle_pane'` |
| Indicator in its own pane | yes | `createIndicator({ name: 'RSI', calcParams: [14] })` with no `paneId` creates `indicator_pane_<id>` |
| Custom indicator via `registerIndicator` | yes | `registerIndicator({ name, figures, calc })`; `calc(dataList)` gets every bar, **including extra fields** (`delivery_pct` read back as `{ v: 55 }`) |
| Fibonacci overlay | yes | built-in `fibonacciLine` (`totalStep` 3, 2 points) |
| Parallel-channel overlay | yes | built-in `parallelStraightLine` (`totalStep` 4, 3 points); `priceChannelLine` is a variant |
| Overlay serialise and restore | yes | `getOverlays()` gives `{ name, points, extendData, styles, lock, visible, mode }`; `removeOverlay()` then `createOverlay({ name, points, ... })` recreates it with `currentStep: -1` (complete) |
| Percentage y-axis | yes | built-in y-axis template `percentage`: `overrideYAxis({ name: 'percentage', paneId: 'candle_pane' })`; back with `name: 'normal'`. Base is the **close of the first visible bar** (read from source) |

## Corrections to spec §9.1 and §9.2

- Built-in indicators (`getSupportedIndicators()`): `AVP AO BIAS BOLL BRAR BBI CCI CR DMA DMI EMV EMA MTM MA MACD OBV PVT PSY ROC RSI SMA KDJ SAR TRIX VOL VR WR`.
- **`SMA` is not a simple moving average.** It is a smoothed average (`calcParams` `[n, weight]`). The spec's "SMA (20)" is the built-in **`MA`** with `calcParams: [20]`.
- Spec name to built-in name: Bollinger `BOLL` [20, 2]; EMA `EMA` [20]; Parabolic SAR `SAR` [2, 2, 20]; RSI `RSI` [14]; MACD `MACD` [12, 26, 9]; Stochastic/KDJ `KDJ` [9, 3, 3]; CCI `CCI` [20]; ROC `ROC` [12]; Volume `VOL`; OBV `OBV` [30] (Task 15 offers FinAiMine's own `FINAI_VOL` and `FINAI_OBV` instead, so a missing volume is a break and never a zero: see "Volume, delivery and the indicators" below).
- Passing fewer `calcParams` than the default regenerates the figures (`RSI [14]` gives one line `rsi1`; `MA [20]` gives `ma1`). `SAR` draws circles, `VOL` is a bar figure with `series: 'volume'`.
- **ATR is not built in.** Custom (`registerIndicator`), as the spec allows.
- Built-in overlays (`getSupportedOverlays()`): `fibonacciLine horizontalRayLine horizontalSegment horizontalStraightLine parallelStraightLine priceChannelLine priceLine rayLine segment straightLine verticalRayLine verticalSegment verticalStraightLine simpleAnnotation simpleTag brush`.

| §9.2 tool | `DrawingTool` | Overlay | Points |
|---|---|---|---|
| Trend line | `trend` | `segment` | 2 |
| Ray | `ray` | `rayLine` | 2 |
| Extended line | `extended` | `straightLine` | 2 |
| Horizontal line | `hline` | `horizontalStraightLine` | 1 |
| Horizontal ray | `hray` | `horizontalRayLine` | 2 (`totalStep` 3: the second click gives the direction) |
| Vertical line | `vline` | `verticalStraightLine` | 1 |
| Parallel channel | `channel` | `parallelStraightLine` | 3 |
| Fibonacci retracement | `fib` | `fibonacciLine` | 2 |
| Rectangle | `rect` | **custom** (`registerOverlay`) | 2 |
| Text note | `text` | **custom** (`registerOverlay`) | 1 |
| Price range measure | `measure` | **custom** (`registerOverlay`) | 2 |

Rectangle, text note and measure are "custom", not gate failures. They are registered with `registerOverlay` (`overlays/`, see "Drawings (Task 16)" below). `createOverlay({ name })` with an unknown name returns `null` and logs a warning in development, so `registerDrawingOverlays()` must run before the first `startDrawing`.

## Exact calls

**Init and data (v10 has no `applyNewData`).**
```ts
import { init, dispose, registerIndicator, registerOverlay } from 'klinecharts';
const chart = init(container, { timezone: 'UTC', styles });   // Nullable<Chart>
chart.setSymbol({ ticker, pricePrecision: 2, volumePrecision: 0 });
chart.setPeriod({ type: 'day' | 'week' | 'month', span: 1 });
chart.setDataLoader({ getBars: ({ callback }) => callback(rows, false) });  // runs synchronously, type "init"
chart.resetData();            // re-runs getBars; so does setSymbol, setPeriod and setDataLoader
dispose(container);           // or dispose(chart)
```
Rows are `KLineData`: `{ timestamp, open, high, low, close, volume?, [key]: unknown }`. Extra keys survive in `chart.getDataList()` and reach `calc`. Dates are `yyyy-mm-dd` strings, so use `Date.UTC(y, m - 1, d)` for `timestamp` with `timezone: 'UTC'`; the axis then never shifts a day.
The "Welcome to klinecharts" console line is logged only when `process.env.NODE_ENV === 'development'` (the esm file reads `process` directly, so a Vite build must define it: Vite does).

**Styles.** `chart.setStyles(DeepPartial<Styles>)`, `chart.getStyles()`. Relevant paths: `candle.type` (`candle_solid | candle_stroke | candle_up_stroke | candle_down_stroke | ohlc | area`), `candle.bar`, `candle.priceMark.{show,high,low,last}`, `candle.tooltip.showRule`, `indicator.tooltip.showRule`, `grid`, `xAxis`/`yAxis` (`axisLine`, `tickLine`, `tickText`), `crosshair`, `overlay`, `separator`. Canvas cannot resolve `var(--x)`, so colours are read from tokens with `getComputedStyle` (see `theme.ts`).

**Hollow up, filled down.** `candle.type: 'candle_up_stroke'` draws up bars (`close > open`) as outlines and the rest solid. Colours come from `candle.bar`: an object with `upColor/downColor/noChangeColor`, `upBorderColor/...`, `upWickColor/...`, or a callback `(neighbors) => { color, borderColor, wickColor }`. The callback also receives our extra fields (`current.gap`).

**Indicators.**
```ts
chart.createIndicator({ name: 'MA', id, calcParams: [20], paneId: 'candle_pane' }, true); // price pane
chart.createIndicator({ name: 'RSI', id, calcParams: [14] });                              // new pane
chart.overrideIndicator({ id, calcParams: [30], visible: true, styles });                  // update
chart.removeIndicator({ id });                                                             // remove
chart.getIndicators({ id? paneId? name? });                                                // Indicator[]
chart.setPaneOptions({ id: paneId, height });                                              // pane height
```
`calc` is async: `indicator.result` is filled a tick after `createIndicator`/`resetData`.

**Custom indicator.**
```ts
registerIndicator({
  name: 'FINAI_X', shortName: 'X', series: 'normal' | 'price', precision: 1,
  figures: [{ key: 'v', title: 'X: ', type: 'bar' | 'line' | 'circle' }],
  calc: (list) => list.map((k) => ({ v: k.delivery_pct ?? null })),   // extra bar fields are available
});
```
Optional `draw({ ctx, bounding, xAxis, yAxis, chart, indicator })` for custom canvas drawing.

**Overlays (drawings).**
```ts
chart.createOverlay({ name: 'fibonacciLine', id?, points?: [{ timestamp, value }], lock, visible, mode, extendData, styles,
                      onDrawEnd, onPressedMoveEnd, onRemoved, onSelected, onDeselected });  // id | null
chart.getOverlays({ id? name? paneId? groupId? });      // Overlay[]
chart.overrideOverlay({ id, lock, visible, mode });      // mode: 'normal' | 'weak_magnet' | 'strong_magnet'
chart.removeOverlay({ id? });                            // no filter removes all
```
Calling `createOverlay({ name })` with no `points` starts interactive drawing; with all `points` it creates the finished drawing.
Serialise: `{ name, points, extendData, styles, lock, visible, mode }` from `getOverlays()`; functions on the overlay are not stored. Restore: `createOverlay(saved)`.

**Percentage axis.** `chart.overrideYAxis({ name: 'percentage', paneId: 'candle_pane' })`; `{ name: 'normal', ... }` restores it. Price-pane indicator values are positioned in price units, so a compare line must be drawn rebased to the first visible bar's close. The adapter does not use the built-in axis: see "Compare (Task 17)".

**Events.**
- Crosshair: `chart.subscribeAction('onCrosshairChange', cb)`; `cb` receives `{ x, y, paneId }` (no data index; `chart.convertFromPixel([{ x }], { paneId })` gives `dataIndex`). It fires only while the pointer is over a pane; **there is no "left the chart" call**, so listen to `mouseleave` on `chart.getDom()`. Dispatching a `mouseleave` there also clears the library's own crosshair, which is how the adapter's `clearCrosshair()` works. `executeAction('onCrosshairChange', ...)` only runs listeners and does not move the crosshair.
- Visible range: `subscribeAction('onVisibleRangeChange', cb)` gives `{ from, to, realFrom, realTo }` (data indexes), fired on every scroll tick, so the adapter debounces. `chart.getVisibleRange()` reads it directly. `to` is exclusive.
- Unsubscribe: `unsubscribeAction(type, cb)`.

**Programmatic crosshair (keyboard).** The public `Chart` has no `setCrosshair`. The event handler listens on the chart container, which is `chart.getDom()`, with coordinates relative to it. Dispatching `new MouseEvent('mouseenter', { clientX, clientY })` then `new MouseEvent('mousemove', { clientX, clientY })` on `chart.getDom()` moves the crosshair and fires `onCrosshairChange` (verified). The x pixel for a bar is `chart.convertToPixel({ dataIndex }, { paneId: 'candle_pane' }).x`.

**Zoom and scroll.** `zoomAtCoordinate(scale, coordinate?, animationMs?)` (scale 1.2 changed `bar` space 10 to 12), `zoomAtDataIndex`, `scrollByDistance(px, ms?)`, `scrollToRealTime(ms?)`, `scrollToDataIndex(i, ms?)`, `setBarSpace(px)` (limits 1 to 50), `setOffsetRightDistance(px)`, `getBarSpace()`. The library's own hotkeys (`Shift+ArrowLeft/Right` scroll, `Shift+=` / `Shift+NumpadAdd` zoom) are registered on **`document`**, so they work anywhere on the page and call `preventDefault`. The adapter turns them off with `init(..., { hotkey: { enabled: false } })` (`Options.hotkey`); the workspace handles arrows, `+`/`-`, Home and End itself, and only while the chart has focus. Shift with an arrow is left to the browser.
`chart.getDom()` is the chart container; the library sets its `tabIndex` to 1, so the adapter resets it to -1 and the React wrapper owns the single tab stop.

## Nulls (the documented workaround)

`KLineData` wants numbers. A `null` close cannot be passed, and `NaN` would poison the y-range (`Math.min/max`). Line/area (`candle.type: 'area'`) skips non-numbers but **joins the neighbours**, which is interpolation. So:

1. A bar with a null close (or any null O/H/L) is loaded **flat-filled** with the previous valid close (the next valid close if it leads) and flagged `gap: true`, so the y-range stays sane.
2. The `candle.bar` callback returns `transparent` colours for `gap` bars, so candles show a blank slot.
3. Line and area types are drawn by our own price-pane indicator `FINAI_CLOSE`, whose `calc` returns `null` for gap bars. Indicator lines only connect two adjacent valid values (read from source, and seen on screen: two missing sessions leave a break in the line and in the area fill), so a null is a real break. The built-in `area` type is not used.
4. The crosshair readout is built from our own `Bar` data, never from the flat-filled values.
5. If the last bar is a gap, the chip still shows the held close, and its date line carries that close's date (`Row.closeTimestamp`), never the empty session's.

### Volume, delivery and the indicators (Task 15)

`buildRows` hands the library `volume: b.volume ?? 0` (it wants a number) and keeps the real one as `volumeValue`. The row also carries `delivery_pct`, `delivery_spike`, `avg_sentiment` and `news_count`. The Nifty is not on the row: it reaches the `vs Nifty` indicator through its `extendData` (see below), so that its arrival never reloads the data.

- **FinAiMine's own indicators** (`indicators/finaimine.ts`, registered once, names `FINAI_*`) read `gap`, `closeValue` and `volumeValue`, and return `null` for a session with nothing to show. A `null` figure is skipped by the library's drawing, so a line breaks and a bar is not drawn. Volume and OBV are among them (`FINAI_VOL`, `FINAI_OBV`): the built-in `VOL` draws a null volume as a zero-height bar and averages it in as 0, and the built-in `OBV` adds 0 for it. Our OBV leaves a break at a session with no volume and carries the running total on from where it was; it adds nothing because nothing is known, not because the volume was zero.
- **Built-in indicators** (`MA`, `RSI`, `MACD`, ... every kind in "More") read the flat-filled bar: across a gap they use the held close, so they bridge it (no break), and the ones that read volume (`PVT`, `VR`, `CR`, `EMV`) see 0 for a session with no volume. The library offers no way to change that short of re-implementing them. The legend never shows those carried figures: a session with no prices has every indicator's value as a dash.
- `AVP` (average price) is not offered. It divides turnover by volume; the warehouse has no turnover and the library draws it at 0. `ROC` is offered with its library default `[12, 6]`: with one parameter its second line has no value.
- Only a figure's own keys count towards a pane's y-range. The spike indicator has one figure (`spike`, the session's low, so the marker hangs below the candle); `delivery` and `average` are extra keys on the result that only the legend reads. Putting them in `figures` would stretch the price axis down to 0..100.
- A FinAiMine indicator is painted from its `extendData` (`FinaiStyle`: the saved colour and width, and the token colours the adapter read), through each figure's `styles` callback. The built-ins take `styles.lines` as before. Changing either never recalculates and never calls `resetData`, so the zoom stays.
- The legend values come from `indicator.result[index]` (the library's own calculation), read a turn after it has had a chance to calculate (`settleLayout`), and on every crosshair move. Pane positions come from `getSize(paneId, 'root')`; `onPaneDrag` reports a drag.
- A custom `draw` returning `true` replaces the library's drawing for that indicator (the spike diamonds); returning `false` adds to it (the close-line area).
- **The chart is given all of the history; the range is a window onto it.** `setBars` takes every bar (at the chosen bar size), so every indicator is calculated with its full warm-up: an SMA 50 on 1M is drawn from the left edge. `setRange(from)` only fits the bars from that date on (`windowSize()` counts them from the latest) to the plot and scrolls to the latest. It never calls `resetData`, so a range change keeps the data and the indicators' results. Bars before the window are there to scroll back to. The fitted flag and the refit after a resize fit the window, not the whole history. A legend says "needs N sessions" only when the whole history is shorter than the indicator needs.
- `setBars` re-fits, which drops the user's zoom, so the workspace sends bars only when the figures changed (`sameBars`): never for a range, an indicator or the Nifty.
- **`vs Nifty`** is the close over the Nifty close of the same date, rebased to 100 at the first session of the window that has both (`extendData.anchor`, the window's first date as a timestamp). The anchor is re-passed with `overrideIndicator` in `setRange`; the line is recalculated in place, but only because `FINAI_VS_NIFTY` registers a `shouldUpdate` (`versusNiftyShouldUpdate`) that asks for it when the anchor or `extendData.niftyVersion` changes: the library's default looks at `calcParams`, `figures` and `calc` and never at `extendData`, so without it the new anchor only redraws the old figures (the legend said 9 Sep, the line was still based on 9 Nov); sessions before the window are on the same scale, so they read above or below 100. The Nifty (`extendData.nifty`, closes by session timestamp) is passed the same way by `setNifty`, so the index arriving or being fetched again recalculates only that line and never touches the view. `overrideIndicator` merges `extendData` into the old one key by key, so a session the new closes leave out is sent as `null` or its old close would stay. A session the index has no close for is absent (or `null`), so the line breaks there. The legend says "Rebased to 100 at {d MMM yyyy}", and a dashed reference line is drawn at 100.
- **The fitted range starts at the left edge when it can.** `fitLayout(width, count, loaded)` uses whole pixels unless they would leave more than 2% of the width blank. At the 48px cap, earlier loaded bars fill spare room first. Once all the history is visible, the gap goes on the right and shrinks as live bars arrive. The library rounds `getVisibleRange().from` outward, so a fitted view reports the chosen dates when the first bar of the range sits at the left edge. When earlier bars show, the narrowest spacing hides bars, or the user zooms or pans, it reports the library's visible range.
- A change that makes the library lay its panes out again (`createIndicator`, `overrideIndicator`, `removeIndicator`, `setPaneOptions`) goes through `changeLayout`: it notes whether the view was fitted, ignores the zoom or scroll the library reports while it lays out (`fitBefore`), and fits again once the layout has settled, because a new pane can change the plot's width (the axis is as wide as its widest label). A view the user zoomed or panned is left alone.
- A drag on a pane edge is reported by `onPaneDrag` on every move; the adapter keeps the last height and reports it once, when the pointer is released (a capture-phase `pointerup`/`mouseup`/`touchend` on the document). One drag is one undo step. A new pane is 100 px high (`DEFAULT_PANE_HEIGHT`, the library's own default), which `setPaneHeight(id, null)` gives back.
- Warm-ups in the catalog are the number of bars until every line has a value, read from the library's own calculation (the index of the first value, plus one): EMA `period`; RSI `period + 1`; MACD `max(fast, slow) + signal - 1`; ATR (ours) `period`; TRIX `3 * period + average - 3`; DMI `2 * period + smoothing - 2`. Delivery %'s own figure shows from the first session; only its 20-day average waits (`figureWarmup`).

## Last-price label

The label is the library's axis chip (`candle.priceMark.last.text`), whose width follows the y-axis. It can show one text line plus stacked `extendTexts` lines, filled by `setFormatter({ formatExtendText })`. So the chip reads the price on top and `9 Dec` below. A single-line `₹1,285.13 · 9 Dec` does not fit in the axis. `theme.ts` exports `lastPriceLabel(price, date)` for the same text elsewhere (live region, legend).

## Other things the screen showed

- **A scale that never changes** (`fixedTicks` in the catalogue: Piotroski, Magic Formula) gets `overrideYAxis({ paneId, gap, createTicks })` right after `createIndicator`, once the library has given it a pane. A `gap` of 1 or more is pixels, added to the range before it is scaled to the pane, so it takes a little less room than it says.
- Library defaults that are not on our palette and had to be restyled: overlay text labels (the Fibonacci levels) are blue boxes (`styles.overlay.text`), indicator lines are black unless `indicator.lines` or the indicator's own `styles.lines` carries a colour, and indicator `precision` is 4 (RSI axis read `64.0000`), so the adapter passes `precision: 2`.
- An indicator's own `styles.lines` array replaces the chart-level one, so a per-indicator style must carry a colour for every line.
- Candle outlines are crisp only on whole-pixel bar spaces, so the adapter floors the fitted `setBarSpace`. Limits: 1 to 50 by default; the adapter lowers the minimum to 0.4 so five years of daily bars can fit.
- Hidden candles (line and area types) still count toward the y-range, so the scale is a little looser than the line.
- Built-in tooltips (`candle.tooltip.showRule`, `indicator.tooltip.showRule`) are turned off: they print the flat-filled values of a gap bar. The workspace's HTML legend replaces them.
- Compare lines are drawn by a `draw` callback from the raw closes, against a percent axis the adapter owns: see "Compare (Task 17)".

## Drawings (Task 16)

All read from `node_modules/klinecharts/dist/index.esm.js` (10.1.1) and checked in the browser. The adapter side is `kline.drawings.ts`.

- **Anchoring.** An overlay is drawn by its point's `timestamp` (`timestampToDataIndex`: the nearest bar inside the data, day/week/month extrapolation past either end); `dataIndex` is only a fallback. So a drawing saved as `{ timestamp, value }` lands in the right place on a daily, weekly or monthly view, after a range change and after a reload with more history. `dataIndex` is never saved.
- **`setPeriod` is needed for extrapolation, and it calls `resetData`.** The library extrapolates beyond the last bar by the period's step, and the measure counts bars in the period's unit, so the adapter's `setBarSize` sets `chart.setPeriod({ type: 'day' | 'week' | 'month', span: 1 })`. It compares the period object by identity, so the three are constants, and each change reloads the data (it re-runs `getBars`).
- **`onRemoved` fires before the overlay is taken out of the store** (`removeOverlay`: callback, then `splice`). `getOverlays()` inside `onRemoved` still lists the drawing, so a "drawings changed" callback that reads the list there reads the old one. The adapter keeps a `removing` set (cleared in a microtask) and leaves those ids out of `getDrawings()`. Reading the list in the callback is covered by tests that record the list at the moment of the report.
- **A right click removes the overlay by default** (`_figureMouseRightClickEvent` calls `removeOverlay` unless `onRightClick` calls `preventDefault`). Drawings here are deleted with Del or the style bar, so every drawing has `onRightClick: ({ preventDefault }) => preventDefault?.()`.
- **`lock` blocks only dragging** (and `onPressedMoveStart`). A click still selects a locked overlay (`onSelected` is called) and a right click still removes it. The adapter's `onSelected` ignores a locked overlay, and `setDrawingsLocked(true)` lets go of the selection.
- **Hover reorders overlays** (a hovered one gets a higher z-level and moves in `getOverlays()`), so the order in the list is not the order they were made in. The adapter keeps its own counter (`order`) and saves in that order.
- **An overlay that has just been drawn is selected automatically** (`onSelected` fires after `onDrawEnd`).
- **Handles** are drawn only for a hovered or click-selected overlay, in `styles.point.color`; only a hovered handle uses `activeColor`. The selected drawing is gold by `overrideOverlay({ id, styles: { point } })` in `onSelected`, and put back to platinum in `onDeselected`. The point style is not saved with a drawing.
- **`overrideOverlay` with no `id` applies to every overlay** (`setDrawingsLocked`, `setDrawingsVisible`, `setMagnet` use it), and `styles` and `extendData` are deep-merged, so a patch keeps what it does not name.
- **`mode: 'weak_magnet'`** is the magnet: a point snaps to the nearest candle's price value (open, high, low or close) when close enough; `'normal'` does not snap.
- **`registerOverlay` template shape.** `{ name, totalStep, needDefaultPointFigure, needDefaultXAxisFigure, needDefaultYAxisFigure, createPointFigures({ chart, overlay, coordinates, bounding }) }`. `totalStep` is the number of points plus 1 (two clicks: 3; one click: 2). Figures are `{ type: 'rect', attrs: { x, y, width, height }, styles }` and `{ type: 'text', attrs: { x, y, text, align, baseline } }`; a figure's `styles` merge over `overlay.styles[type]`, over the chart default. `onDrawEnd` fires after the last point has been placed and the overlay is already finished and listed (`currentStep` is -1). `onPressedMoveEnd` fires on any mouse-up over a pressed overlay, even a plain click.
- A half-placed overlay is the library's progress overlay (kept outside its store's list, with `currentStep !== -1`), and `getOverlays()` still returns it, so the adapter's `finished()` filters on `currentStep === -1`.
- **The click selection lives in the chart store, and `onSelected` is only called when the clicked overlay differs from the one it holds** (`setClickOverlayInfo`: it compares the stored overlay id with the new one). Letting a selection go on our side (a lock, a hide) or refusing one (a click on a locked drawing) does not clear it there, so the same drawing could not be selected by a click again until another place was clicked. There is no public call to forget it. The adapter uses the store the chart `init` returns (`chart.getChartStore()`, not in the `Chart` type, guarded by a runtime check) and does what a click on empty plot does: `setClickOverlayInfo({ paneId, overlay: null, figureType: 'none', figureIndex: -1, figure: null }, noop, noop)`. The callbacks are no-ops because the adapter has already dealt with its own state (`forgetClick` in `kline.drawings.ts`). If a later version of the library renames these, the guard makes it a no-op and the symptom is the one above.
- A click that comes in the same millisecond as a hide or show (a script, not a hand) can miss: the library hit-tests the figures of the last painted frame, and `overrideOverlay` repaints on the next one.

## Compare (Task 17)

Read from `node_modules/klinecharts/dist/index.esm.js` (10.1.1) and checked in the browser. The adapter side is `kline.compare.ts`; the maths is pure, in `compare.ts`.

- **The built-in `percentage` axis bases on `dataList[getVisibleRange().from].close`**, and `from` is the library's: `round(to - visibleBarCount) - 1`, so it runs a bar or more past the left edge (with the fitted window, up to a few bars into the history). The legend would say one date and the left edge show another. The adapter registers its own axis instead (`registerYAxis`, name `finai_percentage`, `overrideYAxis({ name, paneId })` takes any registered name).
- **One base for the axis and the lines.** `compareFrame(chart)` is the single definition: the first bar from `from` whose centre (`chart.convertToPixel({ dataIndex }, { paneId }).x`, store-only arithmetic) is at or right of the plot's left edge, and that bar's close (`getDataList()[i].close`, the flat-filled one the library uses). The axis' `createRange` and the lines' `draw` both call it in the same frame, from the same chart state, and the legend's readouts call it too, so the three can never read different bars. A fitted window's first bar centres at half a bar space, the one before it at minus half, so the base is exactly the first candle on screen; after a pan or a zoom it moves with the left edge.
- **Axis template.** `registerYAxis({ name, minSpan, displayValueToText, valueToRealValue, realValueToValue, createRange })`. `createRange({ chart, paneId, defaultRange })` gets `defaultRange` in price units (the candles' high and low and the price-pane indicators' figures from `realFrom` to `realTo`) and returns an `AxisRange` whose `real*` and `display*` are percent and `from`/`to`/`range` stay price. `valueToRealValue` and `realValueToValue` must be the linear map between the two (copied from the built-in). `displayValueToText` is what the axis ticks, the crosshair label and the last-price chip all print, so `pct()` (signed, U+2212) is used there.
- **A compare line is a price-pane indicator that only draws.** `FINAI_COMPARE` has `figures: []`, a `calc` of empty objects and `shouldUpdate: () => ({ calc: false, draw: true })`; `draw` returns `true`. Its lines are at `base * (1 + pct / 100)` in price units, which the linear axis reads back as `pct`. An indicator's results are calculated a turn after the view moves, so figures could never follow a pan: drawing from the raw closes at draw time is what keeps them on the axis. The default `shouldUpdate` already asks for a redraw when `extendData` is a new object (`prev.extendData !== current.extendData`), but it never recalculates for it.
- **The y-range ignores a line that is only drawn.** The library's range comes from the candles and from indicator figure results, so the axis' `createRange` adds the compare lines' prices (from `frame.from` to `frame.to`, the same bars the library scans) to `defaultRange`, or a Nifty line that moves more than the stock would leave the pane.
- **`extendData` merges key by key** (a `null` replaces, an object merges). The lines are `{ [id]: { color, dashed, closes: { [timestamp]: close | null } } | null }`: a series taken off is sent as `null`, and a timestamp the new closes leave out is sent as `null`, as the Nifty's are. Plain objects only: a `Map` clones empty.
- **Matching a series to the bars.** A series comes at any resolution, so `alignToBars` gives each bar the last point inside its own span (after the bar before it, up to its date), and no point means `null`. Weekly and monthly bars, and a fund's NAV on a day the stock did not trade, line up; a gap is never filled from a neighbour.
- **Each line starts at 0 at its own reference**: its first close from the first visible bar on. A series with no close on screen has no line and says so in the legend (`inRange: false`), where a missing session says nothing is known for that day.
- **Creating the indicator**: `createIndicator({ name, id, paneId: 'candle_pane', extendData }, true)` once at start, after the close line, so the lines are drawn over it. `overrideIndicator` with a new `extendData` repaints; the percent axis is switched with `overrideYAxis` in the same change (`changeLayout`, since the axis text is a different width and a fitted view must be fitted again).
- **Unchanged by compare:** `setBars`, `resetData`, `setBarSpace` and the scroll position are never called for a compare change, so the zoom stays.
- **Which bar the legend reads.** With a crosshair, the bar under it. Without one, the last bar of the range (`rows.length - 1`), the same bar the OHLC row shows, read against the base on screen; it can be off screen to the right after a pan. The readout carries its `date` and the legend prints it.
- **A readout belongs to the series it was read for.** The engine reads synchronously inside `setCompare`, but React renders with new data once before the effect runs; the workspace stamps each readout with the series last sent and shows "Loading" for any series the stamp does not match, so a "no data" read before a series' closes arrived never flashes.

## Formulas (Task 18)

The maths is `src/features/formula/` (Task 13); the chart side is `formula/registerFormula.ts` and the adapter's `previewFormula`.

- **Two indicators, not one per formula.** `FINAI_FORMULA` (a line) and `FINAI_FORMULA_HIST` (bars) are registered once; each formula is an instance of one of them, and its expression, colour, width and the Nifty travel in `extendData` (`FormulaStyle`). `registerIndicator` replaces a template for new instances only, so a registration per expression would leave the ones already on the chart on the old calculation. The layout holds the whole formula (`IndicatorConfig.formula: { expr, style }`, kind `formula:<name>`), so a formula applied once survives a reload and one saved long ago does not depend on the saved list.
- **`shouldUpdate` is needed again** (`formulaShouldUpdate`): the default never looks at `extendData`, so a new expression or new Nifty closes would only redraw the old figures. It asks for a recalculation when `expr` or `niftyVersion` changes, and only a redraw for a colour or width.
- **The calculation is over all of the history, then the library slices it** (same as every FinAiMine indicator). A session with `gap` is missing in open, high, low, close, volume and delivery % (the open, high and low a gap row holds are held values, not figures); the Nifty is by session timestamp and does not depend on the stock's gap. Whatever `evaluate` returns that is not a finite number, and a formula that does not compile, is `null`: a break in the line and no bar, never a zero. `calc` never throws (the chart must go on); the legend compiles the expression itself and prints the message.
- **The Nifty comes from the same path as `vs Nifty`**: `setNifty` stores plain-object closes and a counter, and `refreshNiftyLines` now overrides every formula as well, preview included, without touching the data or the view.
- **The preview is an indicator with the id `finai_formula_preview` that is not in `added`**: no legend, no readout, no pane box, and nothing in the layout, so no step in the history. The same pane and drawing is changed in place (`overrideIndicator`); a different pane or style is removed and made again. `previewFormula(null)` after `destroy()` does nothing.
- **A new pane is the default** (`plotIn: 'own'`); `price` stacks it on the candle pane (`createIndicator(..., true)` with `paneId`). Both go through `changeLayout`, so a fitted view is fitted again once the pane's axis width is known.
- **The suggestion list is a Radix popover that never takes focus** (`onOpenAutoFocus` prevented, `role="presentation"` in place of its default `dialog`), anchored to the editor and portalled into the workspace root, so it works in fullscreen. Radix listens for Esc on the document in the capture phase and prevents the default when it closes the list, which is how the panel's own Esc handler knows to leave the panel open that time.
- **The preview has a pane box and readouts, still not a layout entry.** `paneBoxes` and `readIndicators` include `finai_formula_preview` while one is drawn (an own-pane preview has a box, a price-pane one only readouts), so the workspace can put a legend row on it from its own state. `endDrag` and `settledHeights` skip it: dragging its separator is never a saved height.
- **The candle pane keeps a floor (`keepPriceRoom`).** The library lays out indicator panes first and gives the candle pane what is left, so a short chart (a phone, the editor open) leaves it a few pixels. On every settle the panes that asked for too much (the 100px they start with, a saved height or a dragged one, kept in `wanted`) are squeezed in proportion, never below 56px, so the candle pane has 200px (half the chart when it is shorter). A pane is only given back what it asked for if it was squeezed (`squeezed`, a set of pane ids). A dragged height becomes that pane's ask and is kept while the chart holds it with the floor; the floor wins over it on the next layout when it cannot, and the ask comes back with room. Any height set from outside the squeeze (a drag, the undo or redo of one through `setPaneHeight`) is followed by a settle that looks again at the panes as they are, so there is no cached target to match by mistake. The squeeze asks at most three rounds in a row (`squeezeRounds`, reset by any other layout change), so a pane the library will not make that tall is not asked for ever.

## The stock page around the chart (Task 20)

- **View as table** is the workspace's `renderTable` prop and an item in the toolbar's overflow menu. It is local state, not the layout: no save, no undo step. The chart stays mounted under the table (hidden, not resized), so its zoom is untouched; the arrows and drawing shortcuts are off while the table is up. The table lists the bars between the last `onVisibleRange` and, before the chart has reported, the chosen range.
- **The keyboard announcement is throttled** (`ANNOUNCE_EVERY_MS`, 400 ms): the first move is said at once, the rest of a held key as one, the latest bar.
- **`onVisibleRange` feeds the dock's VS NIFTY 50 card**, which measures the sessions between those two dates and prints them, so the figure is honest when the chart is zoomed or panned. While the chart has not reported, the card is a skeleton.

## The fund page around the chart (Task 21)

- **A NAV is a close and nothing else.** `setSeriesKind('nav')` (before `setBars`) makes close-only bars drawable (`buildRows(bars, closeOnly)`) and sets the price precision to 4 (`setSymbol` and the close indicator's precision). `setSeriesKind('price')` puts back 2. Re-sending the same kind is a no-op.
- **The measure reads the chart's precision.** `overlays/measure.ts` passes `chart.getSymbol().pricePrecision` to `measureReadout`, so a measure on a NAV reads `Δ₹ +0.0432`, not `+0.04`. The percent is always 2 dp.
- **A fund's drawings are saved under `drawings:FUND-<code>`** (`fundDrawingsOwner`), not the bare code: a stock symbol can be all digits, and no stock symbol starts with `FUND-`. A fund's layout is `perSymbol['fund:<code>']` (`fundLayoutKey`).
