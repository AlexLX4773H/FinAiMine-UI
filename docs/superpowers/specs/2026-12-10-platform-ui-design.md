# FinAiMine platform UI — design

> Status: **draft for approval** · 2026-12-10 · Repo: `FinAiMine-UI`
> Product record: [`PRODUCT.md`](../../../PRODUCT.md) (users, purpose, constraints; this doc does not repeat them).
> Design process: `superpowers:brainstorming` + `impeccable` (Operate mode, pinned world).

---

## 1. Intent

FinAiMine's users need one place to look at what the warehouse knows and work with it. That means Nifty 50 stocks, the Nifty 50 index, a short list of Indian mutual funds and the news, plus a chart they can shape themselves the way they would in TradingView. The users are a mix of confident chart readers and people learning to invest.

This is a **redesign** of this repo. The current UI's function (dashboard, stock detail, chat) is evidence of what's wanted. Its look (cyan/purple glass, glows, Outfit/Inter, gradient buttons) and its data (US tickers in $, an invented "84.5% confidence") are discarded.

The world is **pinned** by the owner: *"The theme should be similar - Black Gold and Silver."* It is the Data workspace's theme (`FinAiMine-Data/jobrunner/static/theme.css`), extended for market data. Both apps must read as one product.

## 2. Goals, non-goals, anti-goals

**Goals**

1. A multi-page app with real, shareable URLs. The pages are Markets, Stocks, a stock page, Funds, a fund page, News, and Assistant (designed here, built in the [Assistant UI plan](2026-12-21-assistant-design.md)).
2. A stock chart with TradingView-level tools: built-in indicators, drawing tools, the user's own formulas and compare overlays. Layouts and drawings are saved per user.
3. The shell the owner chose: a sidebar like the Data workspace's, with icons, that collapses to an icon rail, and a watchlist dock on the right that also collapses.
4. Sign-in with the Data workspace accounts.
5. Every number is honest. It has a date, missing values stay missing, and the model is shown against its baseline.
6. A mixed audience is served on the same screen: dense by default, with the meaning one step away.

**Non-goals (v1)**

- Intraday or live prices, price alerts, orders, holdings, portfolios, P&L.
- Fund category, AUM and expense ratio. They are not in the warehouse, so the app shows nothing rather than inventing them.
- A SIP / "what if I'd invested" calculator. It's a good later idea, so it's listed in §17.
- An AI market brief on Markets. All AI waits for the Assistant plan.
- Building the Assistant page. It is designed in §8.7 and built in a later plan.
- Deploying the UI into the CasaOS compose stack. That's a separate task.
- A light theme.

**Anti-goals** (failure even if everything works)

- Glassmorphism, `backdrop-filter` blur panels, glows, gradient text, purple-cyan gradients, pulsing status dots, emoji in UI chrome.
- A number without its as-of date, a `0` standing in for missing data, or any "confidence %".
- Sample data that could be mistaken for real.
- A chart that implies prices are live.
- Cards inside cards, a hero banner on a working screen, or a "dashboard of tiles" that buries the table people actually scan.

## 3. Constraints

- **Stack:** the existing React 18 + Vite + TypeScript app. Imports go at the top of each module, with no inline imports (the owner's global rule).
- **Data:** only through FinAiMine-AI (FastAPI). The current endpoints don't cover this design (§10), and FinAiMine-AI is a separate repo with its own plan.
- **Auth:** the Data workspace session cookie `finaimine_session`, verified through the workspace's `GET /api/whoami`. JupyterLab already uses this pattern (`FinAiMine-Data/workspace/jupyter_auth.py`).
- **Data rules** (from `FinAiMine-Data/CLAUDE.md`):
  - Missing data stays missing.
  - The model target is the next-session return, shown with its baseline and `beats_baseline`.
  - News timestamps are in IST; price dates are NSE session dates.
- **Licensing:** TradingView Advanced Charts can't be used. It's licensed only to companies for public websites, and this app is behind a login.

## 4. Approaches considered

### 4.1 Chart engine (owner picked KLineChart)

| Option | What it gives | Cost / risk | Verdict |
|---|---|---|---|
| **KLineChart v10** (Apache-2.0) | Built-in indicators, drawing overlays, panes, crosshair, zoom and pan. `registerIndicator` / `registerOverlay` extension points are where formulas, delivery % and markers plug in. Fully restylable. | Smaller community, docs partly in Chinese, v10 is recent. The overlay and indicator names must be checked against the installed version (first task of the chart phase). | **Chosen** |
| Lightweight Charts v5 (Apache-2.0) | TradingView's own engine: best feel and speed, panes, plugin primitives. | No drawing tools and no indicator UI, so we'd build both, and that becomes most of the work. A TradingView attribution notice and link must be shown. | Kept as fallback if the KLineChart spike fails |
| Extend our own canvas | Full control, no dependency. | Zoom, pan, panes, hit-testing, drawing handles and persistence would all be built from scratch. Highest risk. | Rejected |

### 4.2 Shell layout (owner combined two options)

I offered three layouts: top tabs + market strip (my recommendation), a Data-workspace sidebar, and an icon rail + watchlist dock. **The owner chose a combination:** the Data-workspace sidebar with icons, which collapses to an icon rail depending on window size or by hand, plus a watchlist dock on the right that can also be collapsed.

## 5. Direction (impeccable)

**Mode:** Operate. The visitor is in a task: scanning, studying, comparing.

**Scene:** someone at home in the evening, after the NSE close and the pipeline's daily run, at a laptop or desktop monitor in low light. Sometimes they check a stock on their phone from the sofa. Dark is right, and it is also pinned.

**Colour strategy:** Restrained, with jobs. The neutrals are graphite tinted from the Data workspace, and gold and silver each carry one meaning (below). Up/down colours appear only on change figures and candles.

### Direction contract

*(This contract is for development only. Never copy it into source, comments, DOM, bundles or anything served. Once the impeccable launcher works, also record it with `impeccable surface-brief write`; see the plan.)*

- **THESIS:** A research desk for the Nifty 50 where every figure is dated and shown against the market. It refuses the category default of a neon "AI trading terminal" with glowing cards and a confidence score.
- **OWN-WORLD:** Near-black ground `#0B0B0C`, graphite surfaces, platinum text and silver hairline rules.
  - **Gold** marks the thing in focus: the security's own line, the selection, the primary action.
  - **Silver** marks the market: the Nifty 50 and reference lines.
  - **Up/down:** muted green and red, always with a sign and glyph. Up candles are hollow.
  - **The ◆ diamond** is both the brand mark and the delivery-spike marker on charts.
  - **Type:** system UI with tabular figures, and uppercase tracked section labels as in the Data workspace.
- **STORY:**
  - The visitor sees what the market did at the last close.
  - They find a stock or fund and study it on a chart they shape themselves.
  - Any number explains itself on request.
  - They leave knowing how it did against the Nifty and what the evidence says (delivery, news, the model against its baseline), without being handed a verdict.
- **FIRST VIEWPORT (stock page, the focal surface):**
  - **Top bar:** wordmark, search, close date, user.
  - **Left:** the icon rail.
  - **Header line:** symbol, name, ₹ close at 32px, day change, "vs Nifty".
  - **Toolbar row:** ranges, chart type, *+ Indicators*, *ƒ Formula*, *Compare*, layouts.
  - **Chart:** a drawing-tools column, then the chart filling the remaining height, with the price pane plus a delivery % pane and ◆ spike markers.
  - **Right dock:** open on *Details*, with the gold-vs-silver "vs Nifty 50" card at the top.
  - **Primary actions:** *+ Indicators* in the toolbar; the ☆ watchlist toggle beside the symbol.
- **FORM:** the established world (Data workspace), extended for market data. `seed: none (pinned)`, from *"The theme should be similar - Black Gold and Silver."* The first surface is pinned too, in the owner's words: *"stock detail with a TradingView-like chart supporting added indicators/formulas and annotations"*.
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

### Signature move: gold is the security, silver is the market

The pinned palette does real work. Wherever a stock or fund is drawn, the Nifty 50 runs beside it as a **silver hairline rebased to the same start**, and every return is followed by its *vs Nifty* figure in silver. This makes `excess_return`, the warehouse's most distinctive column, visible everywhere without explanation:

- **Sparklines** in the screener, movers and watchlist (when ≥ 96px wide): a gold 1.5px stock line over a silver 1px Nifty line, 30 sessions.
- **Stock page dock:** the *vs Nifty 50* card at the top of *Details*, covering the chart's visible range, with the excess return in large tabular figures.
- **Main chart:** a one-click *Nifty 50* chip in *Compare* (a silver line on a % scale).
- **Fund page:** a Nifty 50 reference line, labelled *"Nifty 50 for reference, not this fund's benchmark"*.
- **Text:** every return figure is followed by `vs Nifty +0.82` in silver.

## 6. Visual system (draft tokens)

DESIGN.md is **not** written now. Under impeccable's rules it's written after the build, from the built world, by the documenter. These are the starting tokens. Everything marked *inherited* comes from `theme.css` unchanged.

### 6.1 Colour

| Token | Value | Role | Contrast on `--bg` / `--surface` / `--surface-2` |
|---|---|---|---|
| `--bg` | `#0B0B0C` | page ground *(inherited)* | — |
| `--surface` | `#141416` | sidebar, dock, panels, tables *(inherited)* | — |
| `--surface-2` | `#1C1D20` | hover, selected rows, inputs *(inherited)* | — |
| `--border` | `#2C2E33` | dividers, table rules, chart grid *(inherited)* | 1.45 (decorative only) |
| `--border-control` | `#6A6E75` | **new**: input, select and checkbox outlines (WCAG 1.4.11 needs 3:1) | 3.84 / 3.59 / 3.29 |
| `--platinum` | `#E5E4E2` | main text *(inherited)* | 15.5 / 14.5 / 13.3 |
| `--silver` | `#C0C0C0` | secondary text; **the market** (Nifty lines, vs-Nifty figures) *(inherited)* | 10.8 / 10.1 / 9.3 |
| `--silver-dim` | `#8A8D91` | muted text, axis labels *(inherited)* | 5.9 / 5.5 / 5.1 |
| `--gold` | `#D4AF37` | **focus**: the security's own line, selection, primary buttons, active nav, ◆ *(inherited)* | 9.4 / 8.8 / 8.0 |
| `--gold-bright` | `#F1D27A` | hover and focus ring *(inherited)* | 13.3 / 12.5 / 11.4 |
| `--gold-deep` | `#A8862B` | **stale-data notice** text and border *(inherited, role extended)* | 5.7 / 5.4 / 4.9 |
| `--up` | `#6FBF73` | gains, up candles (same value as inherited `--ok`) | 8.8 / 8.2 / 7.5 |
| `--down` | `#E0605E` | losses, down candles, errors (same value as inherited `--fail`) | 5.6 / 5.3 / 4.8 |

Black text on gold buttons: 9.4:1.

**Rules**

- Up/down are never carried by colour alone. Figures always have a sign (`+1.24%` / `−0.81%`, with a true minus `U+2212`) and a ▲/▼ glyph in tables and the watchlist. Up candles are **hollow** (green outline) and down candles are **filled** red.
- Gold is never decoration. If something is gold, it is the security in focus, the current selection or the primary action.
- Silver lines always mean the market or a reference.
- Neutral (unchanged) figures use `--silver-dim` with no glyph.
- **Up against down, measured:** `--up` `#6FBF73` and `--down` `#E0605E` are 27.1 apart for normal vision but only **7.5** (OKLab ×100, deuteranopia) apart, in the validator's 6 to 8 floor band, where the validator allows them only with a second cue. Tokens are unchanged (a legible red and green are what the people reading a market expect, and a re-step that reached 8 would push `--up` further out of the band). The second cue is in place everywhere colour carries up and down: signed figures and the ▲/▼ glyph, hollow and filled candles, and, in the stacked sentiment bars, the strip and the Markets map, a hatch on the down parts (every falling map tile, labelled or not, and the legend's swatches say so), so they differ in texture as well as hue. Under forced colours (Windows high contrast) the browser drops fills and gradients, so the same parts differ by outline instead (on the Markets map the strengths of the intensity scale are not shown at all, and every tile keeps its signed figure as text or its name): a solid line for up, a dashed one for down, a dotted or thin grey one for unchanged (`forced-colors.spec.ts`).

