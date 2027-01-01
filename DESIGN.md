---
name: FinAiMine Platform
description: A dark research desk for the Nifty 50 where gold is the security, silver is the market, and every figure is dated.
colors:
  bg: "#0b0b0c"
  surface: "#141416"
  surface-2: "#1c1d20"
  border: "#2c2e33"
  border-control: "#6a6e75"
  platinum: "#e5e4e2"
  silver: "#c0c0c0"
  silver-dim: "#8a8d91"
  gold: "#d4af37"
  gold-bright: "#f1d27a"
  gold-deep: "#a8862b"
  up: "#6fbf73"
  down: "#e0605e"
  steel: "#689bd8"
  bronze: "#a07020"
  orchid: "#b27cc8"
  teal: "#19966e"
typography:
  display:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Ubuntu, sans-serif"
    fontSize: "32px"
    fontWeight: 600
    lineHeight: "40px"
  headline:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Ubuntu, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: "32px"
  title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Ubuntu, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: "28px"
  title-sm:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Ubuntu, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: "24px"
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Ubuntu, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
  body-strong:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Ubuntu, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: "20px"
  small:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Ubuntu, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: "16px"
  label:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Ubuntu, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: "16px"
    letterSpacing: "0.12em"
  wordmark:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Ubuntu, sans-serif"
    fontSize: "14px"
    fontWeight: 700
    lineHeight: "20px"
    letterSpacing: "0.14em"
  formula:
    fontFamily: "ui-monospace, 'Cascadia Code', 'JetBrains Mono', Consolas, monospace"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
rounded:
  input: "6px"
  btn: "8px"
  panel: "10px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "7": "32px"
  "8": "48px"
components:
  button-primary:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.bg}"
    typography: "{typography.small}"
    rounded: "{rounded.btn}"
    height: "32px"
    padding: "0 12px"
  button-primary-hover:
    backgroundColor: "{colors.gold-bright}"
    textColor: "{colors.bg}"
  button-tool:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.platinum}"
    typography: "{typography.small}"
    rounded: "{rounded.btn}"
    height: "32px"
    padding: "0 12px"
  button-tool-hover:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.platinum}"
  button-icon:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.silver}"
    rounded: "{rounded.btn}"
    size: "32px"
  segmented-item-on:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.gold-bright}"
    typography: "{typography.small}"
    rounded: "{rounded.input}"
    height: "24px"
  chip-on:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.gold-bright}"
    typography: "{typography.small}"
    rounded: "{rounded.input}"
    height: "28px"
    padding: "0 12px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.platinum}"
    rounded: "{rounded.panel}"
    padding: "16px"
  panel-title:
    textColor: "{colors.silver-dim}"
    typography: "{typography.label}"
  nav-item:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.silver}"
    typography: "{typography.body-strong}"
    height: "40px"
    padding: "0 16px"
  nav-item-active:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.platinum}"
  table-header:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.silver-dim}"
    typography: "{typography.small}"
    padding: "8px 12px"
  table-cell:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.platinum}"
    typography: "{typography.body}"
    padding: "8px 12px"
  menu:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.platinum}"
    rounded: "{rounded.panel}"
    padding: "4px"
  notice-ribbon:
    backgroundColor: "{colors.gold-deep}"
    textColor: "{colors.bg}"
    typography: "{typography.small}"
    height: "24px"
---

# Design System: FinAiMine Platform

## Overview

**Creative North Star: "The Evening Research Desk"**

A near-black desk, lit by two metals. The reader has come after the NSE close, in low light, to see what the market did and how one stock did against it. Surfaces are graphite and nearly flat, text is platinum, and nothing glows. Dense by default: tables, a chart that fills the height, a dock of facts on the right. The system extends the FinAiMine Data workspace's Black, Gold and Silver, so the two apps read as one product.

