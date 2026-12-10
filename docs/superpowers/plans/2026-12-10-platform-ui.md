# FinAiMine Platform UI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace this repo's UI with the multi-page FinAiMine platform. It covers Markets, Stocks, a stock chart workspace (indicators, drawings, formulas, compare), Funds, News and an Assistant placeholder. It uses the Black/Gold/Silver world shared with the Data workspace.

**Architecture:**
- **Shell:** a React Router app with a shell (top bar, a sidebar that collapses to an icon rail, a tabbed right dock).
- **Data:** every page reads through one `DataSource` interface. It is backed either by FinAiMine-AI over HTTP or by a deterministic sample generator, so the whole UI can be built and reviewed before the backend lands.
- **Saved state:** saved per user through one `PrefsStore` interface (browser or server).
- **Charts:** KLineChart sits behind a small `ChartEngine` adapter. Everything the engine doesn't own (aggregation, ranges, layouts, formulas) is pure, test-first TypeScript.

**Tech Stack:**
- React 18, Vite 5, TypeScript 5, React Router 7, TanStack Query 5, Radix UI primitives, cmdk, klinecharts 10, sonner, lucide-react.
- Tests: Vitest with Testing Library (jsdom), and Playwright with @axe-core/playwright.

**Spec:**
- Design: [`docs/superpowers/specs/2026-12-10-platform-ui-design.md`](../specs/2026-12-10-platform-ui-design.md)
- API contract: [`docs/superpowers/specs/2026-12-10-platform-api-contract.md`](../specs/2026-12-10-platform-api-contract.md)
- Product record: [`PRODUCT.md`](../../../PRODUCT.md)

Read all three before any task. Section numbers below (§) refer to the design.

## Global Constraints

**Design rules**
- **Before editing any UI file:** load the `impeccable` skill and read its `reference/craft-floor.md`. **Before any chart or data colour:** load the `dataviz` skill.
- **Anti-goals (§2):** no `backdrop-filter`, glows, gradient text, purple/cyan, pulsing dots, emoji in chrome, cards inside cards, or hero banners.
- **Fonts:** none are loaded. Use the system stack `system-ui, -apple-system, "Segoe UI", Roboto, Ubuntu, sans-serif`. Mono `ui-monospace, "Cascadia Code", "JetBrains Mono", Consolas, monospace` appears **only** in the formula editor.
- **Tokens (§6.1):**

  | Token | Value |
  |---|---|
  | `--bg` | `#0B0B0C` |
  | `--surface` | `#141416` |
  | `--surface-2` | `#1C1D20` |
  | `--border` | `#2C2E33` |
  | `--border-control` | `#6A6E75` |
  | `--platinum` | `#E5E4E2` |
  | `--silver` | `#C0C0C0` |
  | `--silver-dim` | `#8A8D91` |
  | `--gold` | `#D4AF37` |
  | `--gold-bright` | `#F1D27A` |
  | `--gold-deep` | `#A8862B` |
  | `--up` | `#6FBF73` |
  | `--down` | `#E0605E` |

- **Series palette** (in order): `#6E9BD1`, `#C97B4E`, `#B27CC8`, `#8FC1CF`. Gold, silver, up and down are never assigned to user series.
- **Type scale (§6.2):** 11/16, 12/16, 14/20, 16/24, 20/28, 24/32, 32/40. Weights 400, 500 and 600 only; 700 only in the wordmark. Use `font-variant-numeric: tabular-nums` on all figures.
- **Radius:** 10 for panels, 8 for buttons, 6 for inputs and chips, 999 for pills.
- **Spacing:** steps of 4, 8, 12, 16, 20, 24, 32, 48.
- **Overlay shadow:** `0 8px 24px rgb(0 0 0 / 0.5)` on overlays only.
- **Motion:** 150–200 ms `cubic-bezier(0.2, 0, 0, 1)`, for state changes only. Under `prefers-reduced-motion`, nothing animates.
- **Focus:** a `2px solid var(--gold-bright)` outline with a 2px offset on every control.
- **Up/down:** figures are always signed with U+2212 for minus. Tables and the watchlist add ▲/▼. Up candles are hollow and down candles filled.
- **Gold** means only the security in focus, the selection or the primary action. **Silver lines** mean only the Nifty 50 or a reference (§5 signature).
- **Missing:** shown as `—` in `--silver-dim`, with a tooltip giving the reason. Never `0`.

**Layout and behaviour**
- **Breakpoints (§7.4):** ≥1440 `wide`, 1200–1439 `desktop`, 960–1199 `compact`, <960 `mobile`.
- **Shortcuts:** `Ctrl K`/`⌘K` and `/` (search), `Ctrl B` (sidebar), `Ctrl .` (dock), `Alt T`/`Alt H`/`Alt F` (drawing), `Esc`, `Del`, `Ctrl Z`/`Ctrl Y`. **None fires while focus is in a text field**, except `Esc` and `Ctrl K`.

**Env and data**
- `VITE_API_URL`, `VITE_WORKSPACE_URL`, `VITE_DATA_MODE` = `api|sample`, `VITE_AUTH_MODE` = `session|dev`, `VITE_PREFS` = `server|local` (defaults: `server` in api mode, `local` in sample mode).
- A production build with `VITE_AUTH_MODE=dev` must fail.
- **Sample mode** shows the ribbon `SAMPLE DATA — not real prices` on every page.