**Data series palette** (user-added indicators, compare lines, formulas). Validated with the `dataviz` skill's `validate_palette.js` (dark mode, against each of `--bg`, `--surface` and `--surface-2`): all five checks pass.

| Name | Value | Contrast on `--bg` / `--surface` / `--surface-2` | OKLab ×100 from `--up` / `--down` |
|---|---|---|---|
| Steel | `#689BD8` | 6.8 / 6.4 / 5.8 | 20.3 / 24.5 |
| Bronze | `#A07020` | 4.5 / 4.2 / 3.9 | 20.8 / 14.4 |
| Orchid | `#B27CC8` | 6.2 / 5.8 / 5.3 | 26.5 / 16.3 |
| Teal | `#19966E` | 5.3 / 4.9 / 4.5 | 14.3 / 27.0 |

**Changed at the Task 24 validation.** The candidates failed: Steel `#6E9BD1` was at chroma 0.094 (floor 0.10), and Ice `#8FC1CF` was a pale cyan at L 0.781 (band 0.48 to 0.70) and chroma 0.056. A first repair (Steel `#689BD8`, Jade `#3FB290`) passed the validator but put Jade 7.2 (OKLab ×100) from `--up`, and Copper `#C97B4E` was only 7.7 from `--down`, so a user's line could read as "gains" or "losses". The ruling is that **every series colour is at least 12 from both `--up` and `--down`**, and `catalog.test.ts` fails if one comes nearer. Searching the colours that meet it, with the validator's checks on each surface, left the warm slot to a bronze (the orange hues nearer the gold focus colour than 15 were refused, since gold is the security's own line) and the fourth slot to a teal. The set: worst adjacent deutan separation **12.3** (Teal and Orchid; target 8), tritan 10.0, normal-vision floor 22.0 (Orchid and Bronze), lightness band, chroma floor and 3:1 contrast pass on `--bg`, `--surface` and `--surface-2`. The order, the "never gold, silver, up or down" rule and the cycling are unchanged. Layouts saved with the earlier colours (`#6E9BD1`, `#C97B4E`, `#8FC1CF`, `#3FB290`) are read as their replacement.

Bronze is 3.9:1 on `--surface-2`, enough for a line (3:1) but not for text, so the one place a series colour is text (the number tokens of the formula editor) is lightened 15% toward `--platinum` (4.75:1). Under all-pairs, Steel and Orchid stay close (deutan 2.7, normal 12.0): they are never adjacent in the order, and every line is named in a legend.

They are assigned in that order and cycle. Gold, silver, `--up` and `--down` are **reserved** and never handed to a user series.

### 6.2 Type

- **Typeface:** the Data workspace's system UI stack (`system-ui, -apple-system, "Segoe UI", Roboto, Ubuntu, sans-serif`), one family for everything. Mono (`ui-monospace, "Cascadia Code", "JetBrains Mono", Consolas, monospace`) is used **only** in the formula editor. The Google Fonts link (Inter, Outfit, JetBrains Mono) is removed.
- **Numbers:** `font-variant-numeric: tabular-nums` on every figure, table and axis.
- **Fixed rem scale**, 14px base, ratio ≈1.2. No fluid type.

| Step | Size / line height | Use |
|---|---|---|
| `--t-xs` | 11px / 16 | Section labels (uppercase, `0.12em` tracking, `--silver-dim`, as in the workspace's `.nav-label`); axis labels |
| `--t-sm` | 12px / 16 | Table secondary text, legends, chips |
| `--t-base` | 14px / 20 | Body, table cells, controls |
| `--t-md` | 16px / 24 | Panel titles |
| `--t-lg` | 20px / 28 | Page titles |
| `--t-xl` | 24px / 32 | Headline figures in panels (Nifty level, excess return) |
| `--t-2xl` | 32px / 40 | Only the stock/fund page's price |

- **Weights:** 400 body, 500 labels and table headers, 600 titles and figures. Never 700+.
- **Brand:** the `◆ FINAIMINE` wordmark in 700 with `0.14em` tracking. This is the only bold, and it's inherited.

### 6.3 Spacing, radius, elevation

- **Spacing:** a 4px base, with steps 4, 8, 12, 16, 20, 24, 32, 48. More space above a heading than below it.
- **Radius:** 10px for panels (inherited `--radius`), 8px for buttons, 6px for inputs and chips, and 999px only for status pills.
- **Elevation:** none on resting surfaces; separation comes from surface tone and 1px `--border`. Menus, popovers and the command palette get one shadow, `0 8px 24px rgb(0 0 0 / 0.5)`, plus a 1px `--border`. No inner glows.
- **Inherited signature rule:** the top bar's bottom edge is a 1px silver hairline that fades at both ends (`linear-gradient(90deg, transparent, var(--silver), transparent)` at 55%), the same as the workspace.

### 6.4 Iconography

- Keep `lucide-react` at stroke width **1.5** and size 18 in navigation, 16 in toolbars, with one style throughout.
- Drawing tools without a lucide glyph (Fibonacci, parallel channel, ray, measure) get custom 16px SVGs drawn to the same 1.5 stroke.
- The ◆ is the logo's diamond path, not a font glyph.

### 6.5 Motion

- 150–200ms, `cubic-bezier(0.2, 0, 0, 1)`, for state changes only: sidebar collapse, dock collapse, menu and popover enter, tab change.
- No page-load choreography, no number tickers (the data is end-of-day), no hover lifts, no pulsing.
- `prefers-reduced-motion`: collapses and menus snap.

### 6.6 Numbers, money and dates (Indian conventions)

- **Rupees:** `Intl.NumberFormat('en-IN')` grouping, e.g. `₹2,941.10` and `₹1,23,456.78`.
- **Large rupee amounts** (market cap, revenue, net income) in crore: `₹19,84,512 Cr`. Below ₹1 Cr, in lakh: `₹42.6 L`.
- **Volume and delivery quantity:** `1.24 Cr` or `38.5 L` shares.
- **Index level:** no ₹ sign (`24,310.45`).
- **Percentages:** 2 decimals, signed (`+0.42%`). *vs Nifty* uses **percentage points** without a `%` sign, labelled once: `vs Nifty +0.82 pts`.
- **Dates:** `Wed 9 Dec 2026` in headers, `9 Dec` in tables, and `9 Dec, 18:42 IST` for news times.
- **Missing:** `—` (em dash, `--silver-dim`) with a tooltip giving the reason ("Not in the warehouse yet" / "Not enough history for 3 years").

## 7. Shell

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ ◆ FINAIMINE        [ Search stocks & funds…           Ctrl K ]   ● NSE close · Wed 9 Dec   Alex ▾ │
├─ silver hairline ───────────────────────────────────────────────────────────────────────────┤
│ EXPLORE        │                                                        │ [Watchlist][Details] » │
│ ▣ Markets      │                                                        │ NIFTY 50   24,310.45 │
│ ▤ Stocks       │                 page content                           │            +0.42% ▲  │
│ ◈ Funds        │                                                        │ ──────────────────── │
│ ☰ News         │                                                        │ RELIANCE  2,941.10  ▲│
│ ASK            │                                                        │ TCS       3,812.55  ▼│
│ ✦ Assistant    │                                                        │ HDFCBANK  1,702.20  ▲│
│                │                                                        │ PPFAS Flexi  86.43  ▲│
│                │                                                        │                      │
│ «  Collapse    │                                                        │ + Add                │
└────────────────┴────────────────────────────────────────────────────────┴──────────────────────┘
```

### 7.1 Top bar (48px, sticky)

- **Wordmark** `◆ FINAIMINE`: the gold ◆ and letters in `--gold`, the same as the workspace. It links to Markets.
- **Search** opens the command palette (§7.5). `Ctrl K` / `⌘K` from anywhere, and `/` when focus isn't in a field.
- **Data freshness pill:** `● NSE close · Wed 9 Dec`.
  - Normal: the dot is `--gold`.
  - Stale (the latest session in the data is more than one NSE trading day behind today): the pill turns `--gold-deep` and reads `Data from Fri 5 Dec · update hasn't run`, with a tooltip explaining it.
  - This is the app's honesty anchor and is never hidden.
- **User menu** (`Alex ▾`): name · role, *Open Data workspace* (shown to every role, since readers can browse it too), *Show explanations* (switch, §8.8), *Reset layout* (sidebar and dock back to automatic), *Account*, *Sign out* (see §11).
- **Sample data ribbon:** when `VITE_DATA_MODE=sample`, a fixed `SAMPLE DATA — not real prices` strip in `--gold-deep` sits under the top bar on every page. It can't be dismissed.

### 7.2 Sidebar (left)

- **Expanded:** 220px, the workspace's `.sidebar` and `.nav-link` styling (a 3px gold left border on the active item), plus an 18px icon before each label.
- **Sections:**
  - `EXPLORE`: Markets, Stocks, Funds, News.
  - `ASK`: Assistant, a link to `/assistant`. While an answer is being written in a chat that is not on screen it carries a `WORKING` chip (the rail's tooltip says *Assistant · working* instead).
- **Collapsed rail:** 56px, icons only, with a tooltip on hover and focus. The active item keeps the gold left border.
- **Toggle:** the `«` / `»` button at the bottom, or `Ctrl B`.

### 7.3 Watchlist dock (right)

- **Size:** 320px open; collapsed it is **a 36px strip** with the dock's tab icons stacked vertically, so a click reopens straight to a tab. `Ctrl .` toggles it.
- **Tabs (my call):** one dock with tabs instead of two right-hand columns, because the stock page would otherwise need a dock *and* a details panel and run out of width.

| Tab | Where it appears | Default |
|---|---|---|
| **Watchlist** | every page | default on Markets, Stocks, Funds, News |
| **Details** | stock page and fund page | default on those pages |
| **News** | stock page (this stock's headlines) | — |

- **Watchlist rows:**
  - Each row shows the symbol (or a fund's short name), the last close, the day % with a ▲/▼ glyph, and a 30-session sparkline (gold stock line over a silver Nifty line) when the dock is wide enough.
  - **Nifty 50 is pinned** as the first row and can't be removed.
  - Rows can be reordered by drag (with keyboard alternatives *Move up / Move down* in the row menu) and removed from the row menu.
  - *+ Add* opens search scoped to "add to watchlist".
  - Stocks and funds can be mixed. There are no groups in v1.
- **Empty watchlist:** *"Your watchlist is empty. Star ☆ any stock or fund to keep it here."* followed by three suggestions: the three largest Nifty 50 stocks by market cap from the data, each with a ☆ button.

### 7.4 Responsive behaviour

| Window width | Sidebar | Dock |
|---|---|---|
| ≥ 1440 | expanded | open |
| 1200–1439 | rail | open |
| 960–1199 | rail | collapsed; opening it **overlays** content as a drawer (with focus trap and `Esc` to close) |
| < 960 | hidden; a **bottom tab bar** replaces it: Markets, Stocks, Funds, News, Watchlist, Assistant (marked, and named *Assistant · working*, while an answer is written in a chat that is not on screen) | the Watchlist tab is a full page; *Details* becomes sections below the chart |

A manual toggle overrides the default for that width band and persists per user. "Auto" returns when the user resets layout in the user menu.

### 7.5 Command palette

- **Trigger:** `Ctrl K` / `⌘K` or `/`. Search matches symbol prefixes and words in company or scheme names.
- **Results** are grouped into *Stocks*, *Funds* and *Pages*. Each stock row shows symbol, name, close and day %. Each fund row shows scheme name and NAV.
- **Keys:** `Enter` opens; `Ctrl Enter` toggles watchlist.
- **Empty query:** shows *Recent* (the last 5 opened).
- **No match:** *"No stock or fund matches 'xyz'. FinAiMine tracks the Nifty 50 and N funds."* The count comes from the data, not hard-coded.

## 8. Pages

Every page title is `--t-lg`, with the as-of line beside it in `--silver-dim`: `Close of Wed 9 Dec 2026`.

### 8.1 Markets — `/`

```
Markets                                                        Close of Wed 9 Dec 2026
┌ NIFTY 50 ─────────────────────────────────────┐ ┌ BREADTH ─────────────────────────┐
│ 24,310.45   +102.30   +0.42% ▲                 │ │ 31 up · 18 down · 1 unchanged    │
│ [1M 3M 6M 1Y]  gold area chart of the index     │ │ ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▯▯▯▯▯▯▯▯▯▯   │
│                                                │ │ Delivery spikes today: 4 ◆        │
└────────────────────────────────────────────────┘ └──────────────────────────────────┘
MOVERS   [Gainers] [Losers] [◆ Delivery spikes] [Most in the news]
 Symbol     Name                    Close      1D        vs Nifty   Delivery   30 sessions
 TATAMOTORS Tata Motors          ₹1,012.40   +4.81% ▲   +4.39 pts   61.2% ◆    ╱╲╱‾‾ (gold/silver)
 …  (10 rows, "See all in Stocks →")
┌ NIFTY 50 MAP · size = market cap · colour = 1-day change ───────────────────────────────┐
│ ┌RELIANCE +1.24┐┌HDFCBANK +0.31┐┌ICICIBANK┐┌INFY −0.92┐┌TCS −0.81┐ …                     │
└─────────────────────────────────────────────────────────────────────────────────────────┘
┌ NEWS SENTIMENT · last session ─────────┐ ┌ MODEL · next session ─────────────────────────┐
│ 38 bullish · 12 bearish · 41 neutral   │ │ Beats its baseline on direction:               │
│ stacked bar + 14-day strip             │ │ 54.1% right vs 50.3% for "no change"           │
│ Most covered: RELIANCE (9), INFY (6) → │ │ Largest estimates ▲ / ▼ (5 each)   Not advice. │
└────────────────────────────────────────┘ └────────────────────────────────────────────────┘
```

- **Nifty 50 panel:**
  - Level, change and % change, with an area chart in gold. On this one chart the index *is* the subject, so it takes gold.
  - Range toggles 1M, 3M, 6M, 1Y.
- **Breadth:** a count of up, down and unchanged among the 50, as a single bar with `--up` and `--down` segments labelled with numbers. Below it, the count of delivery spikes with ◆.
- **Movers:**
  - Four tabs (Gainers, Losers, ◆ Delivery spikes, Most in the news), 10 rows each, using the sortable table vocabulary.
  - A row click opens the stock page; ☆ on hover or focus toggles the watchlist.
- **Nifty 50 map:**
  - A treemap of 50 tiles, sized by `market_cap` and coloured by the 1-day change on a diverging scale: `--down` → `--surface-2` → `--up`, clipped at ±3%.
  - Every tile shows its symbol and signed % as text, so the colour is never the only cue.
  - If a stock's market cap is missing, its tile gets the median size and an "—" note in its tooltip.
- **News sentiment:** counts for the last session, plus a 14-day strip (one stacked bar per day). *Most covered* links to News filtered to that stock.
- **Model:**
  - A status line in plain words.
  - If `beats_baseline` is false across the board: *"The model doesn't beat a 'no change' guess right now. Its estimates are hidden."* The estimates are actually hidden.
  - Otherwise, the five largest up and five largest down estimates (symbol, estimated return, implied close).
  - *Not financial advice.* is always shown, in `--silver-dim`.
- **Data needed:** `GET /api/market/overview` (§10).

### 8.2 Stocks — `/stocks`

A screener over the universe. It is the densest page, and the table is the page.

```
Stocks · 50                                                    Close of Wed 9 Dec 2026
[ Filter by name or symbol… ]  [◆ Delivery spike] [RSI > 70] [RSI < 30] [Above 200-day avg]
[Beat Nifty this month] [In my watchlist]                                  [Columns ▾]
 ☆  Symbol ▲   Name              Close       1D       1W       1M      1Y     vs Nifty 1M  RSI  Delivery  Sentiment 7D  Model  30 sessions
 ☆  ADANIENT   Adani Enterprises ₹2,314.05  +1.02%   −2.40%   +5.10%  …      +3.81 pts    58   44.0%     ▲ 5 · ▼ 1     +0.31% …
```

- **Columns:**
  - **Default:** ☆, Symbol, Name, Close, 1D, 1M, 1Y, vs Nifty 1M, RSI, Delivery %, 30 sessions.
  - **Optional** (via *Columns ▾*): 1W, Sentiment 7D, Model estimate, P/E, Market cap, Volatility 20D, 52-week position.
  - The column choice persists per user.
- **Sorting:** every column, with `aria-sort`; the workspace's `.sort-btn` and `.sort-ind` vocabulary.
- **Filter chips:** toggle buttons with `aria-pressed`. Combined filters are AND. They are reflected in the URL query (`?f=spike,rsi70`) so a filtered view can be shared.
- **Model column:** shows `—` with the tooltip *"Model doesn't beat its baseline"* when `beats_baseline` is false.
- **Row:** a click or `Enter` opens `/stocks/:symbol`.
- **Headers:** each header label has an explain affordance (§8.8).
- **Empty filter result:** *"No stock matches all of: RSI > 70, Delivery spike."* with a *Clear filters* button.
- **Data needed:** `GET /api/stocks` (§10).

### 8.3 Stock page — `/stocks/:symbol`

The focal surface. It fills the viewport height below the top bar and doesn't scroll as a page at ≥ 960px wide.

```
┌─rail─┬──────────────────────────────────────────────────────────────────────┬─dock 320─────────────┐
│      │ ☆ RELIANCE · Reliance Industries   NSE · Close of Wed 9 Dec            │ [Watchlist][Details][News] │
│      │ ₹2,941.10   +36.05  +1.24% ▲   vs Nifty +0.82 pts   52W ├──────●──┤    │ VS NIFTY 50 · 6M     │
│      │ [1M 3M 6M YTD 1Y 3Y 5Y All] [D W M] [Candles ▾] [+ Indicators] [ƒ Formula] [Compare] [Layout ▾] ↶ ↷ ⛶ │
│      │ ┌──┬───────────────────────────────────────────────────────────────┐ │ +11.40% vs +4.18%    │
│      │ │↖ │ RELIANCE · D  O 2,910.0 H 2,948.5 L 2,902.1 C 2,941.1  V 1.24 Cr │ │ +7.22 pts            │
│      │ │╱ │ SMA 50 2,861.4 ◉ ⚙ ✕                                            │ │ gold line / silver   │
│      │ │─ │                    candles (hollow up, filled down)             │ │ ──────────────────── │
│      │ │⫽ │                                                  ── 2,941.10 ◂ │ │ SESSION              │
│      │ │F │ ◆        ◆                                ◆                    │ │ Open 2,910.00 …      │
│      │ │T │───────────────────────────────────────────────────────────────│ │ Delivery 61.2% ◆     │
│      │ │⇕ │ DELIVERY % · 61.2  (20D avg 41.0)                               │ │   20D avg 41.0%      │
│      │ │🔒│───────────────────────────────────────────────────────────────│ │ MODEL · NEXT SESSION │
│      │ │👁│ RSI 14 · 64.8                                                   │ │ FUNDAMENTALS         │
│      │ └──┴───────────────────────────────────────────────────────────────┘ │ SENTIMENT · 7 DAYS   │
└──────┴──────────────────────────────────────────────────────────────────────┴──────────────────────┘
```

**Header**

- ☆ toggle, symbol (`--t-lg`, 600), company name (`--silver`), `NSE · Close of Wed 9 Dec`.
- Price `--t-2xl`, absolute and % change, *vs Nifty* in silver.
- A **52-week range bar**: a thin `--border` track from low to high, with a gold dot at the close and low/high values at its ends on hover or focus.

**Toolbar** (one row; it wraps to two below 1200px)

- **Range:** 1M 3M 6M YTD 1Y 3Y 5Y All, a segmented control. Default **6M**, or the user's saved layout. A range the history can't cover is disabled with a tooltip, e.g. *"Only 14 months of history"*.
- **Interval:** D, W, M. Weekly and monthly bars are aggregated in the client from daily bars.
- **Chart type:** Candles (hollow-up style), Line, Area. Line and area draw the stock in gold.
- **+ Indicators** (§9.1), **ƒ Formula** (§9.3), **Compare** (§9.4), **Layout ▾** (§9.5).
- **Undo / redo** for drawing and indicator changes. **Fullscreen** hides the sidebar and dock; `Esc` exits.

**Drawing column** (40px, left of the chart): see §9.2.

**Chart:** see §9. The price pane plus the default lower panes from the user's layout. The first-ever default is a **Delivery %** pane with **◆ spike markers** on, which shows off the data no other app has.

**Dock → Details tab** (top to bottom; each section is collapsible and its state persists):

1. **VS NIFTY 50**: the gold stock and silver Nifty lines rebased over the chart's visible range, the two returns, and the excess in `--t-xl`: `+7.22 pts`.
2. **SESSION**: open, high, low, previous close, volume, delivery qty and %, 20-day average delivery %.
3. **TECHNICALS**: RSI 14, MACD (line/signal/hist), 20/50/200-day averages with *above/below*, ATR 14, volatility 20D, distance from the 52-week high.
4. **MODEL · NEXT SESSION**:
   - Estimated return (signed, 2 dp), implied close, baseline (*"no change"*), *Beats baseline* yes/no.
   - Test direction accuracy against the baseline's, the model version, trained through date and as-of date.
   - When `beats_baseline` is false, the estimate is replaced by *"Doesn't beat a 'no change' guess. Treat as noise."*
   - Footer: *Not financial advice.*
5. **FUNDAMENTALS**: P/E, P/B, EPS, market cap, dividend yield, profit margin, debt/equity, with the `period` they refer to (e.g. *FY2026*). A missing value shows `—`.
6. **SENTIMENT · 7 DAYS**: one bar per day (stacked bullish, bearish, neutral counts) and the average score. Links to the News tab.

**Dock → News tab:** this stock's latest 20 headlines, in the same item design as §8.6, with *All news for RELIANCE →*.

**Unknown symbol** (`/stocks/XYZ`): *"FinAiMine doesn't track XYZ. It tracks the Nifty 50."* with search focused.

**Data needed:** `GET /api/stocks/{symbol}`, `GET /api/stocks/{symbol}/history`, and `GET /api/index/nifty50/history` (§10).

### 8.4 Funds — `/funds`

```
Funds · 8                                                    NAV of Mon 8 Dec 2026
 ☆  Scheme                                   Code     NAV        NAV date   1D      1M      6M      1Y      3Y a.y.   30 sessions
 ☆  Parag Parikh Flexi Cap Fund – Direct G   122639   ₹86.4312   8 Dec      +0.31%  +2.10%  …       …       21.4%     ╱‾╲╱
```

- Sortable by any column.
- **3Y a.y.** (annualised yield, i.e. CAGR) shows `—` with the tooltip *"Needs 3 years of NAV history"* when the history is shorter.
- NAVs are shown to 4 decimals, as AMFI publishes them.
- The NAV date can differ from the stock close date. The page header uses the NAV date, and each row has its own.
- **No category, AUM or expense ratio** in v1 (not in the warehouse).

### 8.5 Fund page — `/funds/:code`

- **Header:** ☆, scheme name, code, NAV (`--t-2xl`, 4 dp), day change, NAV date.
- **Chart:** the same KLineChart engine in **Area** mode with the NAV in gold.
  - The toolbar is reduced to ranges, Compare and Layout. There are no candles, because a NAV has no open, high or low.
  - The Nifty reference line is on by default, labelled *"Nifty 50 for reference, not this fund's benchmark"*.
  - Drawing tools and formulas stay available (formulas see `close` = NAV; other fields are null).
- **Dock → Details:** a returns table (1M, 3M, 6M, 1Y, 3Y a.y., 5Y a.y., since start), the **worst fall** (maximum drawdown) in the visible range with its dates, and the NAV history length.
- **Data needed:** `GET /api/funds/{code}`, `GET /api/funds/{code}/nav` (§10).

### 8.6 News — `/news`

```
News                                                  Times in IST · updated 9 Dec, 19:05
[ Stocks: RELIANCE ✕  INFY ✕  + ]  [Sentiment: All ▾]  [Source: All ▾]  [Last 7 days ▾]  [Only my watchlist]
┌ feed ───────────────────────────────────────────────────────┐ ┌ THIS SELECTION ─────────────┐
│ TUESDAY 9 DECEMBER                                          │ │ 42 articles                  │
│ 18:42  Moneycontrol                              ▲ Bullish  │ │ 23 bullish · 6 bearish ·     │
│ Reliance Retail to add 400 stores in Q4…                ↗   │ │ 13 neutral                   │
│ First 200 characters of the article text …                  │ │ 14-day stacked strip         │
│ [RELIANCE]                                     score +0.62  │ │ Most covered: RELIANCE 9 …   │
│ ────────────────────────────────────────────────────────── │ │ How sentiment is scored ⓘ    │
│ 17:10  Economic Times                            ▼ Bearish  │ └──────────────────────────────┘
│ …                                                           │
│ MONDAY 8 DECEMBER                                           │
└─────────────────────────────────────────────────────────────┘
```

- **Items** are grouped by IST day. Each shows the time, source, a sentiment label (glyph + word, coloured), the headline (it opens the source in a new tab, `rel="noopener noreferrer"`, with an ↗ icon), the first ~200 characters of `content`, stock chips (linking to the stock page) and the compound score.
- **Filters** are reflected in the URL. *Only my watchlist* uses the user's watchlist.
- **Paging:** cursor-based *Load more*, 30 per page. There is no infinite scroll, so the footer and filters stay reachable.
- **"How sentiment is scored"** explains, in plain words, that it is scored automatically from the text and can be wrong.
- **Empty filtered result:** *"No articles match these filters in the last 7 days."* with *Widen to 30 days* and *Clear filters*.
- **Data needed:** `GET /api/news` (§10).

### 8.7 Assistant — `/assistant` (built; the full design is [`2026-12-21-assistant-design.md`](2026-12-21-assistant-design.md) §9)

- **Layout:** a single conversation column (max width 760px, centred) with an input fixed at the bottom. No chat bubbles: user turns are right-aligned plain text on `--surface-2`, and assistant turns are full-width text with markdown tables allowed.
- **Context chips** above the input (*About: RELIANCE*, *About: my watchlist*, *About: funds*) set what the assistant may look at.
- **Starting prompts** in four groups:
  - *Stocks*: "How did RELIANCE do against the Nifty this year?"
  - *Funds*: "Compare my funds' 3-year returns."
  - *Learning to invest*: "What does delivery % tell me?"
  - *What to watch out for*: "What are the risks of buying after a big delivery spike?"
- **Every answer** ends with **Sources** chips (table + as-of date, e.g. `gold_stock_features · 9 Dec`) and *Not financial advice.*
- **Entry points:** the sidebar item, *Ask about RELIANCE* in the stock page's Details (`/assistant?about=RELIANCE`), and in the command palette the *Assistant* page and, while typing, *Ask the assistant: "…"*, which opens a new chat and sends it.

### 8.8 Explain on demand (mixed audience)

- Every metric label (table headers, dock rows, legend names) has a dotted underline. Hover, focus or tap opens a **popover**: a one-line meaning, plus *how to read this value*.
  - Example: **RSI 14 · 71.2**: "Momentum over the last 14 sessions, from 0 to 100. Above 70 is often read as stretched to the upside. RELIANCE is at 71.2."
- **Content:** `src/features/glossary/terms.ts`, one entry per term. Terms: close, day change, vs Nifty, 52-week range, volume, delivery %, delivery spike, RSI, SMA, EMA, MACD, Bollinger Bands, ATR, volatility 20D, P/E, P/B, EPS, market cap, dividend yield, profit margin, debt/equity, NAV, annualised yield, worst fall (drawdown), sentiment score, model estimate, baseline, direction accuracy.
- The copy is written in plain words and reviewed with `better-writing` and `humanizer:humanizer`. No term may claim something the data doesn't support.
- A user setting, *Show explanations* (on by default), hides the dotted underlines for experienced users. The popovers stay reachable by focus.

### 8.9 Sign-in and errors

- **Signed out** (`/api/me` → 401): a centred card in the workspace's login style (`.login-card`): ◆ wordmark, *"Sign in with your FinAiMine account"*, and a **Sign in** button that goes to the workspace login (§11). Below it, in `--silver-dim`: *"Accounts are created by your FinAiMine admin."*
- **API unreachable:** the page shows *"Can't reach FinAiMine right now. Nothing is shown rather than old numbers."* with **Try again**. Cached data from this session may still show, marked *"As of your last successful load, 18:02"*. (That wording is deliberate: it dates the numbers without claiming they are current, and the "Nothing is shown" sentence is dropped while cached data is on the page, because it would then be untrue.)
- **404:** *"There's no page at /xyz."* with links to Markets and search.

## 9. Chart workspace

### 9.1 Indicators

A searchable menu (`/` focuses its search) grouped into categories. Each indicator added gets a **legend row** in its pane, using TradingView's pattern: name and parameters, current or crosshair value, and on hover or focus 👁 hide, ⚙ settings, ✕ remove.

| Group | Indicators (defaults) | Source |
|---|---|---|
| Trend | SMA (20), EMA (20), Bollinger Bands (20, 2), Parabolic SAR | KLineChart built-in |
| Momentum | RSI (14), MACD (12, 26, 9), Stochastic / KDJ (9, 3, 3), CCI (20), ROC (12) | KLineChart built-in |
| Volume | Volume, OBV | KLineChart built-in |
| Volatility | ATR (14) | custom indicator (if not built in) |
| **FinAiMine** | **Delivery %** (pane, bars, 20D average line), **◆ Delivery spikes** (markers on price pane), **News sentiment** (pane, daily average score as a histogram, counts in tooltip), **vs Nifty** (pane, the stock/Nifty ratio rebased to 100) | custom, from warehouse columns |
| My formulas | The user's saved formulas | custom (§9.3) |
| More | Every other KLineChart built-in | built-in |

- **Settings popover:** parameters (validated number inputs) and the colour (from the data series palette), line width (1 or 2) and visibility.
- **Indicator lines** default to the next free colour in the data series palette.
- The **exact names and availability** of built-ins and overlays are verified against the installed KLineChart version in the plan's first chart task, and the table above is corrected from that.

### 9.2 Drawing tools

A vertical column of 16px icon buttons, each with a tooltip showing the name and shortcut.

| Tool | Shortcut |
|---|---|
| Cursor / crosshair (default) | `Esc` |
| Trend line | `Alt T` |
| Ray, extended line | — |
| Horizontal line | `Alt H` |
| Horizontal ray, vertical line | — |
| Parallel channel | — |
| Fibonacci retracement | `Alt F` |
| Rectangle | — |
| Text note | — |
| Price range measure (shows Δ₹, Δ%, number of sessions) | — |

Below a divider:

- Magnet (snap to O/H/L/C)
- Lock all
- Hide all
- Remove all (asks for confirmation inline, not in a modal)

Shortcuts are TradingView's, where it has them.

**Drawing behaviour**

- **Style:** drawings default to `--platinum` at 1px. When selected they show gold handles plus a small floating style bar (colour from the series palette, width, line style, delete).
- **Keys:** `Del` removes the selection; `Ctrl Z` / `Ctrl Y` undo and redo. With the chart focused, `[` and `]` (or `Page Up` and `Page Down`, for keyboards that need AltGr for brackets) select the previous and next drawing in the order they were made, round the ends; the selected drawing has the same gold handles and style bar as a click selection, `Esc` lets it go (a tool in use takes the first `Esc`), and the live region says, for example, "Trend line selected, 2 of 5".
- **Scope:** drawings belong to **the stock** (they're anchored to prices and dates), not to layouts, and they're saved per user.
- **Phones:** below 600px wide the column is hidden, with a note in the toolbar's overflow menu: *"Drawing tools need a larger screen."* Existing drawings still show.

### 9.3 Formulas

Users type an expression, name it, and plot it. Saved formulas appear under **My formulas** in the indicator menu and work on every stock (and on funds, where only `close` has values).

**Editor**

- A panel that slides up from the bottom of the chart area, 220px tall and resizable. It is not a modal, so the chart stays visible.
- **Fields:**
  - Name.
  - The expression: a mono input with syntax colouring and autocomplete of fields and functions.
  - *Plot in*: price pane or new pane.
  - Style: colour, width, line or histogram.
- **Preview** is live, and the chart updates as you type (debounced 250ms) once the expression parses.
- **Errors** appear inline under the input with a caret at the position, e.g. *"Unknown name 'clse' at character 1. Did you mean close?"*
- **Save** stores it in *My formulas*. **Apply once** plots it without saving.

**Language (v1)**

| | |
|---|---|
| Series | `open` `high` `low` `close` `volume` `delivery_pct` `nifty` (Nifty 50 close aligned by date) |
| Literals | numbers (`20`, `0.5`) |
| Operators | `+ - * / ^`, unary `-`, parentheses, comparisons `> < >= <= == !=` (give 1 or 0) |
| Functions | `sma(x,n)` `ema(x,n)` `rsi(x,n)` `stdev(x,n)` `highest(x,n)` `lowest(x,n)` `sum(x,n)` `change(x,n)` `pct_change(x,n)` `ref(x,n)` (value n bars ago) `atr(n)` `abs(x)` `min(a,b)` `max(a,b)` `log(x)` `sqrt(x)` `if(cond,a,b)` |
| Missing values | Any missing input gives a missing output, drawn as a gap. Never a 0. |
| Limits | 500 characters; `n` from 1 to 500; one output series |

**Implementation rule:** a small tokenizer, Pratt parser and evaluator in plain TypeScript (`src/features/formula/`), written test-first. **No `eval`, no `new Function`, no third-party expression library**, because the common ones have had code-execution vulnerabilities. Formulas run through two shared custom indicators registered once with KLineChart, `FINAI_FORMULA` (a line) and `FINAI_FORMULA_HIST` (a histogram), `registerFormula.ts`; each formula's expression travels in the indicator's `extendData`, so no indicator is registered per formula.

### 9.4 Compare

- Add up to **4** symbols (stocks, funds or the Nifty 50) from a search popover. *Nifty 50* is offered as a one-click chip at the top.
- While any compare line is active, the price scale switches to **% change from the first visible bar** (TradingView's behaviour), and the legend shows each series' % for the crosshair date.
- **Colours:** the Nifty is always silver; others take the data series palette.

### 9.5 Layouts

- A **layout** is the chart type, range, interval, indicators with their settings and panes, compare symbols, and pane heights. Drawings are not part of a layout (§9.2).
- **Default layout:** each user has one, applied to any stock they haven't customised. The first-ever default is Candles, 6M, D, Delivery % pane, ◆ spikes.
- **Per-stock layout:** changing the chart on a stock saves it for that stock automatically (debounced 1s).
- **Layout ▾ menu:**
  - *Save as default for all stocks*
  - *Save as named layout…*
  - Named layouts (apply, rename, delete)
  - *Reset this chart*

### 9.6 Chart interactions and accessibility

- **Pointer:** wheel or pinch to zoom, drag to pan. Double-clicking the price axis resets its scale.
- **Crosshair:** the legend shows O/H/L/C/V, delivery %, and each indicator's value at the crosshair date.
- **Keyboard** (when the chart has focus):
  - `←` `→` move the crosshair one bar.
  - `+` `−` zoom.
  - `Home` / `End` jump to the start or end.
  - `[` `]` (or `Page Up` / `Page Down`) select the previous or next drawing; `Del` removes it and `Esc` lets it go (§9.2).
- **Live region:** a polite `aria-live` region announces the crosshair's date and close when it is moved by keyboard.
- **View as table:** a toggle in the toolbar's overflow menu shows the visible range as a plain table (date, O/H/L/C, volume, delivery %, added indicator values). It is the accessible alternative to the canvas.
- **End-of-day honesty:** the last bar's price label reads the close date, e.g. `2,941.10 · 9 Dec`. Nothing pulses or "updates".

## 10. Data contract (FinAiMine-AI)

The UI codes against these shapes. Building them is FinAiMine-AI work, in a separate plan. **The exact field names, units and rules are in the [API contract](2026-12-10-platform-api-contract.md)**; the table below is only a summary.

**Every response**

- carries `as_of` (the session date, `YYYY-MM-DD`) and `source` (e.g. `"gold_stock_features"`);
- uses `null` for missing values, never `0`;
- includes no silent yfinance fallback. If a fallback is kept at all, it says so in `source` and the UI shows it.

| Endpoint | Returns (summary) |
|---|---|
| `GET /api/me` | `{ username, role }`, or 401 |
| `GET /api/market/overview` | Nifty 50 (level, change, change %, series for 1Y); breadth (up, down, unchanged); movers lists (gainers, losers, delivery spikes, most news), each row a `StockRow`; treemap rows (symbol, market_cap, ret_1d); sentiment (last session counts, 14 days of daily counts, most covered); model status (beats_baseline, test and baseline direction accuracy, top estimates) |
| `GET /api/stocks` | `StockRow[]`: symbol, ticker, name, close, ret_1d, ret_1w, ret_1m, ret_1y, excess_1m, rsi_14, delivery_pct, delivery_spike (bool), sentiment_7d {bullish, bearish, neutral, avg}, model {predicted_return, beats_baseline} \| null, pe, market_cap, volatility_20d, pos_52w, spark_30 (closes), plus a shared `nifty_spark_30` |
| `GET /api/stocks/{symbol}` | header fields; session block; technicals; model (all `gold_predictions` columns); fundamentals (+ period); sentiment_7d daily |
| `GET /api/stocks/{symbol}/history?from=&to=` | daily bars `{date, open, high, low, close, volume, delivery_pct, delivery_spike, avg_sentiment, news_count}` |
| `GET /api/index/nifty50/history?from=&to=` | daily `{date, close}` (from `^NSEI`) |
| `GET /api/funds` | `FundRow[]`: code, name, nav, nav_date, ret_1d, ret_1m, ret_6m, ret_1y, cagr_3y \| null, spark_30 |
| `GET /api/funds/{code}` · `/nav?from=&to=` | header + returns table + drawdown; daily `{date, nav}` |
| `GET /api/news?symbols=&sentiment=&source=&from=&to=&cursor=` | `{ items: [{id, published_at_ist, source, headline, url, snippet, symbols[], sentiment_label, sentiment_compound}], next_cursor, summary {counts, daily[], most_covered[]} }` |
| `GET /api/search?q=` | stocks and funds matches (symbol or code, name, close or NAV, ret_1d) |
| `GET/PUT /api/me/state/{key}`, where key is `watchlist`, `layouts`, `formulas`, `prefs` or `drawings:<SYMBOL>` | the user's saved state (§11.2), versioned, with 409 on conflict |
| `POST /api/chat` | exists; for the Assistant plan |

- **Symbols:** the warehouse `ticker` is `RELIANCE.NS`, and the UI's URL `symbol` is `RELIANCE`. The index `^NSEI` is presented as *NIFTY 50*.
- **Weekly and monthly bars:** the UI aggregates them from daily bars.

## 11. Auth and saved state

### 11.1 Signing in with the Data workspace account

- **How it works:** the workspace's `finaimine_session` cookie is scoped to the host name, not the port. So when the UI, FinAiMine-AI and the workspace are reached at **the same host name** (e.g. `http://casaos.local:<port>`), the browser sends the cookie to FinAiMine-AI too, and SameSite=Strict is satisfied because the site is the same.
- **FinAiMine-AI** forwards that one cookie to the workspace's `GET /api/whoami`. It caches the verdict for 30s, keyed by the cookie's SHA-256, never the cookie itself. This mirrors `jupyter_auth.py`.
  - All roles (reader and up) are allowed.
  - Anything else gets a 401.
- **The UI** calls FinAiMine-AI with `credentials: 'include'`. FinAiMine-AI must replace `allow_origins=["*"]` with the explicit UI origin and set `allow_credentials=True`.
- **Sign in:** a link to `${WORKSPACE_URL}/login?next=${UI_URL}`. The workspace doesn't support `next` today, so a small Data-repo change adds it, with `next` accepted only from a configured allowlist of origins. Until then the user returns to the UI by hand.
- **Sign out:** the workspace's logout is a CSRF-protected POST, so the UI's *Sign out* opens the workspace's `/account` page. A proper sign-out round trip is a Data-repo follow-up.
- **The UI never shows a password field.**
- **Dev mode:** `VITE_AUTH_MODE=dev` skips `/api/me` and uses a fixed `dev` user. A production build (every `vite build`, whatever its mode is called) must fail if `VITE_AUTH_MODE=dev` is set, unless the data is sample (`VITE_DATA_MODE=sample`: the fixture build the end-to-end tests use). This is checked in `vite.config.ts` through `assertBuildAllowed` (`src/buildGuard.ts`). Local development normally uses it, because `localhost` and the server have different host names, so the workspace cookie can't reach a local dev server.

### 11.2 Saved state

- **`PrefsStore` interface:** `get` and `put` for watchlist, layouts (default, named, per-stock), drawings per symbol, formulas, and UI prefs (sidebar and dock state per width band, *Show explanations*, screener columns, recent searches).
- **v1 implementation:** `localStorage`, namespaced `finaimine:<username>:<key>`, with a schema version field per key. On every read, `prefs` and `formulas` are made whole by `normalisePrefs` / `normaliseFormulas` (`src/lib/prefs/normalise.ts`) and layouts by `normaliseLayouts`: a missing or wrongly typed field takes its default, and an item that cannot be used is dropped. Normalising on read is the gate; there is no migration step and the wire format is unchanged. A root error boundary catches whatever a bad value still breaks. Known limit: saved state doesn't follow a user to another browser or device until v2.
- **v2 implementation:** FinAiMine-AI `/api/me/state/{key}`, backed by a small SQLite file in the AI repo keyed by username.
  - **First load:** if the server is empty and local data exists, it is uploaded once, then local is cleared.
- The UI never assumes which store is active; the choice is made in one place.

## 12. States and edge cases (all pages)

| Situation | What the UI does |
|---|---|
| Loading | Skeletons in the final layout (table rows, chart axis frame, dock rows); no spinners in content; no layout shift when data lands |
| Empty | Teach the next action (watchlist, filters, news) |
| Missing value | `—` + reason tooltip; never 0 |
| Stale data | Top-bar pill turns `--gold-deep` with the date of the last session (§7.1) |
| Short history | Unavailable ranges disabled with the reason; indicators needing more bars than exist show "needs N sessions" in their legend |
| Non-trading days | No gaps drawn for weekends or holidays (category axis by session) |
| News without a stock | Shown in the feed, with no chips |
| Long names | Company and scheme names truncate with an ellipsis and full text on hover/focus; never overflow table cells |
| API error on one panel | That panel shows its own error and retry; the rest of the page still works |
| Sample mode | Ribbon on every page (§7.1); sample data uses Nifty 50 names and is generated from a fixed seed |

## 13. Accessibility

- Contrast as in §6.1. All text passes AA on every surface, and control outlines use `--border-control` (3:1).
- **Focus:** a visible ring on every control, `2px --gold-bright` with a 2px offset (inherited).
- **Keyboard:** everything works from the keyboard, with one exception: drawing new shapes needs a pointer (choosing anchor points without one is not designed). Existing drawings can be selected, restyled and deleted from the keyboard (§9.2). Menus, popovers and the palette use accessible primitives (§14), with a focus trap only in the overlay dock drawer and the palette.
- **Up/down** is never colour-only (§6.1).
- **Charts** have the table alternative and the live region (§9.6). Sparklines are decorative (`aria-hidden`), and the figures beside them carry the meaning.
- **Motion:** honours `prefers-reduced-motion`. No flashing.
- **Zoom:** works up to 200% without loss. At narrow widths the bottom bar layout takes over.

## 14. Technical decisions (my calls; correct any)

| Area | Choice | Why |
|---|---|---|
| Routing | React Router (`BrowserRouter` with `<Routes>`, not a data router) | Real URLs for every page, filter state in the query string |
| Data fetching | TanStack Query v5 | Caching across pages, per-panel loading and error states, retry |
| Accessible primitives | Radix UI (Popover, Tooltip, DropdownMenu, Tabs, ToggleGroup, Collapsible) + `cmdk` for the palette | Unstyled, so the world stays ours; keyboard and ARIA handled |
| Charts | `klinecharts` v10 for stock and fund charts; hand-written SVG for sparklines, breadth bar and treemap | One engine for the heavy charts; tiny SVG for small ones |
| Styling | `src/styles/tokens.css` (§6) + CSS Modules per component; no Tailwind, no CSS-in-JS | Parity with the workspace's plain-CSS tokens |
| Icons | `lucide-react` (already installed), stroke 1.5 + custom SVGs for drawing tools | One consistent icon family |
| Toasts | `sonner` (one `Toaster`, styled with tokens) | Small, accessible |
| Tests | Vitest + Testing Library (units: formatters, formula engine, prefs store, components); Playwright smoke tests per page | The formula engine and formatters must be exact |
| Fonts | System stack only; remove the Google Fonts link | Matches the workspace; nothing to load |
| React | Stay on 18 | No need to upgrade for this work |

**Folders**

```
src/
  app/            router, providers, shell (TopBar, Sidebar, Dock, BottomBar, AuthGate)
  pages/          Markets, Stocks, Stock, Funds, Fund, News, Assistant, SignIn, NotFound
  features/
    chart/        ChartWorkspace, Toolbar, DrawingBar, Legend, indicators/, compare, layouts
    formula/      tokenizer, parser, evaluator, FormulaPanel
    watchlist/    WatchlistDock, store hooks
    search/       CommandPalette
    glossary/     terms.ts, Explain popover
  data/           api client, contract types, query hooks, sample fixtures
  lib/            format (₹, en-IN, lakh/crore, dates IST), prefs store
  styles/         tokens.css, base.css
```

**Env:** `VITE_API_URL` (exists), `VITE_WORKSPACE_URL`, `VITE_DATA_MODE` (`api` | `sample`), `VITE_AUTH_MODE` (`session` | `dev`).

**The current `src/` is replaced, not restyled.** Its components, `index.css`, `types.ts` and `services/api.ts` (US mock data, confidence %) are deleted once their replacements exist. Nothing is carried over except as reference for what the old backend calls returned.

**Delivery spike:** the UI reads a boolean `delivery_spike` from the API. FinAiMine-AI decides the threshold from the Data repo's `delivery_spike` column and documents it, and the glossary entry quotes that rule.

## 15. Cross-repo dependencies

The UI can be built and demonstrated end to end in sample mode before any of these land.

| Repo | Change | Blocks |
|---|---|---|
| FinAiMine-AI | Session check via workspace `/api/whoami`; CORS with credentials and explicit origins | real sign-in |
| FinAiMine-AI | Endpoints and rules in §10 (nulls not zeros, `as_of`, `source`, no silent fallback) | real data on every page |
| FinAiMine-AI | `/api/me/state/{key}` saved-state store | server-side saving (v2) |
| FinAiMine-Data (jobrunner) | `next` param on `/login`, allowlisted origins | returning to the UI after sign-in |
| Deployment | UI served on the same host name as the workspace and API | the shared cookie |

**Implementation plans:**
- UI: [`docs/superpowers/plans/2026-12-10-platform-ui.md`](../plans/2026-12-10-platform-ui.md)
- FinAiMine-AI: `FinAiMine-AI/docs/superpowers/plans/2026-12-10-platform-api.md`
- FinAiMine-Data: `FinAiMine-Data/docs/NEW_PLAN_08_PLATFORM_LOGIN_RETURN.md`

## 16. How the build is verified (impeccable + skills)

- **Before any UI edit:** load `impeccable` and read its `reference/craft-floor.md`.
- **Charts and data colours:** the `dataviz` skill, including validating the series palette.
- **Per page:** capture screenshots at 1440, 1280, 1024 and 390 wide with the built-in browser.
- **Stress tests:**
  - `break-ui` with long names, missing fields, 0 and 500 watchlist items, 3 years vs 3 months of history;
  - `fix-layout-shift`;
  - `better-accessibility`.
- **Copy:** `better-writing` and `humanizer:humanizer` on the glossary and empty-state copy.
- **Finish:** the impeccable finish review against §5's direction contract. Then DESIGN.md and `.impeccable/design.json` are written by the documenter from the built world.

## 17. Later ideas (not in this design)

- SIP / "what if I'd invested" calculator on fund and stock pages.
- Price and delivery-spike alerts.
- Watchlist groups.
- Fund categories, AUM and expense ratio, once the warehouse has them.
- AI brief on Markets, once the Assistant plan lands.

## 18. Calls I made (please check)

1. **One right dock with tabs** (Watchlist / Details / News), not a dock *plus* a details panel.
2. Gold for the security, silver for the market (the signature move), and **hollow up-candles**.
3. **The system font stack** (same as the workspace), not a new typeface.
4. **Hide model estimates** when the model doesn't beat its baseline.
5. **Default chart:** Candles, 6M, Delivery % pane, ◆ spike markers.
6. **Saved state** lives in the browser per user first, then moves to the server when FinAiMine-AI adds `/api/me/state/{key}`.
7. **Formulas** use our own parser (no `eval`, no third-party expression library).
8. **Explanations** on by default, and can be switched off.
9. **Assistant nav item** was disabled with `SOON` until it was built; it is now a link, with a `WORKING` chip while an answer is written elsewhere.
10. **Library choices** in §14 (React Router, TanStack Query, Radix, cmdk, sonner, Vitest, Playwright).

## 19. Left to the builder

- Exact pixel values not listed here, provided they come from the token scales in §6.
- Skeleton shapes, tooltip delays (≈400ms open, 0 close), and drag-reorder details.
- Which KLineChart built-ins appear under *More*.
- Internal component boundaries within the folder layout.
- The seed and generator for sample fixtures (labelled synthetic, Nifty 50 names, deterministic).