Two metals carry two meanings, and nothing else may borrow them. **Gold is the security**: the stock's own line, the thing selected, the one primary action. **Silver is the market**: the Nifty 50, reference lines, the "vs Nifty" figures. A sparkline, a card and a chart all draw the pair the same way, a 1.5px gold line over a 1px silver one. Up and down are muted green and red, and they appear only on change figures, candles, sentiment and the Nifty map. Colour never works alone: every up/down has a sign, a glyph or a texture beside it.

The system refuses the category look of a neon "AI trading terminal": no glass, no glows, no gradient text, no purple-cyan, no confidence badge. Depth comes from surface tone and a 1px rule. Motion is a 150ms state change and nothing else, because the data is end-of-day and has nothing to animate.

**Key Characteristics:**
- Near-black ground, graphite panels, platinum text, silver hairlines.
- Gold is the security, the selection and the primary action; silver is the market.
- Up and down always carry a second cue: a signed figure with a glyph, and a hatch on every down fill.
- Tabular figures everywhere; money in rupees with Indian grouping; every number is dated.
- One system-UI family, weights 400 to 600; the wordmark is the only 700.
- Flat at rest; one shadow, for overlays.
- Dense by default, with explanations a dotted underline away.

## Colors

A restrained palette with jobs: graphite neutrals, two metals that each mean one thing, and a pair of muted market colours kept for change.