**Code rules**
- Imports at the top of every module, with no inline or dynamic `import()` (the owner's rule).
- Commits are `type(scope): summary`. Tests: `npx vitest run` (unit) and `npx playwright test` (e2e, against `vite preview` in sample mode).

**Fixed copy** (use verbatim):
- *"Sign in with your FinAiMine account"* · *"Accounts are created by your FinAiMine admin."*
- *"Can't reach FinAiMine right now. Nothing is shown rather than old numbers."*
- *"Your watchlist is empty. Star ☆ any stock or fund to keep it here."*
- *"FinAiMine doesn't track {X}. It tracks the Nifty 50."*
- *"The model doesn't beat a 'no change' guess right now. Its estimates are hidden."*
- *"Doesn't beat a 'no change' guess. Treat as noise."*
- *"Not financial advice."*
- *"Nifty 50 for reference, not this fund's benchmark"*
- *"Drawing tools need a larger screen."*
- *"Coming in a later release"*
- *"There's no page at {path}."*

## Review Focus

1. **Very long names** (e.g. *"Aditya Birla Sun Life Nifty Midcap 150 Index Fund – Direct Plan – Growth"*) in tables, the dock, page headers and the palette. Expect one line, an ellipsis, the full text on hover or focus, and no layout overflow. Pinned in Task 7 (`DataTable truncates long text and exposes it`) and Task 24 (break-ui pass).
2. **Nulls in sorted columns.** Expect nulls last in both sort directions, never sorted as 0. Task 7 (`sorts nulls last ascending and descending`).
3. **Saved state that is corrupt or from an older schema** (bad JSON in `localStorage`, `version` 0). Expect defaults, no crash, and the bad value overwritten on the next save. Task 4 (`falls back to defaults on corrupt or old data`).
4. **The same watchlist edited in two tabs** (server 409). Expect the second edit re-applied on top of the server's value, with no lost item. Task 4 (`re-applies the update after a 409`).
5. **Typing in the formula editor or search.** Expect letters like `/`, and `Alt T` or `Del`, to go into the text, not to trigger chart or drawing shortcuts. Task 5 (`isTypingTarget`) and Task 16 (`drawing shortcuts ignored while typing`).

---

### Task 1: Tooling, tokens and build guards

**Files:**
- Modify: `package.json` (add dependencies), `index.html` (remove the Google Fonts links; replace the favicon with the diamond logo), `vite.config.ts`, `tsconfig.json` (`"types": ["vitest/globals"]`), `.env.example`
- Create: `vitest.config.ts`, `src/test/setup.ts`, `playwright.config.ts`, `src/styles/tokens.css`, `src/styles/base.css`, `public/logo.svg` (copied from `../FinAiMine-Data/jobrunner/static/logo.svg`), `src/env.ts`, `src/env.test.ts`

**Interfaces:**
- Produces:
  - `src/env.ts` exports `env = { apiUrl: string; workspaceUrl: string; dataMode: "api" | "sample"; authMode: "session" | "dev"; prefs: "server" | "local" }`. It is parsed from `import.meta.env`, and an invalid value throws `Error("VITE_DATA_MODE must be api or sample")` (and so on).
  - CSS custom properties exactly as in Global Constraints, plus:
    - `--t-xs`…`--t-2xl` font sizes and line heights;
    - `--space-1`…`--space-8`;
    - `--radius-panel`, `--radius-btn`, `--radius-input`;
    - `--shadow-overlay`;
    - `--ease`, `--dur`.

**Dependencies**
- Runtime: `react-router-dom@^7 @tanstack/react-query@^5 @radix-ui/react-popover @radix-ui/react-tooltip @radix-ui/react-dropdown-menu @radix-ui/react-tabs @radix-ui/react-toggle-group @radix-ui/react-collapsible cmdk@^1 klinecharts@^10 sonner`
- Dev: `vitest @testing-library/react @testing-library/user-event @testing-library/jest-dom jsdom @playwright/test @axe-core/playwright`

**Steps**

- [ ] **Step 1: Install the dependencies listed above.**
- [ ] **Step 2: Write failing tests** in `src/env.test.ts`, calling a pure `parseEnv(raw: Record<string, string | undefined>)` that `env.ts` exports:
  - `defaults api mode`: `{}` gives `dataMode "api"`, `authMode "session"`, `prefs "server"`.
  - `sample mode defaults prefs to local`
  - `rejects unknown data mode`
- [ ] **Step 3: Run** `npx vitest run src/env.test.ts`. Expect FAIL.
- [ ] **Step 4: Implement.**
  - `env.ts`.
  - `vite.config.ts`: in `defineConfig(({ mode }) => …)`, `loadEnv`. If `mode === "production"` and `VITE_AUTH_MODE === "dev"`, throw `Error("VITE_AUTH_MODE=dev can't be used in a production build")`.
  - `tokens.css` and `base.css`: body `--bg`/`--platinum`, 14px/20; the focus ring; `.num` tabular; scrollbar colours `--border-control` on `--surface`; reduced-motion block.
  - Vitest uses jsdom with setup `@testing-library/jest-dom/vitest`.
  - Playwright `webServer: { command: "npm run build -- --mode sample && npx vite preview --port 4173", port: 4173 }`, with projects `desktop` (1440×900) and `mobile` (390×844).
  - `package.json` scripts `test`, `test:e2e`.
  - `.env.sample`: `VITE_DATA_MODE=sample`, `VITE_AUTH_MODE=dev`. This applies only to the `sample` mode, never to production.
- [ ] **Step 5: Run** `npx vitest run`. Expect PASS. Then `VITE_AUTH_MODE=dev npx vite build` (run in a POSIX shell, so in PowerShell use `$env:VITE_AUTH_MODE="dev"; npx vite build`). Expect it to fail with the message above.
- [ ] **Step 6: Commit.** `chore(ui): test tooling, design tokens and build guards`

### Task 2: Formatters (Indian conventions)

**Files:**
- Create: `src/lib/format.ts`, `src/lib/format.test.ts`

**Interfaces:**
- Produces (every function returns `"—"` for `null`/`undefined`/`NaN`):

  | Function | Output |
  |---|---|
  | `inr(v, dp = 2)` | `₹2,941.10`, `₹1,23,456.78` |
  | `inrBig(v)` | ≥ 1e7 → crore (0 dp at ≥ 1000 Cr, else 2 dp) `₹19,84,512 Cr`, `₹42.60 Cr`; ≥ 1e5 → lakh 1 dp `₹42.6 L`; else `inr` |
  | `shares(v)` | `1.24 Cr`, `38.5 L`, `9,800` |
  | `level(v)` | `24,310.45` |
  | `navFmt(v)` | `₹86.4312` |
  | `pct(v)` | `+1.24%`, `−0.81%` (U+2212), `0.00%` |
  | `pts(v)` | `+0.82 pts` |
  | `num(v, dp)` | en-IN grouping |
  | `sessionDate("2026-12-09")` | `Wed 9 Dec 2026` |
  | `shortDate(…)` | `9 Dec` |
  | `newsTime("2026-12-09T18:42:00+05:30")` | `9 Dec, 18:42 IST` (always IST) |
  | `direction(v)` | `"up" \| "down" \| "flat" \| "none"` |

**Steps**

- [ ] **Step 1: Write failing tests** asserting every example in the table, plus:
  - `inrBig(1.9845e13) === "₹19,84,500 Cr"`
  - `pct(-0.814) === "−0.81%"`
  - `pct(null) === "—"`
  - `newsTime` of a UTC timestamp `2026-12-09T13:12:00Z` gives `"9 Dec, 18:42 IST"`
- [ ] **Step 2: Run them and see them fail.** Implement with `Intl.NumberFormat("en-IN")` and `Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata" })`. Run `npx vitest run src/lib`. Expect PASS.
- [ ] **Step 3: Commit.** `feat(ui): Indian money, number and date formatters`

### Task 3: Contract types, data sources and query hooks

**Files:**
- Create: `src/data/contract.ts`, `src/data/errors.ts`, `src/data/source.ts`, `src/data/http.ts`, `src/data/http.test.ts`
- Create: `src/data/sample/universe.ts` (50 Nifty symbols and names, 8 fund codes and names; labelled synthetic), `src/data/sample/generate.ts`, `src/data/sample/sample.test.ts`
- Create: `src/data/queries.ts`

**Interfaces:**
- Produces:
  - `contract.ts`: TS types named exactly as in the contract, plus `NewsQuery` and `DateRange = { from?: string; to?: string }`.
  - `errors.ts`: `AuthError`, `UnavailableError`, `NotFoundError` (with `.detail`), `ConflictError<T>` (with `.value` and `.version`).
  - `source.ts`, the `DataSource` interface:
    - `me(): Promise<Me>`
    - `overview(): Promise<MarketOverview>`
    - `stocks(): Promise<StocksResponse>`
    - `stock(symbol): Promise<StockDetail>`
    - `stockHistory(symbol, range?): Promise<StockHistory>`
    - `niftyHistory(range?): Promise<IndexHistory>`
    - `funds(): Promise<FundsResponse>`
    - `fund(code): Promise<FundDetail>`
    - `fundNav(code, range?): Promise<FundNav>`
    - `news(q: NewsQuery & { cursor?: string }): Promise<NewsResponse>`
    - `search(q: string): Promise<SearchResponse>`
  - `source.ts` also exports `dataSource: DataSource`, picked once from `env.dataMode`. When `env.authMode === "dev"`, `me()` returns `{ username: "dev", role: "admin" }`.
  - `http.ts: createHttpSource(baseUrl: string, fetchFn = fetch): DataSource`:
    - `credentials: "include"`;
    - 401 → `AuthError`;
    - 404 → `NotFoundError(detail)`;
    - network error or 5xx → `UnavailableError`.
  - `generate.ts: createSampleSource(seed = 20261209): DataSource`. It is deterministic (mulberry32), obeys the contract, and **deliberately includes**:
    - one stock with no delivery data;
    - one stock whose latest close is `null`;
    - one fund with under 3 years of history;
    - one 70-character fund name;
    - news with one URL linked to two stocks.
  - `queries.ts` hooks:
    - `useMe`, `useOverview`, `useStocks`, `useStock(symbol)`, `useStockHistory(symbol)`, `useNiftyHistory()`, `useFunds`, `useFund(code)`, `useFundNav(code)`, `useNewsInfinite(q)`, `useSearch(q)` (enabled when `q.trim()` is non-empty);
    - `staleTime` 5 min, no retry on `AuthError` or `NotFoundError`;
    - query keys `["overview"]`, `["stock", symbol]`, and so on.

**Steps**

- [ ] **Step 1: Write failing tests** in `http.test.ts`, with a stub `fetchFn`:
  - `maps 401 to AuthError`
  - `maps 404 to NotFoundError with detail`
  - `maps network failure to UnavailableError`
  - `sends credentials include`
  - `encodes news query params` (`symbols=RELIANCE,INFY&sentiment=bullish&limit=30`)
- [ ] **Step 2: Write failing tests** in `sample.test.ts`:
  - `is deterministic for a seed` (two sources give deep-equal `stocks()`)
  - `has 50 stocks and nifty spark of 30`
  - `includes the required edge cases` (each of the five above is found)
  - `never uses 0 for missing` (no `delivery_pct === 0` on the no-delivery stock)
- [ ] **Step 3: Run them and see them fail. Implement. Run** `npx vitest run src/data`. Expect PASS.
- [ ] **Step 4: Commit.** `feat(ui): contract types, HTTP and sample data sources, query hooks`

### Task 4: Saved state per user

**Files:**
- Create: `src/lib/prefs/schema.ts`, `src/lib/prefs/store.ts`, `src/lib/prefs/usePref.ts`, `src/lib/prefs/prefs.test.ts`

**Interfaces:**
- Produces:
  - In `schema.ts`:
    - Shared types later tasks import from here: `type Band = "wide" | "desktop" | "compact" | "mobile"` and `type RangeKey = "1M" | "3M" | "6M" | "YTD" | "1Y" | "3Y" | "5Y" | "All"`.
    - `type StateKey = "watchlist" | "layouts" | "formulas" | "prefs" | `drawings:${string}``
    - `StateValue<K>`:

      | Key | Shape |
      |---|---|
      | `watchlist` | `{ items: { kind: "stock" \| "fund"; id: string }[] }` (Nifty is pinned in the UI, never stored) |
      | `layouts` | `{ default: ChartLayout; perSymbol: Record<string, ChartLayout>; named: { name: string; layout: ChartLayout }[] }` |
      | `formulas` | `{ items: SavedFormula[] }` |
      | `prefs` | `{ sidebar: Record<Band, "auto" \| "expanded" \| "rail">; dock: Record<Band, "auto" \| "open" \| "closed">; explanations: boolean; screenerColumns: string[]; recent: { kind: "stock" \| "fund"; id: string }[] }` |
      | `drawings:X` | `{ overlays: unknown[] }` |

    - `ChartLayout = { type: "candles" | "line" | "area"; range: RangeKey; interval: "D" | "W" | "M"; indicators: IndicatorConfig[]; compare: string[]; paneHeights: Record<string, number> }`
    - `IndicatorConfig = { id: string; kind: string; params: number[]; color: string | null; width: 1 | 2; visible: boolean; pane: "price" | "own" }`
    - `SavedFormula = { name: string; expr: string; plotIn: "price" | "own"; color: string; width: 1 | 2; style: "line" | "histogram" }`
    - `DEFAULTS: { [K in fixed keys]: StateValue<K> }`. Default layout: Candles, `6M`, `D`, indicators `[{ kind: "delivery_pct", pane: "own" }, { kind: "delivery_spikes", pane: "price" }]`.
    - `SCHEMA_VERSION = 1`.
  - In `store.ts`:
    - `interface PrefsStore { get<K extends StateKey>(key: K): Promise<{ value: StateValue<K> | null; version: number }>; put<K extends StateKey>(key: K, value: StateValue<K>, version: number): Promise<number> }`. `put` throws `ConflictError` with the stored value and version.
    - `createLocalStore(username: string, storage = localStorage)`: key `finaimine:<username>:<key>`, envelope `{ schema: 1, version, value }`. A corrupt or other-schema envelope reads as `{ value: null, version: 0 }`.
    - `createServerStore(apiUrl, fetchFn = fetch)` against `/api/me/state/{key}`.
    - `migrateLocalToServer(local, server, keys: StateKey[]): Promise<void>`: per key, upload if the server version is 0 and local has a value, then remove the local key.
  - In `usePref.ts`, `usePref<K>(key)` returns `[value: StateValue<K>, update: (fn: (prev: StateValue<K>) => StateValue<K>) => void, status: "loading" | "ready" | "saving" | "error"]`:
    - It applies the update optimistically and debounces `put` by 500 ms.
    - On a `ConflictError` it re-applies **the same updater functions** on top of the server value and puts again, once.
  - `PrefsProvider` picks the store from `env.prefs` and the signed-in user.

**Steps**

- [ ] **Step 1: Write failing tests** in `prefs.test.ts`, with a fake storage and a fake server:
  - `local roundtrip namespaced by user`
  - `falls back to defaults on corrupt or old data` (`"{"` and `{ schema: 0 }`)
  - `server put sends version and returns new version`
  - `re-applies the update after a 409`: the server holds `["TCS"]` v2, the client holds v1 and adds `"INFY"`; the final server value is `["TCS","INFY"]` v3.
  - `migrates local to empty server once`
  - `drawings keys accept symbols with & and -` (`drawings:M&M`, `drawings:BAJAJ-AUTO`)
- [ ] **Step 2: Run them and see them fail. Implement. Run** `npx vitest run src/lib/prefs`. Expect PASS.
- [ ] **Step 3: Commit.** `feat(ui): per-user saved state with local and server stores`

### Task 5: Shell layout, routes and old code removal

**Files:**
- Create: `src/app/App.tsx`, `src/app/routes.tsx`, `src/app/providers.tsx`
- Create: `src/app/layout/bands.ts`, `src/app/layout/bands.test.ts`
- Create: `src/app/layout/AppShell.tsx`, `src/app/layout/Sidebar.tsx`, `src/app/layout/BottomBar.tsx`, `src/app/layout/Dock.tsx`, `src/app/layout/DockContext.tsx`, plus a `*.module.css` for each
- Create: `src/lib/keys.ts`, `src/lib/keys.test.ts`
- Create: stub pages `src/pages/{Markets,Stocks,Stock,Funds,Fund,News,Assistant,Watchlist,NotFound}.tsx` (each renders its title only)
- Modify: `src/main.tsx`
- Delete: `src/App.tsx`, `src/index.css`, `src/types.ts`, `src/services/api.ts`, `src/components/*`, `src/pages/ChatPage.tsx`, `src/pages/Dashboard.tsx`, `src/pages/StockDetail.tsx`

**Interfaces:**
- Produces:
  - In `bands.ts` (`Band` comes from `src/lib/prefs/schema.ts`, Task 4):
    - `bandFor(width: number): Band`
    - `effectiveSidebar(band, pref): "expanded" | "rail" | "hidden"`
    - `effectiveDock(band, pref): "open" | "closed" | "overlay" | "page"`
    - The defaults per band are §7.4.
    - `useBand(): Band` (matchMedia).
  - In `keys.ts`:
    - `isTypingTarget(el: Element | null): boolean`: true for `input` (any text-like type), `textarea`, `select` and `[contenteditable]`.
    - `useShortcut(combo: string, handler, opts?: { allowInFields?: boolean })`
  - In `DockContext.tsx`:
    - `useDockSlot(slot: { details?: ReactNode; news?: ReactNode; defaultTab?: DockTab })`: pages register extra tabs; the slot is cleared on unmount.
    - `type DockTab = "watchlist" | "details" | "news"`
  - Routes: `/`, `/stocks`, `/stocks/:symbol`, `/funds`, `/funds/:code`, `/news`, `/assistant`, `/watchlist` (mobile), `*`.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `bands.test.ts`: `bandFor(1440)` is `"wide"`, `bandFor(1439)` is `"desktop"`, `bandFor(1199)` is `"compact"`, `bandFor(959)` is `"mobile"`. Defaults per band: wide/auto gives expanded + open; desktop gives rail + open; compact gives rail + closed; mobile gives hidden + page. A manual `"expanded"` on desktop gives expanded.
  - `keys.test.ts`: `isTypingTarget` is true for `<input type="text">`, `<textarea>` and `contenteditable`, and false for `<button>` and `<input type="checkbox">`.
- [ ] **Step 2: Run them and see them fail. Implement the pure parts. Run.** Expect PASS.
- [ ] **Step 3: Build the shell** per §7.2–§7.4:
  - **Sidebar:** sections `EXPLORE`/`ASK`, a 3px gold left border on the active item, icons at lucide 18/1.5, a collapse button and `Ctrl B`.
  - **Assistant item:** disabled, with `SOON` and the tooltip *"Coming in a later release"*.
  - **Dock:** 320px open; a 36px strip when collapsed; overlay mode with a focus trap and `Esc`; `Ctrl .`.
  - **Bottom bar** on mobile.
  - **Persistence:** sidebar and dock choices go to `prefs.sidebar[band]` / `prefs.dock[band]`.
  - **Clean-up:** delete the old files.
- [ ] **Step 4: Verify.** `npx vitest run` passes. `npx tsc --noEmit` is clean. `npm run dev -- --mode sample` shows the shell, and resizing across 1440, 1200, 960 and 390 changes it as in §7.4. Screenshot each band with the built-in browser.
- [ ] **Step 5: Commit.** `feat(ui): app shell with collapsible sidebar, tabbed dock and routes; remove old UI`

### Task 6: Top bar, sign-in gate and error pages

**Files:**
- Create: `src/app/layout/TopBar.tsx`, `src/app/auth/AuthGate.tsx`
- Create: `src/pages/SignIn.tsx`, `src/pages/Unavailable.tsx`
- Create: `src/lib/freshness.ts`, `src/lib/freshness.test.ts`
- Modify: `src/pages/NotFound.tsx`

**Interfaces:**
- Consumes: `useMe`, `useOverview` (for `as_of`), `env`.
- Produces:
  - `weekdaysBetween(fromIso: string, today: Date): number`: Mon–Fri dates strictly between `fromIso` and today's IST date.
  - `isStale(asOf: string, today: Date): boolean`: `weekdaysBetween ≥ 1`. NSE holidays aren't known, so a holiday can show the notice a day early. Note this in a comment.
  - `<AuthGate>`: `AuthError` → `<SignIn/>` (its button goes to `${env.workspaceUrl}/login?next=${encodeURIComponent(location.href)}`); `UnavailableError` → `<Unavailable/>` with *Try again*.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `freshness.test.ts`: as of Wed 2026-12-09, today Thu 2026-12-10 is not stale; Fri 2026-12-11 is stale; as of Fri 2026-12-11, today Mon 2026-12-14 is not stale (the weekend is skipped).
  - Component tests (Testing Library):
    - `shows sign-in on AuthError` (with the fixed copy);
    - `sign-in links to the workspace login with next`;
    - `shows unavailable copy on UnavailableError`;
    - `NotFound names the path`.
- [ ] **Step 2: Run them and see them fail. Implement** the top bar per §7.1:
  - wordmark;
  - search trigger (opens the palette from Task 10; until then a no-op button with `aria-keyshortcuts="Control+K"`);
  - freshness pill (`--gold` dot; stale → `--gold-deep` text and border with *"Data from {date} · update hasn't run"*);
  - user menu (Radix DropdownMenu): name · role, *Open Data workspace*, *Show explanations* switch, *Reset layout*, *Account* and *Sign out* (both open `${workspaceUrl}/account`);
  - the sample ribbon;
  - the silver hairline under the bar.
- [ ] **Step 3: Run** `npx vitest run`. Expect PASS.
- [ ] **Step 4: Commit.** `feat(ui): top bar, sign-in gate, freshness and error pages`

### Task 7: Display primitives

**Files:**
- Create in `src/components/`: `Change.tsx`, `Sparkline.tsx`, `DataTable.tsx`, `Skeleton.tsx`, `EmptyState.tsx`, `PanelError.tsx`, `ToggleChip.tsx`, `Segmented.tsx`, `Missing.tsx`, `Star.tsx`, each with a `.module.css`
- Create: `src/components/components.test.tsx`

**Interfaces:**
- Produces:
  - `<Change value pct? pts? glyph?>`: the signed text from `format`, coloured by `direction`, ▲/▼ when `glyph`.
  - `<Sparkline values niftyValues? width height>`: gold 1.5px plus silver 1px rebased to the same start, `aria-hidden`; it renders the Nifty line only when `width ≥ 96`.
  - `<DataTable<Row> columns rows getKey onRowActivate sort onSortChange>`:
    - `Column = { id; header: ReactNode; cell(row); sortValue?(row): number | string | null; align?: "left" | "right"; width?: string }`;
    - sortable headers with `aria-sort`;
    - nulls last in both directions;
    - row activation by click or `Enter`;
    - long text cells truncate with `title`.
  - `<Segmented>` (Radix ToggleGroup) and `<ToggleChip pressed onPressedChange>`.
  - `<Missing reason>` renders `—` with a tooltip.
  - `<PanelError error onRetry dataUpdatedAt?>`: with no cached data it shows the *"Can't reach FinAiMine right now…"* copy and *Try again*. When the query still holds data from this session, the data stays and a line *"As of your last successful load, {HH:MM}"* (IST) sits above it (§8.9).
  - `<Star kind id>` toggles the watchlist (wired in Task 9; here it takes `on`/`onToggle` props).

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `Change renders signed percent with glyph and up colour class`
  - `Change renders — for null`
  - `Sparkline omits nifty line under 96px`
  - `DataTable sorts nulls last ascending and descending`
  - `DataTable truncates long text and exposes it` (has `title`, computed `text-overflow: ellipsis` class)
  - `DataTable activates row on Enter`
  - `PanelError keeps cached data and shows last-load time`
  - `headers expose aria-sort`
- [ ] **Step 2: Run them and see them fail. Implement. Run.** Expect PASS.
- [ ] **Step 3: Commit.** `feat(ui): change, sparkline, sortable table and other primitives`

### Task 8: Explain on demand (glossary)

**Files:**
- Create: `src/features/glossary/terms.ts`, `src/features/glossary/Explain.tsx`, `src/features/glossary/glossary.test.tsx`

**Interfaces:**
- Produces:
  - `type TermId` is the union of §8.8's terms (snake_case, e.g. `"rsi_14"`, `"delivery_spike"`, `"vs_nifty"`).
  - `TERMS: Record<TermId, { label: string; meaning: string; read?: (v: number) => string }>`
  - `<Explain term value?>{children}</Explain>`: the label gets a dotted underline (hidden when `prefs.explanations` is false). A Radix Popover opens on hover (400 ms), focus or tap, showing the meaning plus `read(value)`.
- **Copy:**
  - Write it in plain words, then run the `better-writing` and `humanizer:humanizer` skills over `terms.ts`.
  - The `delivery_spike` text quotes the contract rule: *"Delivery % at least 1.5 times its 20-session average."*
  - The `model_estimate` text ends with *"Not financial advice."*

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `every TermId has meaning under 200 chars`
  - `rsi read() wording at 71.2 mentions 70`
  - `popover opens on focus and closes on Escape`
  - `underline hidden when explanations are off but popover still reachable by focus`
- [ ] **Step 2: Run them and see them fail. Implement and write the copy. Run.** Expect PASS.
- [ ] **Step 3: Commit.** `feat(ui): explain-on-demand popovers and glossary`

### Task 9: Watchlist

**Files:**
- Create: `src/features/watchlist/useWatchlist.ts`, `src/features/watchlist/WatchlistPanel.tsx`, `src/features/watchlist/watchlist.test.tsx`
- Modify: `src/app/layout/Dock.tsx` (Watchlist tab content), `src/pages/Watchlist.tsx` (mobile), `src/components/Star.tsx`

**Interfaces:**
- Consumes: `usePref("watchlist")`, `useStocks`, `useFunds`, `useOverview` (for the Nifty row).
- Produces: `useWatchlist(): { items; has(kind, id); toggle(kind, id); move(index, delta); remove(kind, id) }`.
- **Behaviour (§7.3):**
  - The Nifty row is pinned first.
  - Rows can be dragged to reorder, and the row menu has *Move up* and *Move down*.
  - *+ Add* renders here but is wired to the palette in Task 10.
  - The empty state uses the fixed copy and suggests the 3 largest stocks by `market_cap`.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `toggle adds then removes`
  - `nifty row always first and not removable`
  - `move up/down reorders via keyboard menu`
  - `empty state shows copy and three largest by market cap`
  - `row shows — for null close`
- [ ] **Step 2: Run them and see them fail. Implement. Run.** Expect PASS.
- [ ] **Step 3: Commit.** `feat(ui): watchlist dock tab with pinned Nifty 50`

### Task 10: Command palette

**Files:**
- Create: `src/features/search/CommandPalette.tsx`, `src/features/search/palette.test.tsx`
- Modify: `src/app/layout/TopBar.tsx`

**Interfaces:**
- Consumes: `useSearch`, `useWatchlist`, `usePref("prefs").recent`.
- Produces: `openPalette(mode?: "go" | "add")`, exported from a small context, and `useRecordRecent(kind: "stock" | "fund", id: string)`, which moves the item to the front of `prefs.recent` (max 5, no duplicates). Tasks 20 and 21 call it when their page mounts.
- **Behaviour (§7.5):**
  - Groups: *Index*, *Stocks*, *Funds*, *Pages*.
  - `Enter` opens; `Ctrl Enter` toggles the watchlist.
  - An empty query shows the 5 *Recent* items.
  - The no-match copy uses the counts from `useStocks`/`useFunds`.
  - `Ctrl K` works anywhere; `/` only outside text fields.
  - In `"add"` mode, `Enter` adds to the watchlist instead of navigating. Wire the watchlist's *+ Add* and the top bar's search button to `openPalette` here.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `Ctrl K opens from a text field; / does not`
  - `Enter navigates to /stocks/RELIANCE`
  - `Ctrl Enter toggles watchlist`
  - `empty query shows recent`
  - `no match copy includes counts`
  - `+ Add opens the palette in add mode and Enter adds instead of navigating`
  - `useRecordRecent keeps 5 unique items, newest first`
- [ ] **Step 2: Run them and see them fail. Implement with `cmdk`. Run.** Expect PASS.
- [ ] **Step 3: Commit.** `feat(ui): command palette for stocks, funds and pages`

### Task 11: Markets page

**Files:**
- Create: `src/features/markets/squarify.ts`, `src/features/markets/squarify.test.ts`
- Create: `src/features/markets/{NiftyPanel,Breadth,Movers,NiftyMap,SentimentPanel,ModelPanel}.tsx` (with `.module.css`) and `src/components/MiniAreaChart.tsx`
- Modify: `src/pages/Markets.tsx`

**Interfaces:**
- Consumes: `useOverview`, `useNiftyHistory`, primitives, `Explain`.
- Produces: `squarify(items: { id: string; value: number }[], rect: { x; y; w; h }): { id; x; y; w; h }[]`, the squarified treemap of Bruls, Huizing and van Wijk (lay out rows along the shorter side, adding items while the worst aspect ratio improves).
- **Layout:**
  - Follow §8.1's sketch and rules.
  - Tile colour is a diverging scale `--down` → `--surface-2` → `--up`, clipped at ±3%, and always labelled with symbol and signed %.
  - A missing `market_cap` gets the median value.
  - The model panel hides its estimates when `rows_beating === 0` and shows the fixed copy.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `squarify preserves total area` (within 1e-6)
  - `squarify keeps every tile inside rect`
  - `squarify single item fills rect`
  - `squarify ignores zero values`
- [ ] **Step 2: Run them and see them fail. Implement.** Then component tests:
  - `model panel hides estimates when none beat` (with the fixed copy)
  - `breadth bar labels counts`
  - `movers tabs switch lists`
- [ ] **Step 3: Run** `npx vitest run`. Expect PASS. In sample mode, screenshot `/` at 1440 and 390 with the built-in browser. Check it against §8.1 and the craft floor, and fix in one batch.
- [ ] **Step 4: Commit.** `feat(ui): markets page with breadth, movers, Nifty map, sentiment and model`

### Task 12: Stocks screener

**Files:**
- Create: `src/features/screener/filters.ts`, `src/features/screener/filters.test.ts`, `src/features/screener/columns.tsx`
- Modify: `src/pages/Stocks.tsx`

**Interfaces:**
- Produces:
  - `FILTERS`: `spike`, `rsi70`, `rsi30`, `above200`, `beatnifty1m`, `watchlist`, each `(row, ctx) => boolean`. A filter on a null value excludes the row.
  - `parseScreenerQuery(search: string): { q: string; f: FilterId[]; sort: { col: string; dir: "asc" | "desc" } }` and `toScreenerQuery(state): string`
- **Page:**
  - Columns per §8.2, with optional ones saved to `prefs.screenerColumns`.
  - The model column shows `<Missing reason="Model doesn't beat its baseline">` when `beats_baseline` is false.
  - Each header label is wrapped in `<Explain>` (Task 8) for its term.
  - The empty-filter copy lists the active filters' labels.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `filters combine with AND`
  - `rsi70 excludes null rsi`
  - `query roundtrip` (`?q=ad&f=spike,rsi70&s=ret_1m_pct:desc`)
  - `unknown filter ids are dropped`
- [ ] **Step 2: Run them and see them fail. Implement. Run.** Expect PASS. Screenshot `/stocks` at 1440 and 390, and fix in one batch.
- [ ] **Step 3: Commit.** `feat(ui): stocks screener with URL filters and column chooser`

### Task 13: Formula engine

**Files:**
- Create: `src/features/formula/{tokenize,parse,evaluate,compile,errors}.ts`, `src/features/formula/formula.test.ts`

**Interfaces:**
- Produces:
  - `type SeriesData = Record<"open" | "high" | "low" | "close" | "volume" | "delivery_pct" | "nifty", (number | null)[]>`
  - `class FormulaError extends Error { pos: number }`
  - `compile(src: string): { ok: true; run(data: SeriesData): (number | null)[] } | { ok: false; error: FormulaError }`
  - Also exported: `tokenize`, `parse` (Pratt; precedence low→high: comparisons, `+ -`, `* /`, `^` right-associative, unary `-`) and `evaluate`.
- **Semantics** (§9.3):
  - **Windows:** `n` must be an integer literal from 1 to 500. A window with any null, or fewer than `n` values, gives null.
  - **`ema`:** α = 2/(n+1), seeded with the SMA of the first `n` values. After a null input it outputs null and re-seeds after the gap.
  - **`rsi`:** exactly the Data repo's `etl/transform_gold.py`: gains and losses from the bar-to-bar change, each smoothed with `ewm(alpha=1/n, adjust=False, min_periods=n)` (seeded from the first change, not an SMA). After a null input it outputs null and re-seeds after the gap. Compute the test's reference array with `../FinAiMine-Data/.venv` pandas and that code.
  - **`stdev`:** the sample (n−1).
  - **`atr(n)`:** the SMA of the true range.
  - **`change` / `pct_change` / `ref`:** look back `n` bars.
  - **`if(c, a, b)`:** a null `c` gives null.
  - **Null results:** `/0`, `log(x ≤ 0)` and `sqrt(x < 0)` give null.
  - **Comparisons** give 1 or 0.
  - **No** `eval`, `new Function` or third-party parser.
- **Error copy** (verbatim):
  - `Unknown name '{x}' at character {pos}. Did you mean {best}?` (Levenshtein ≤ 2, else the sentence ends after `{pos}.`)
  - `Expected ')' at character {pos}.`
  - `{fn} needs {k} arguments: {signature}.`
  - `Length must be a whole number from 1 to 500.`
  - `Formulas are limited to 500 characters.`

**Steps**

- [ ] **Step 1: Write failing tests** with literal arrays:
  - `sma(close,3)` on `[1,2,3,4,null,6,7,8]` gives `[null,null,2,3,null,null,null,7]`.
  - `ema(close,3)` on `[1,2,3,4,5]` gives `[null,null,2,3,4]`.
  - `rsi(close,14)` matches a pandas-computed reference array (written into the test, computed once with the Data repo's formula).
  - `(close - sma(close,2)) / 2` element-wise.
  - `2^3^2` is 512.
  - `-2^2` is −4.
  - `close > 2` gives 0/1.
  - `if(close > 2, close, 0)`
  - `1/0` is null.
  - `ref(close,1)` shifts.
  - `atr(2)` on known high, low and close values.
  - Error tests: `clse` gives *"Unknown name 'clse' at character 1. Did you mean close?"*; `sma(close)` gives *"sma needs 2 arguments: sma(series, length)."*; `sma(close, 2.5)` gives the length message; a 501-char string gives the limit message; `(close` gives *"Expected ')' at character 7."*
- [ ] **Step 2: Run** `npx vitest run src/features/formula`. Expect FAIL.
- [ ] **Step 3: Implement. Run.** Expect PASS.
- [ ] **Step 4: Commit.** `feat(ui): safe formula language — tokenizer, Pratt parser, evaluator`

### Task 14: Chart foundation (verify KLineChart, then the workspace)

**Files:**
- Create: `src/features/chart/KLINE_NOTES.md`, `src/features/chart/engine.ts` (the `ChartEngine` interface), `src/features/chart/kline.ts` (`createKlineEngine`)
- Create: `src/features/chart/bars.ts`, `src/features/chart/bars.test.ts`, `src/features/chart/theme.ts`, `src/features/chart/ChartWorkspace.tsx`, `src/features/chart/Toolbar.tsx` (with `.module.css`)

**Interfaces:**
- Consumes: `ChartLayout`, `IndicatorConfig`, `RangeKey` from `src/lib/prefs/schema.ts` (Task 4); `useStockHistory` (Task 3).
- Produces:
  - In `bars.ts`:
    - `type Bar = { date: string; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null; delivery_pct: number | null; delivery_spike: boolean; avg_sentiment: number | null; news_count: number | null }`
    - `aggregate(bars: Bar[], interval: "D" | "W" | "M"): Bar[]`: Mon–Sun weeks and calendar months. O is the first non-null open, H the max, L the min, C the last non-null close, V the sum. `delivery_pct` is the mean of non-null values. `delivery_spike` is true if any day spiked. `date` is the period's last session.
    - `sliceRange(bars, range): Bar[]`, measured from the last bar's date with the contract's calendar rule.
    - `rangeAvailable(bars, range): boolean`
  - In `engine.ts`: `type DrawingTool = "trend" | "ray" | "extended" | "hline" | "hray" | "vline" | "channel" | "fib" | "rect" | "text" | "measure"`, and `interface ChartEngine`:
    - `setBars(bars: Bar[]): void`
    - `setType(t: "candles" | "line" | "area"): void`
    - `addIndicator(cfg: IndicatorConfig): void`, `updateIndicator(cfg): void`, `removeIndicator(id: string): void`
    - `setCompare(series: { id: string; label: string; color: string; points: { date: string; close: number | null }[] }[]): void` (non-empty → a percent axis)
    - `startDrawing(tool: DrawingTool): void`, `getDrawings(): unknown[]`, `setDrawings(d: unknown[]): void`, `removeSelectedDrawing(): void`, `clearDrawings(): void`
    - `setDrawingsLocked(b: boolean): void`, `setDrawingsVisible(b: boolean): void`, `setMagnet(b: boolean): void`
    - `onCrosshair(cb: (p: { date: string; values: Record<string, number | null> } | null) => void): () => void`
    - `onDrawingsChange(cb: () => void): () => void`
    - `onVisibleRange(cb: (r: { from: string; to: string }) => void): () => void` (Tasks 20 and 21 use it for the *vs Nifty 50* card, the worst fall and *View as table*)
    - `moveCrosshair(delta: number): void`, `zoom(step: number): void`, `scrollToEnd(): void`, `resize(): void`, `destroy(): void`
  - `theme.ts: chartStyles(): unknown`. It builds the KLineChart styles from the CSS tokens:
    - hollow up-candles (`--up` outline) and filled `--down`;
    - grid `--border`, axis text `--silver-dim` at 11px;
    - crosshair `--silver`;
    - the last-price label reading `price · d MMM`.

**Steps**

- [ ] **Step 1: Verify the engine before writing any chart code.**
  - Install `klinecharts@^10`.
  - In a scratch file, call the API directly and record **the exact calls and names** in `KLINE_NOTES.md`:
    - init and data loading;
    - style setting;
    - creating and removing indicators in the price pane and in their own pane;
    - `registerIndicator` with extra fields per bar (or the timestamp-lookup alternative if bars can't carry extra fields);
    - every built-in overlay name for the §9.2 tools, and which of them (rectangle, text note, price-range measure) must be custom via `registerOverlay`;
    - serialising and restoring overlays;
    - a percentage y-axis;
    - crosshair events;
    - programmatic zoom and scroll.
  - **Gate:** if panes, custom indicators, Fibonacci or parallel-channel overlays, overlay restore, or a percentage axis are missing, **stop and report to the owner.** Lightweight Charts v5 is the agreed fallback, and switching needs their go-ahead. Also correct §9.1's built-in names in `KLINE_NOTES.md`.
- [ ] **Step 2: Write failing tests** in `bars.test.ts`:
  - `weekly aggregate OHLCV` (Mon–Fri bars give one bar: O of Mon, H max, L min, C of Fri, V sum)
  - `aggregate keeps nulls as nulls` (a week with all closes null has close null)
  - `monthly spike if any day spiked`
  - `sliceRange 6M uses calendar months from last bar`
  - `rangeAvailable false when history shorter`
  - `YTD starts at first session of the year`
- [ ] **Step 3: Run them and see them fail. Implement** `bars.ts`. **Run.** Expect PASS.
- [ ] **Step 4: Implement** `kline.ts`, `theme.ts`, `ChartWorkspace` (an engine lifecycle tied to a `ResizeObserver`) and `Toolbar` with:
  - ranges (unavailable ones disabled with *"Only N months of history"*);
  - D/W/M;
  - a type selector;
  - undo/redo and fullscreen.
  - Mount it temporarily on `/stocks/:symbol` with `useStockHistory`.
- [ ] **Step 5: Verify in the built-in browser** in sample mode, `/stocks/RELIANCE` at 1440:
  - hollow up-candles;
  - range switch;
  - weekly view;
  - the null-close bar shows a gap;
  - the last-price label shows the date.
  - Screenshot it.
- [ ] **Step 6: Commit.** `feat(chart): KLineChart engine adapter, bar aggregation and chart toolbar`

### Task 15: Indicators

**Files:**
- Create: `src/features/chart/indicators/catalog.ts`, `src/features/chart/indicators/finaimine.ts`, `src/features/chart/indicators/catalog.test.ts`
- Create: `src/features/chart/IndicatorMenu.tsx`, `src/features/chart/Legend.tsx`, `src/features/chart/IndicatorSettings.tsx`
- Create: `src/features/chart/layoutReducer.ts`, `src/features/chart/layoutReducer.test.ts`

**Interfaces:**
- Produces:
  - In `catalog.ts`:
    - `CATALOG: { kind: string; label: string; group: "Trend" | "Momentum" | "Volume" | "Volatility" | "FinAiMine" | "More"; defaults: number[]; paramLabels: string[]; pane: "price" | "own"; source: "builtin" | "custom" }[]`, using §9.1's table with the names from `KLINE_NOTES.md`.
    - `nextSeriesColor(used: string[]): string`: it cycles the series palette and never returns gold, silver, up or down.
  - `finaimine.ts: registerFinAiMineIndicators(): void`:
    - `delivery_pct`: own pane, bars plus a 20-session mean line;
    - `delivery_spikes`: gold ◆ markers below the candle on spike bars, tooltip *"Delivery {x}% vs 20-day average {y}%"*;
    - `news_sentiment`: own pane, histogram, counts in the tooltip;
    - `vs_nifty`: own pane, the stock/Nifty ratio rebased to 100;
    - `atr`: if it isn't built in.
  - In `layoutReducer.ts`:
    - `type LayoutAction = { type: "setType" | "setRange" | "setInterval" | "addIndicator" | "updateIndicator" | "removeIndicator" | "setCompare" | "setPaneHeight" | "reset"; … }`
    - `layoutReducer(state: ChartLayout, a: LayoutAction): ChartLayout`
    - `useUndoableLayout(initial: ChartLayout): { layout; dispatch; undo; redo; canUndo; canRedo }`, keeping 50 steps.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `addIndicator assigns next palette colour and unique id`
  - `palette never yields reserved colours`
  - `undo/redo restores previous layout`
  - `reset returns default layout`
  - `catalog kinds are unique and every FinAiMine kind is custom`
- [ ] **Step 2: Run them and see them fail. Implement. Run.** Expect PASS.
- [ ] **Step 3: Build the UI:**
  - **IndicatorMenu:** a Radix Popover with a search box focused by `/` (outside text fields) and grouped lists.
  - **Legend:** per pane, name + params + value at the crosshair; 👁/⚙/✕ on hover or focus.
  - **Settings:** validated number inputs, colour from the series palette, width, visibility.
  - **Warm-up:** indicators needing more bars than exist show *"needs N sessions"* in their legend.
- [ ] **Step 4: Verify in the browser.** Add SMA 50, RSI and MACD; change SMA to 20; hide and remove. The default layout shows the Delivery % pane and ◆ markers. Screenshot it.
- [ ] **Step 5: Commit.** `feat(chart): indicator menu, legends, settings and FinAiMine indicators`

### Task 16: Drawing tools

**Files:**
- Create: `src/features/chart/DrawingBar.tsx`, `src/features/chart/drawingTools.ts`, `src/features/chart/drawings.test.ts`
- Create: custom overlays in `src/features/chart/overlays/` (whichever `KLINE_NOTES.md` lists as missing)

**Interfaces:**
- Consumes: `ChartEngine` and `DrawingTool` from `engine.ts` (Task 14); `usePref` (Task 4); `isTypingTarget`, `useShortcut` (Task 5).
- Produces:
  - `TOOLS: { tool: DrawingTool; label: string; shortcut?: "Alt+T" | "Alt+H" | "Alt+F"; overlay: string; icon: ComponentType }[]`
  - `useDrawingsPersistence(engine, symbol)`: it loads `drawings:<SYMBOL>` and saves on `onDrawingsChange`, debounced 1 s.
- **Behaviour (§9.2):**
  - Below the tools: magnet, lock, hide, remove-all with an inline confirm.
  - The selected drawing shows gold handles and a floating style bar (series palette, width, style, delete).
  - The column is hidden below 600px, with the fixed copy in the overflow menu.
  - **Undo:** drawing changes join the same undo timeline as layout changes (extend Task 15's `useUndoableLayout` to hold drawing snapshots from `getDrawings()`, still 50 steps), so `Ctrl Z` undoes the most recent change of either kind.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `drawing shortcuts ignored while typing` (`Alt T` with focus in an `<input>` doesn't call `startDrawing`)
  - `Alt T starts trend line from chart focus`
  - `Esc returns to cursor`
  - `drawings saved per symbol key`
  - `undo after drawing restores the previous drawings, then the previous layout change`
- [ ] **Step 2: Run them and see them fail. Implement. Run.** Expect PASS.
- [ ] **Step 3: Verify in the browser:**
  - Draw each tool on RELIANCE.
  - Reload, and the drawings come back.
  - Open TCS, and none show.
  - Measure shows Δ₹, Δ% and the session count.
  - Undo removes the last drawing.
- [ ] **Step 4: Commit.** `feat(chart): drawing tools with shortcuts and per-stock persistence`

### Task 17: Compare

**Files:**
- Create: `src/features/chart/compare.ts`, `src/features/chart/compare.test.ts`, `src/features/chart/ComparePopover.tsx`
- Modify: `src/features/chart/layoutReducer.ts` (the 4-series cap on `setCompare`)

**Interfaces:**
- Produces: `rebase(points: { date: string; close: number | null }[], startDate: string): { date: string; pct: number | null }[]`. It uses percent change from the first non-null close on or after `startDate`, and nulls stay null.
- **Rules:**
  - At most 4 compare series.
  - *Nifty 50* is a one-click chip, always silver.
  - Other series take `nextSeriesColor`.
  - The layout stores the ids (`"nifty50"`, a symbol, or `fund:<code>`).

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `rebase starts at 0`
  - `rebase skips leading nulls`
  - `rebase keeps gaps null`
  - `fifth compare is refused` (the reducer ignores it, and the popover disables adding)
- [ ] **Step 2: Run them and see them fail. Implement. Run.** Expect PASS. In the browser, adding the Nifty switches the axis to %, and the legend shows each % at the crosshair.
- [ ] **Step 3: Commit.** `feat(chart): compare overlays with a percentage scale`

### Task 18: Formula panel

**Files:**
- Create: `src/features/formula/FormulaPanel.tsx` (with `.module.css`), `src/features/formula/registerFormula.ts`, `src/features/formula/panel.test.tsx`

**Interfaces:**
- Consumes: `compile` (Task 13), `usePref("formulas")`, `ChartEngine.addIndicator`.
- Modifies: `src/features/chart/IndicatorMenu.tsx` (Task 15) to add a *My formulas* group listing `usePref("formulas")`.
- Produces: `registerFormulaIndicator(f: SavedFormula): string`. It registers a custom indicator of kind `formula:<name>` whose calc builds `SeriesData` from the bars plus the aligned Nifty, and runs the compiled formula.
- **Behaviour (§9.3):**
  - The panel slides up from the chart bottom: 220px, resizable, not a modal.
  - The mono input has token colouring and autocomplete of fields and functions.
  - Preview is live after 250 ms.
  - The error shows under the input with a caret at `pos`.
  - *Save* adds the formula to *My formulas* (names must be unique; a duplicate shows *"You already have a formula called {name}."*). *Apply once* plots without saving.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `shows error with caret position`
  - `save adds to My formulas`
  - `duplicate name refused with copy`
  - `typing / in the editor does not open indicator search`
- [ ] **Step 2: Run them and see them fail. Implement. Run.** Expect PASS. In the browser, `(close - sma(close,50)) / atr(14)` plots in its own pane, and saved formulas appear in the indicator menu on another stock.
- [ ] **Step 3: Commit.** `feat(chart): formula editor panel and My formulas`

### Task 19: Layouts

**Files:**
- Create: `src/features/chart/useLayouts.ts`, `src/features/chart/LayoutMenu.tsx`, `src/features/chart/layouts.test.ts`

**Interfaces:**
- Consumes: `usePref("layouts")`, `useUndoableLayout`.
- Produces: `useLayouts(symbol): { layout; dispatch; saveAsDefault(); saveNamed(name); applyNamed(name); renameNamed(a, b); deleteNamed(name); resetChart() }`.
- **Saving:** per-stock layouts auto-save (debounced 1 s). A symbol without its own layout uses `default`.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `new symbol uses default layout`
  - `changing chart saves per-symbol after debounce`
  - `save as default affects symbols without own layout only`
  - `named layout apply/rename/delete`
  - `reset removes per-symbol layout`
- [ ] **Step 2: Run them and see them fail. Implement. Run.** Expect PASS.
- [ ] **Step 3: Commit.** `feat(chart): default, per-stock and named layouts`

### Task 20: Stock page

**Files:**
- Modify: `src/pages/Stock.tsx`
- Create: `src/features/stock/{StockHeader,RangeBar52w,DetailsTab,StockNewsTab,VsNiftyCard,ChartTable}.tsx` (with `.module.css`), `src/features/stock/stock.test.tsx`

**Interfaces:**
- Consumes: `useStock`, `useStockHistory`, `useNiftyHistory`, `useNewsInfinite({ symbols: [symbol] })`, `useDockSlot`, `ChartWorkspace` and Tasks 15–19, `Explain`, `Star`.
- **Page:**
  - The layout is §8.3. The page doesn't scroll at ≥ 960px. Below 960px the dock sections stack under the chart.
  - The **dock** registers *Details* (the default) and *News*.
  - *Details* sections are collapsible with persisted state: VS NIFTY 50, SESSION, TECHNICALS, MODEL · NEXT SESSION, FUNDAMENTALS, SENTIMENT · 7 DAYS.
  - The **VS NIFTY 50** card uses the chart's visible range.
  - The **model** section uses the fixed copy when `beats_baseline` is false, and always ends with *"Not financial advice."*
  - **View as table:** an overflow-menu toggle that renders the visible range as a table.
  - **Keyboard on the chart:** `←`/`→` call `moveCrosshair`, and a polite `aria-live` region announces *"{date}, close {inr}"*.
  - **Unknown symbol** (`NotFoundError`): the fixed copy, with the palette opened.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `header shows price, signed change and vs Nifty pts`
  - `model hidden with copy when not beating baseline`
  - `fundamentals show — with reason for nulls`
  - `unknown symbol shows copy`
  - `details section collapse persists`
  - `table view lists visible bars`
- [ ] **Step 2: Run them and see them fail. Implement. Run.** Expect PASS.
- [ ] **Step 3: Verify in the browser:**
  - Screenshot `/stocks/RELIANCE` at 1440, 1280, 1024 and 390.
  - Check §5's FIRST VIEWPORT block element by element: header line, toolbar, drawing column, chart with Delivery % pane and ◆, and the dock on Details with VS NIFTY 50 on top.
  - Fix in one batch.
- [ ] **Step 4: Commit.** `feat(ui): stock page with chart workspace and details dock`

### Task 21: Funds and fund page

**Files:**
- Modify: `src/pages/Funds.tsx`, `src/pages/Fund.tsx`
- Create: `src/features/funds/drawdown.ts`, `src/features/funds/drawdown.test.ts`, `src/features/funds/FundDetails.tsx`

**Interfaces:**
- Produces: `maxDrawdown(points: { date: string; nav: number | null }[]): { pct: number; peakDate: string; troughDate: string } | null`, where `pct` is negative (e.g. −12.4). It is null for fewer than 2 non-null points.
- **Page (§8.4–§8.5):**
  - NAV shows 4 dp.
  - `cagr_3y_pct: null` shows `<Missing reason="Needs 3 years of NAV history">`.
  - The chart is Area, with ranges, Compare and Layout only, plus the Nifty reference line labelled with the fixed copy.
  - The dock *Details* holds the returns table, the worst fall with its dates, and the history length.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `drawdown finds peak to trough`
  - `drawdown null for flat or short series`
  - `funds table shows — with reason for short history`
  - `fund page labels nifty reference`
- [ ] **Step 2: Run them and see them fail. Implement. Run.** Expect PASS. Screenshot `/funds` and `/funds/<code>` at 1440 and 390, including the 70-character name.
- [ ] **Step 3: Commit.** `feat(ui): funds list and fund page with NAV chart and returns`

### Task 22: News page

**Files:**
- Modify: `src/pages/News.tsx`
- Create: `src/features/news/{NewsItem,NewsFilters,NewsSummary}.tsx`, `src/features/news/query.ts`, `src/features/news/news.test.tsx`

**Interfaces:**
- Produces: `parseNewsQuery(search: string): NewsQuery & { days: 7 | 30; mine: boolean }` and `toNewsSearch(q): string`. *Only my watchlist* expands to the watchlist's stock symbols.
- **Page (§8.6):**
  - Items are grouped by IST day.
  - Each item shows the time, source, sentiment glyph and word, the headline as an external link (↗, new tab, `rel="noopener noreferrer"`), the snippet, stock chips and the score.
  - *Load more* uses the cursor.
  - The summary panel describes the whole filtered set, and has a *How sentiment is scored* `<Explain term="sentiment_score">` saying it is scored automatically from the text and can be wrong.
  - The empty result offers *Widen to 30 days* and *Clear filters*.

**Steps**

- [ ] **Step 1: Write failing tests:**
  - `query roundtrip`
  - `groups by IST day`
  - `external link has noopener noreferrer`
  - `article with two symbols shows both chips`
  - `null sentiment label shows no badge`
  - `load more appends next page`
- [ ] **Step 2: Run them and see them fail. Implement. Run.** Expect PASS. Screenshot `/news` at 1440 and 390.
- [ ] **Step 3: Commit.** `feat(ui): news page with filters, day groups and sentiment summary`

### Task 23: Assistant placeholder

**Files:**
- Modify: `src/pages/Assistant.tsx`

**Steps**

- [ ] **Step 1: Write the failing test** `assistant page says what is coming and has no input`. The page says it's coming in a later release, lists the four starting-prompt groups from §8.7 as plain text, and contains no `textarea` or `input`.
- [ ] **Step 2: Implement. Run.** Expect PASS.
- [ ] **Step 3: Commit.** `feat(ui): assistant placeholder page`

### Task 24: Hardening, end-to-end checks and the finish review

**Files:**
- Create: `e2e/pages.spec.ts`, `e2e/a11y.spec.ts`, `e2e/chart.spec.ts`
- Create (by the documenter): `DESIGN.md`, `.impeccable/design.json`
- Modify: `README.md` (rewrite: what the app is, env vars, sample mode, `npm run dev -- --mode sample`, tests, how sign-in works)

**Steps**

- [ ] **Step 1: Write e2e tests** (sample mode, both Playwright projects):
  - `pages.spec.ts`: every route renders its title and no console errors; the sample ribbon is visible; `/stocks/XYZ` shows the not-tracked copy; `/nope` shows the 404 copy.
  - `a11y.spec.ts`: `@axe-core/playwright` on every route with no serious or critical violations.
  - `chart.spec.ts`:
    - add RSI via the menu;
    - draw a trend line with `Alt T` and two clicks, reload, and it persists;
    - a formula plots;
    - Compare Nifty switches the axis label to %.
- [ ] **Step 2: Run** `npx playwright test`. Fix failures.
- [ ] **Step 3: Run the `break-ui` skill** across Markets, Stocks, the stock page, Funds, News and the dock, with worst-case data. Fix what it reports in one batch.
- [ ] **Step 4: Run the `fix-layout-shift` skill**, then the `better-accessibility` skill. Fix in one batch.
- [ ] **Step 5: Run the `dataviz` skill's palette validator** on the series palette and the diverging map scale against `--bg`, `--surface` and `--surface-2`. Adjust values only if it fails, and record any change in the design doc §6.1.
- [ ] **Step 6: Run the impeccable finish.**
  - `"<impeccable>/scripts/impeccable" detect --json` on `src/`; fix the mechanical findings.
  - Capture `.impeccable/review/desktop.png` and `mobile.png` of `/stocks/RELIANCE` (`impeccable first-viewport`, or the built-in browser if the launcher still can't run).
  - Spawn the impeccable finish reviewer with the design's §5 direction contract, the screenshots, the craft-floor path and *"code-led, no image generation"*. Act on its disposition.
  - Then have the impeccable documenter write `DESIGN.md` and `.impeccable/design.json` from the built world.
  - If the launcher works by now, also run `impeccable surface-brief write` with §5's contract. **Never copy the contract into `src/`.**
- [ ] **Step 7: Run** `npx vitest run && npx tsc --noEmit && npx playwright test`. Expect all green.
- [ ] **Step 8: Commit.** `chore(ui): e2e and a11y checks, finish review fixes, DESIGN.md`