### Primary
- **Dealer's Gold** (`gold`, #d4af37): the security in focus. The stock's own line (1.5px), the selected range and bar size (a 1px outline), the active nav edge (3px), the delivery-spike and logo diamond in the wordmark, selected drawing handles, text selection, and the one filled primary action ("+ Indicators", with `bg` text at 9.4:1).
- **Bright Gold** (`gold-bright`, #f1d27a): the focus ring on every control (2px, 2px offset), the text of a selected option, and the hover of the primary fill.
- **Deep Gold** (`gold-deep`, #a8862b): notices only. The sample-data ribbon, a stale or unknown freshness pill (a ring, not a dot), and a panel error's border. Never a brand accent.

### Secondary
- **Silver** (`silver`, #c0c0c0): the market. The Nifty line (1px), vs-Nifty figures, the crosshair and reference lines, secondary text and unselected controls. Also the spike marker's diamond.
- **Platinum** (`platinum`, #e5e4e2): primary text, figures, drawings at rest.

### Tertiary
- **Muted Green** (`up`, #6fbf73): gains, up candles (hollow, green outline), the bullish label, the up arm of the map and the stacked bar.
- **Muted Red** (`down`, #e0605e): losses, down candles (filled), the bearish label, errors, the down arm. Always hatched where it is a fill.
- **Series set** (assigned in this order, cycled, for user indicators, compare lines and formulas): **Steel** (`steel`, #689bd8), **Bronze** (`bronze`, #a07020), **Orchid** (`orchid`, #b27cc8), **Teal** (`teal`, #19966e).

### Neutral
- **Ink Black** (`bg`, #0b0b0c): the page ground, the top bar, the text on gold and on the brightest map tiles.
- **Graphite** (`surface`, #141416): sidebar, dock, panels, tables.
- **Raised Graphite** (`surface-2`, #1c1d20): hover, selected rows, menus, price-label plates, input fill.
- **Hairline** (`border`, #2c2e33): dividers, table rules, the chart grid. Decorative only (1.45:1).
- **Control Edge** (`border-control`, #6a6e75): the outline of every input, chip and toggle (3:1 for WCAG 1.4.11).
- **Quiet Silver** (`silver-dim`, #8a8d91): muted text, axis labels, section labels, the "missing" dash, unchanged figures.

### Named Rules
**The Two Metals Rule.** Gold is the security, the selection and the primary action; silver is the market and reference. If something is gold it is one of those three things, and if a line is silver it is the Nifty or a reference. A stock and the market drawn in the same colour is a defect.

**The Second Cue Rule.** Up and down differ by more than hue (only 7.5 apart in OKLab x100 for deuteranopia). A signed figure with a ▲ or ▼ is the first cue, and every down fill adds a 135-degree hatch (`--hatch` over a light-text fill, `--hatch-dark` over a dark-text one). Under forced colours the fills and hatch drop out, and tone is told by outline instead: solid for up, dashed for down, dotted or thin grey for unchanged.

**The Series Distance Rule.** A series colour is never gold, silver, up or down, and stays at least 12 OKLab x100 from both `up` and `down`, so a user's line never reads as gains or losses. `catalog.test.ts` enforces it. Bronze (3.9:1 on `surface-2`) is for lines, not text; a series colour used as text is lightened 15% toward platinum.

**The Rare Metal Rule.** Gold-deep is for notices and nothing else; bright gold is for focus and selected text. The brand gold is not used as a fill beyond the one primary action.

## Typography

**Display Font:** the system UI stack (`system-ui, -apple-system, 'Segoe UI', Roboto, Ubuntu, sans-serif`)
**Body Font:** the same stack
**Label/Mono Font:** the same stack for labels; `ui-monospace, 'Cascadia Code', 'JetBrains Mono', Consolas, monospace` in the formula editor only

**Character:** One family, no webfonts. The hierarchy comes from size, weight 400 to 600, and tracked uppercase labels. Figures are always tabular so columns of prices and changes line up.

### Hierarchy
- **Display** (600, 32px, 40px line): the price on the stock and fund page, and nothing else.
- **Headline** (600, 24px, 32px): headline figures in a panel, such as the Nifty level and the excess return.
- **Title** (600, 20px, 28px): page titles and the stock symbol.
- **Title-sm** (600, 16px, 24px): sub-figures in a header.
- **Body** (400, 14px, 20px): table cells, controls, prose. The 14px base is fixed; there is no fluid type.
- **Body-strong** (500, 14px, 20px): nav items, headlines in news, key figures.
- **Small** (500, 12px, 16px): table headers, legends, chips, the segmented control.
- **Label** (500, 11px, 16px, 0.12em tracking, uppercase): the section label, see the rule below. Also axis text at 11px.
- **Wordmark** (700, 14px, 0.14em tracking): `◆ FINAIMINE`, the only bold in the product.

### Named Rules
**The Label Is The Heading Rule.** A tracked uppercase section label is the panel's own heading (a real heading element, in `silver-dim`), as in MARKETS' NIFTY 50, BREADTH and MOVERS, and the stock dock's SESSION and TECHNICALS. It names its panel; it is never a small line floating above some other heading.

**The Tabular Rule.** Every figure, table and axis is `tabular-nums`. A figure that does not align in a column is a defect.

**The Dated Figure Rule.** A figure carries its as-of date or session ("Close of Wed 9 Dec 2026", "9 Dec"). A missing figure is an em dash in `silver-dim` with a reason in its tooltip, never a zero.

**The Explain On Demand Rule.** A term that can be explained is underlined with a dotted line, three pixels off the baseline. It opens an explanation; it is not styled as a link.

## Layout

A three-column shell under a 48px top bar: a left sidebar (220px expanded by default, adjustable from 180 to 400px, or a 56px icon rail when collapsed), the page (always keeping at least 480px), and a right watchlist dock (320px open by default, adjustable from 280 to 640px, or a 36px strip when collapsed). Full-height vertical resize borders sit on the expanded sidebar and open dock as 8px hit areas (the dock's stays inside the dock so it never covers the page scrollbar), revealing a 2px `gold` line on hover, focus and drag; double-clicking or pressing `Enter` returns a side to its standard width, and **Reset widths** in the top bar resets both in one save (icon-only under 1200px, hidden on mobile). The columns animate between their widths when collapsing or expanding (transitions turn off while dragging); labels inside use the chosen open width via CSS variables, so nothing reflows mid-animation. Four width bands set the shell: wide (1440px and up, sidebar expanded, dock open), desktop (1200 to 1439px, icon rail), compact (960 to 1199px, rail, and the dock a 320px modal drawer over a 36px strip) and mobile (under 960px, no sidebar, the watchlist its own page, and a seven-cell bottom bar, 56px, the active cell marked by a gold edge). A 24px gold-deep ribbon sits under the top bar when the data is sample data.

Spacing runs on a 4px base: 4, 8, 12, 16, 20, 24, 32, 48. Panels pad 16px; table cells pad 8px by 12px; the gap between controls is 8 to 12px. There is more space above a heading than below it. The page scrolls inside the shell, so the top bar and dock stay put.

The stock page is the focal surface: the header line (star, symbol, name, the 32px price, change, "vs Nifty" and the 52-week range), then the toolbar, then a column of drawing tools beside the chart filling the remaining height, with a delivery % pane under the price pane. The dock opens on Details with the gold-and-silver "vs Nifty 50" card at the top.

**The Toolbar Rule.** The chart toolbar is a container-query component: it sizes by the width of its own bar, not the window. It holds one row from 1200px. The stock ranges (`1D`, `2D`, `1W`, `2W`, `1M`, `2M`, `3M`, `6M`, `YTD`, `1Y`, `2Y`, `3Y`, `5Y`, `10Y`, `All`; funds omit `1D`/`2D`) use the shared `RangePicker`: a segmented strip when the bar has room (1280px on the stock bar, 960px on a fund's shorter bar) and a dropdown button otherwise, keeping unavailable ranges reachable by keyboard with their reason in both forms. On stock `1D`/`2D`/`1W` intraday views, bars are 5-minute (`1D`/`2D`) or 15-minute (`1W`) in IST with session-start dates and no overnight gaps; polling follows `next_refresh_at` (minimum 30 s, paused when hidden, 60 s error backoff) and updates trailing bars incrementally via `subscribeBar`. Weekly/monthly intervals, Compare, drawings, and daily-only indicators (delivery %, spikes, news sentiment) stay off with plain reasons while intraday is active. On daily views, weekly bars are off on `1W`/`2W` and monthly bars on `1W`/`2W`/`1M`, drawing daily bars while keeping the saved interval for longer ranges. The words on its buttons give way to icons in steps as the bar narrows: the chart-type and layout words at 1110px, Formula and Compare (the two that make the chart the user's own) at 840px, a fund's shorter bar at 820px. Under 970px the layout button and undo and redo move into the overflow menu, and under 440px (a phone) the bar is two rows that fill. Words that leave the screen stay in the page, clipped, so every button keeps its name.

**The Sparkline Rule.** A sparkline draws the Nifty line only at 96px wide or more. Narrower, it shows the security alone, since two lines in a small box read as a smudge.

Other breakpoints in the build are 959px (the Nifty map goes from 2:1 to a tall 4:7 shape), 767px (the command palette fills the screen), 599px and 359px (the top bar tightens so 320px never scrolls sideways).

## Elevation & Depth

Flat at rest. Surfaces separate by tone (`bg`, `surface`, `surface-2`) and a 1px `border`, never by shadow. The one shadow in the system belongs to overlays (menus, popovers, the command palette). The top bar's lower edge is a 1px silver hairline that fades to nothing at both ends (55% opacity), the same as the Data workspace. A table scrolls under its sticky column and header on opaque `surface`, with a soft edge-fade where more lies beyond.

### Shadow Vocabulary
- **Overlay** (`box-shadow: 0 8px 24px rgb(0 0 0 / 0.5)`): menus, popovers, the freshness popover, the command palette. Always with a 1px `border`.
- **Focus ring on a table row** (`inset 0 2px 0 0` and `inset 0 -2px 0 0` in `gold-bright`, plus side edges on first and last cell): not elevation, but a ring drawn on the row's cells so a sticky cell cannot paint over it. Under forced colours it becomes a 2px `Highlight` outline.

### Named Rules
**The Flat-At-Rest Rule.** Nothing lifts on hover and nothing carries a resting shadow. State shows as tone (`surface-2`), a gold outline or a colour shift of the text. No inner glows.

**The Motion Is State Rule.** Motion is 150ms on `cubic-bezier(0.2, 0, 0, 1)`, for state changes only: column collapse, menu enter (a fade), tab and hover colour. No page-load choreography, no tickers, no pulsing. `prefers-reduced-motion` turns it all off.

## Shapes

Quiet, slightly rounded rectangles. Panels are 10px, buttons and toolbar triggers 8px, inputs, chips, segmented items and small tags 6px. The 999px pill is only for the freshness status pill. Tiles on the Nifty map and the stacked bar's ends use 4 to 6px; the map's tiles are separated by 2px of surface. Outlines are 1px (selection and chips) or 2px (focus). A selected control is outlined in gold rather than filled. The one gold fill is the primary action.

The diamond is the brand's own path (`M32 9 L55 32 L32 55 L9 32 Z` in a 64px box), never a font glyph: gold in the wordmark, silver as a delivery-spike marker on the chart and in lists, because a spike marks the market's behaviour, not the security in focus. Icons are lucide line icons at 1.5 stroke, 18px in navigation and 16px in toolbars; drawing tools without one get custom SVGs drawn to the same stroke.

## Components

### Buttons
- **Shape:** 8px radius, 32px high, 12px side padding, 12px 500-weight text. Icon buttons are 32px square.
- **Primary** (`+ Indicators`): `gold` fill, `bg` text at 600 weight. It stays filled when open. One per toolbar.
- **Tool** (Formula, Compare, chart type, layouts): `border-control` 1px outline, `platinum` text, no fill. Hover and open set the fill to `surface-2`.
- **Hover / Focus:** `gold-bright` 2px ring with a 2px offset on everything (inset on clipped rows and cells). A pressed icon button takes a gold outline and `gold-bright` glyph.
- **Unavailable:** `silver-dim`, still focusable so a tooltip can give the reason.

### Chips and Segmented Controls
- **Style:** 28px chip or 24px segmented item, `border-control` outline, `silver` text, 12px 500.
- **State:** selected is `surface-2` fill, `gold-bright` text and a `gold` 1px outline. The segmented group is one 1px `border-control` frame with 2px of padding and gap. Disabled is `silver-dim`.

### Cards / Containers
- **Corner Style:** 10px.
- **Background:** `surface` on `bg`, 1px `border`.
- **Internal Padding:** 16px, with a 12px gap under the head.
- **Heading:** a tracked uppercase label in `silver-dim`, optionally with a trailing action, in a 28px-minimum row. Collapsible dashboard tiles place `Title | action | minimise arrow` in a three-column grid (`minmax(0, 1fr) auto 28px`) so the disclosure button stays pinned to the top right whether the tile is open, closed, or its action wraps on a phone. Inside the stock dock, sections are collapsible rows with the same label and a chevron.

### Inputs / Fields
- **Style:** `border-control` 1px outline, `surface` fill, 6px radius, 32px high.
- **Focus:** the gold-bright ring; caret in `gold-bright`.
- **Search:** a button-shaped field that opens the command palette (Ctrl K), with a hint chip at its end.

### Navigation
- **Sidebar:** 40px rows, `silver` 500-weight text, an icon at 18px. Hover goes to `surface-2`; the active row is `surface-2` with a 3px `gold` left edge and platinum text. Groups are headed by a tracked label (EXPLORE, ASK). Assistant is a link like the others. While an answer is being written in a chat that is not on screen it carries a `WORKING` chip (a 1px `border` outline, `silver-dim`, 11px 500, tracked), and in the rail its tooltip says "Assistant · working". The chip is a state, not decoration, and goes when the run ends.
- **Rail:** the icon alone, centred, with the same gold edge; groups are separated by a hairline.
- **Dock tabs:** Watchlist, Details, News and (on the Assistant page) Chats; the active tab is platinum with a gold underline.
- **Mobile:** a seven-cell bottom bar (My Portfolio, shortened to "Portfolio", second; Assistant last), whole down to 320px, 11px labels, the active cell with a gold top edge. While an answer is written elsewhere the Assistant cell carries a static `●` at its icon's corner in platinum (and its name says "Assistant · working"). The Assistant page's Chats list is a button in its header that opens the dock's drawer.

### Data Table
Dense, tabular, sorted from the header. Headers are 12px 500 `silver-dim` on `surface`, sticky, with a sort arrow whose box is 24px. Cells are 14px platinum with a 1px `border` rule, 8px by 12px padding. Figures are right-aligned. A column with a width caps its cells with an ellipsis (the full text is in the title); a clamped cell may wrap to a set number of lines. The first column can stay at the left edge, with a rule appearing once the table has scrolled. Rows that activate go to `surface-2` on hover. A change cell reads `▲ +1.84%` in `up` or `▼ −0.81%` in `down` (a true minus), with the glyph at 11px beside the figure; unchanged is `silver-dim` with no glyph.

### Company Logo
A square tile (18px in the Stocks table, 20 to 28px elsewhere, 4px radius) before a symbol. A logo sits on platinum, because many are drawn dark on nothing. Without one the tile is `surface-2` with one or two `silver` initials, drawn by the style sheet so they are never copied with the symbol. It is decoration: it always stands beside the name and is hidden from screen readers. Logos come from Wikimedia or confirmed company websites via FinAiMine-Data; the dashboard itself never guesses a logo.

### Portfolio Switcher and Upload
On My Portfolio, a Radix dropdown menu (`menuitemradio` semantics) appears as soon as one portfolio exists: each portfolio with its holdings count and the current one ticked, **All portfolios** when there are two or more, a separator, and **Add a portfolio**. Long names truncate with an ellipsis so the header stays usable at 360px. **Upload** always creates a new portfolio and starts with an empty **Portfolio name** field on the file-pick step (carried to the top of the review step, required on save); replacing stays under **Manage → Replace from a file**. The review step never prints the file's name. At the portfolio limit, both add actions are disabled with the reason shown.

### Predictions
The Predictions page (`/predictions`) is visible only when `canSeePredictions` is true; it provides a model picker ordered with active models (**Market-wide**, **Stock-specific**, **Sector peers**) first and historical models grouped separately, separate collapsible cards (**Real guesses**, **Tested on past prices**, **Guess history** and **Latest guesses**, each with its top-right minimise arrow saved per account and the card frames kept mounted while loading), ranks models only when at least 30 real guesses are counted, marks `6M`/`1Y` as `Experimental`, compares against always guessing "up" (never "no change"), shows direction with both text and glyph (`▲ Up` / `▼ Down`), adds a search field inside the **Latest guesses** header (matching symbol or company name, plus `BRK.B` for `BRK-B` on the US screen, across all guesses), and explains every non-counted guess reason in plain words. Markets, Portfolio and Stock Details display the default Market-wide model and explain that beating the baseline requires both better direction than always guessing up and lower error than zero. The drift caveat appears once on the page without hardcoded statistics, and every panel carries *Not financial advice.*

### Stock Fundamentals, Financial Performance & Shareholding
Inside the Stock Details dock (320px):
- **Fundamentals** uses a compact two-column grid showing Market cap, ROE, P/E ratio (TTM), EPS (TTM), P/B ratio, Dividend yield, Book value, Sector P/E, Debt to equity and Face value (with Profit margin, Revenue and Net income beneath when present). Missing values keep `—` with a plain reason (negative earnings for P/E, banks for debt to equity).
- **Financial performance** provides `Revenue`/`Profit` and `Quarterly`/`Yearly` switches over an honest zero-line bar chart: positive revenue uses `steel`, positive profit uses `up`, and losses hang below zero in hatched `down` (`--hatch`, dashed outline in forced colours). Period changes use plain wording (`Loss narrowed`, `Loss widened`, `Swung to loss`, `Turned profitable`) and crore units.
- **Shareholding** renders the latest five quarters (`Sep '25` … `Sep '26`) as accessible tabs with labelled horizontal bars (`Promoters` in `steel`, `Public` in `silver`, `DIIs` in `teal`, `FIIs` in `orchid`) on a 0–100% scale, signed percentage-point deltas, an expandable older-quarters table, and a plain note defining Public. Both sections close with `Source: NSE filings`.

### Funds Calculator
Two-column layout (inputs on the left, results on the right, stacking to one column below 960px) with a mode switch between **Past performance** and **Expected return**, plus **SIP** / **Lump sum**, yearly step-up and (in Past performance) an AMFI scheme combobox with keyboard navigation and focus hand-off to the Change button. Direct vs Regular appears in a compact tabular comparison over the exact shared NAV window when both plans have the same instalment count; NAV gaps over 7 days stop the calculation with a plain message naming the dates and a button to start after the gap. Field errors sit directly under each invalid input (`aria-invalid`, `aria-describedby`), withholding results and loading skeletons. Stamp duty (0.005% from 1 Jul 2020), XIRR/CAGR, NAV source (warehouse or AMFI via `mfapi.in`), local-only amounts and exclusions (exit loads, taxes, IDCW payouts) are stated plainly.

### Stacked Bar and Nifty Map (signature)
A stacked sentiment bar (28px, 2px gaps) and the Nifty map (a squarified treemap on a fixed 2:1 shape, 1px inset per tile) share one logic: `up` and `down` fills, a neutral `silver-dim` or `surface-2`, text in `bg` on a bright fill or platinum on a faint one (checked at 4.5:1), and a hatch on every down part. The map's colour is stepped, not continuous: `down` or `up` mixed into `surface-2` at four strengths, with range-specific thresholds (from ±3% at `1D` up to ±300% at `10Y`/`All`, and `YTD` picking the row nearest to elapsed time since 1 January), so no mid-tone leaves a label unreadable. Large changes drop decimals (`+1,234%`) so they still fit inside tiles. Both maps offer the shared `RangePicker` (`1D`, `2D`, then the 13 chart ranges; hidden on older servers without `returns_pct`) without changing tile size, order, links or the merged "others" tile. The merged "others" tile is outlined, because its grey matches a stock that did not move. The legend repeats the nine swatches with the hatch, ends and step thresholds for the chosen range. On Markets a segmented switch beside the range picker chooses the index (Nifty 50, Bank Nifty, SENSEX) and keeps the choice in the address as `?index=`; it shows only when the server sends more than one index. My Portfolio draws the same map with a holding's value as the size (noting once that it shows price change, not personal profit or loss), and its value chart follows the two metals: the holdings in gold, the Nifty 50 from the same start in silver.

### vs Nifty Card (signature)
The signature move at card size: a 88px plot with the stock in gold 1.5px over the Nifty in silver 1px, both rebased to the same start, a dotted zero line, and a silver cursor that reads the session under the pointer. Below it a key (gold swatch with the stock's figure, silver swatch with the Nifty's), then the excess return at 24px 600 in points ("−10.57 pts vs Nifty 50") and the period it covers.

### Section Rows (Details)
Label and value on one line, label `silver`, value platinum, tabular and right-aligned, with a dotted-underlined label where the term explains itself. A delivery spike appends the silver diamond. Prose notes are `silver` 12px, advice is `silver-dim`.

### News Item
A meta line in `silver-dim` 11px (source, time in IST), the sentiment label at the far end of the line (`up` for bullish, `down` for bearish, `silver` otherwise), the headline in 14px 500 platinum with `text-wrap: pretty`, a `silver` 12px snippet no wider than 68ch, and ticker chips (24px, `border-control`). Rows rule with a 1px `border`.

### Steps (Assistant)
What the assistant is doing, as an ordered list that grows: one row for each thing it waits on or reads, 14px `silver`, the row it is on in platinum. A 16px mark leads each row, set in text and never a drawn shape: `●` while it runs, `✓` when it is done, `✕` (in `down`) when it failed. The mark changes with the state and nothing about it moves. The row it is on ends with its running time in `silver-dim` (`· 12 s`), and a finished tool step ends with the table it read and its date. When the answer is over the list folds to one line, `Used 2 tools · 41 s`, a disclosure with a 14px chevron that turns 90° in 150ms, and opens to the same rows. There is no spinner, no pulsing dot and no progress bar; that the page is alive is the running time and the words. The streamed answer is never read out by a live region; only a change of row, and *Answer ready*, are.

### Sources footer (Assistant)
Under every finished or stopped answer: a `silver-dim` 12px 500 line holding *Sources* and one chip for each table the answer read, `gold_stock_features · 9 Dec` (24px, `border` 1px, `silver`, tabular, the as-of date after a dot), or *No FinAiMine data used* when it read none; then *Not financial advice.* in `silver-dim`. The chips are text, not links.

### Chart
Candles and every chart colour are read from the tokens at runtime (a canvas cannot read `var()`). Up candles are hollow with an `up` outline; down candles are filled `down`. The grid is horizontal only, in `border`. The last-price line is a dashed `silver-dim` line with a plate on `surface-2`; the crosshair is dashed `silver`. Histograms and volume sit back at 60% opacity. Drawings are platinum 1px until selected, when their handles turn gold. Delivery spikes are silver diamonds drawn on the price pane. Indicator lines take the series set in order.

**Fixed scales.** The Piotroski F-score (0 to 9) and Magic Formula (0 to 100, higher is a better rank) panes keep the same three axis labels and leave room above the top one for the legend, so a flat line is never under it. Below 600px their legends show the score or rank only; the rest is in the Scores section. Golden Cross marks a cross with a small triangle: `up` and pointing up for a golden cross, `down` and pointing down for a death cross.

**Keyboard and drawings.** With the chart focused, `[` and `]` (or Page Up and Page Down, for keyboards where a bracket needs AltGr) select the previous and next drawing in the order they were made, round the ends, with the same gold handles and style bar as a click; the live region says "Trend line selected, 2 of 5", at most once in 400 ms. `Del` removes the selected drawing and `Esc` lets it go. Exception: drawing a new shape needs a pointer; existing drawings can be selected, restyled and deleted from the keyboard.

## Do's and Don'ts

### Do:
- **Do** draw the security in gold and the Nifty 50 in silver whenever a stock or fund is drawn against the market, with the Nifty rebased to the same start.
- **Do** give every up and down a second cue: a sign and a ▲ or ▼ in figures, a hatch on down fills, and, under forced colours, a solid, dashed or dotted outline.
- **Do** use one gold fill per screen for the primary action, and outline selections in gold.
- **Do** keep a tracked uppercase label as the heading of its own panel, and nowhere else.
- **Do** use `tabular-nums` on every figure, `₹` with Indian grouping, and `—` for a missing figure with its reason.
- **Do** keep a series colour 12 OKLab x100 or more from `up` and `down` (`catalog.test.ts`).
- **Do** show the Nifty line in a sparkline only at 96px wide or more.
- **Do** read chart colours from the design tokens at runtime, so the chart and the page share one palette.
- **Do** keep targets at 24px or more, and rings 2px in `gold-bright`.

### Don't:
- **Don't** use gold as decoration, or for anything other than the security, the selection, the focus ring and the primary action. Gold-deep is for notices only.
- **Don't** use `up`, `down`, `gold` or `silver` for a user series.
- **Don't** let colour alone carry up or down, or let a down fill go without its hatch.
- **Don't** add a glow, glass, gradient text, a purple-and-cyan gradient, a hover lift or a resting shadow. The one shadow is the overlay's.
- **Don't** show a "confidence %", a verdict or a made-up figure; show the evidence beside what it is measured against.
- **Don't** use a weight above 600 anywhere except the wordmark.
- **Don't** zero-fill a missing value or let end-of-day data read as live.
- **Don't** make the diamond from a font character; it is the brand's path.
- **Don't** animate anything but a state change, and never a number. The one exception, written here so it stays one: elapsed status text on a running step may tick once a second; no other number changes in place.

### Not canonized
Known defects the build carries, recorded so future surfaces do not inherit them: `src/features/chart/supersededColours.ts` is a production hex table of retired series colours (it exists only to migrate saved layouts, and is marked as migration only, not paint). The wrapped-fund-name hyphen is fixed at render (`schemeName` holds the space before " - "); the data is untouched.
