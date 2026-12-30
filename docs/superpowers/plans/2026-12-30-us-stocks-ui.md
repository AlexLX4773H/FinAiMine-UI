# US Stocks: UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a country dropdown after the search bar that turns the dashboard into a US stocks screen.

**Architecture:** The URL decides the country: `/us/…` is the US, everything else India. A country profile supplies currency, time zone, index and menu. Components get formatters, links and data through country-aware hooks instead of importing rupee formatters.

**Tech Stack:** React, TypeScript, Vite, TanStack Query, Radix UI, Vitest, Playwright. New: `@tanstack/react-virtual`.

**Spec:** [`2026-12-30-us-stocks-design.md`](../specs/2026-12-30-us-stocks-design.md), section 7. Visual rules: `DESIGN.md`.

**Branch:** `feat/us-stocks` from `main`. Needs the Data and AI plans. **Builder:** Helium. **Checker:** Astra (high), then Claude for look and feel.

## Global Constraints
- India's links, text and saved data don't change.
- No figure from one country is ever shown under the other's symbol, even for a moment while switching.
- US pages never show `₹`, "Nifty", "NSE", "crore", "lakh" or "IST", except the original amount in a cross-country Assistant answer.
- Not in the US menu, search or routes: Funds, Funds Calculator, My Portfolio.
- Viewers and Readers get the India screen only: no dropdown, no US request, no mention of a US screen. The server enforces this; the UI only follows `us_access`.
- US times are New York time, labelled ET. Large dollar amounts use K, M, B and T.
- Notice, exactly: "For research and education only. Not financial advice. Data may be delayed or wrong. FinAiMine is not affiliated with Yahoo, the SEC, Nasdaq, NYSE or S&P Dow Jones Indices."
- Each task ends with `npx vitest run`, `npm run lint` and `npm run build` passing.

## Review Focus
1. **Switching country while a page is still loading:** the late answer must not appear on the new screen. Task 2.
2. **Access is lost while the US screen is open:** the next refused request moves the user to India and clears US data from memory. Task 2.
3. **Switching with unsaved changes** to a watchlist: they are saved to the country they were made in. Task 3.
4. **A bookmarked `/us/funds`** goes to US Markets, not a broken page. Task 1.
5. **503 rows with keyboard and screen reader:** focus isn't lost when a row scrolls away, and the row count is announced. Task 5.

---

### Task 1: Country, links and dropdown

**Files:** Create `src/app/country/{country.ts,CountryContext.tsx,CountryMenu.tsx,CountryMenu.module.css}` and tests. Modify `src/data/session.ts`, `src/app/routes.tsx`, `src/app/layout/{TopBar,Sidebar,BottomBar,navItems,pageTitle}.ts*`, `src/lib/prefs/schema.ts`, and every file that links to a page (list: `grep -rnE 'to="/|to=\{`/|navigate\(' src`)

**Interfaces:**
```ts
export type CountryId = 'in' | 'us';
export interface Country {
  id: CountryId; label: string; short: string; currency: 'INR' | 'USD'; timeZone: string; timeLabel: 'IST' | 'ET';
  indexName: string; indexShort: string; indexId: 'nifty50' | 'sp500'; exchange: string; hasFunds: boolean; hasPortfolio: boolean; hasDelivery: boolean;
}
export const COUNTRIES: Record<CountryId, Country>;
export function countryOf(pathname: string): CountryId;
export function pathFor(country: CountryId, path: string): string;           // ('us', '/stocks') -> '/us/stocks'
export function switchTarget(pathname: string, to: CountryId): string;
export function useCountry(): Country;
export function useCountryPath(): (path: string) => string;
```
`Me.us_access?: boolean`; `canSeeUs(me: Me | undefined | null): boolean`, true only when the field is `true`. An older Data server doesn't send it, so there is no dropdown. `PrefsState.country?: CountryId`. The profile page has one address for both countries.

- [ ] **Step 1: Failing tests.** `switchTarget('/stocks/TCS', 'us')` is `/us/stocks`; `('/news', 'us')` is `/us/news`; `('/funds/calculator', 'us')`, `('/portfolio', 'us')` are `/us`; `('/us/stocks/AAPL', 'in')` is `/stocks`; `/us/funds` redirects to `/us`; opening `/` for the first time in a visit with `country: 'us'` saved goes to `/us`, but clicking India's Markets link doesn't; the dropdown comes right after search in the tab order, opens with Enter, and its name includes the current country. **Without access:** there is no dropdown; `/us`, `/us/stocks/AAPL` and `/us/assistant/x` go to `/`; a saved `country: 'us'` is ignored; no request with `market=us` is sent, even while the account is still loading.
- [ ] **Step 2:** They fail. **Step 3:** Implement with the Radix dropdown menu already in use. On phones it shows `IN` or `US`.
- [ ] **Step 4:** Checks pass. **Step 5: Commit** `feat(country): choose India or the United States`.

### Task 2: Data per country

**Files:** Modify `src/data/{types,http,source,queries,contract}.ts`, `src/data/sample/*`, `src/features/chart/{useCompareData,useIntraday}.ts`, `src/features/assistant/queries.ts`. Test: `src/data/country.test.tsx`

**Interfaces:** `dataSourceFor(country: CountryId): DataSource`; `useDataSource(): DataSource`. `niftyHistory` becomes `indexHistory`. Query keys for market data start with the country id; account, profile, portfolio and fund keys don't change. `ShareholdingResponse` becomes a union with the US `snapshots` form.

- [ ] **Step 1: Failing tests.** US requests carry `market=us`, and Indian ones have no `market`, so they stay as today; a US answer arriving after switching to India isn't shown; US tracking requests don't appear in India's list; a 403 on a US request reloads the account, and if access is gone, removes US data from the query cache, goes to `/` and shows "US stocks are not available to this account."; signing in as another user on the same browser shows no US data from the first; sample mode has 20 US stocks, and a Reader in sample mode gets none.
- [ ] **Step 2:** They fail. **Step 3:** Implement. **Step 4:** Checks pass.
- [ ] **Step 5: Commit** `feat(data): load each country's data separately`.

### Task 3: Saved choices per country

**Files:** Modify `src/lib/prefs/{schema,controller,normalise}.ts`, `src/lib/prefs/usePref.ts`, `src/features/watchlist/useWatchlist.ts`, `src/features/chart/{useLayouts,useDrawingsPersistence}.ts`, `src/features/search/useRecordRecent.ts`, `src/features/screener/ColumnChooser.tsx`

**Interfaces:** `useCountryPref(key)` returns `us:<key>` on the US screen for `watchlist`, `layouts`, `drawings:*`, and for `prefs` when reading `recent` and `screenerColumns`. `usePref('prefs')` and `usePref('formulas')` stay shared.

- [ ] **Step 1: Failing tests.** Starring `AAPL` writes `us:watchlist` and leaves `watchlist` alone; an unsaved change made in India is saved to India's key after switching; US defaults have no fund items and no delivery column; panel widths are the same on both screens; keys match the server's pattern.
- [ ] **Step 2:** They fail. **Step 3:** Implement. **Step 4:** Checks pass.
- [ ] **Step 5: Commit** `feat(prefs): keep watchlists and charts per country`.

### Task 4: Money, time and words

**Files:** Modify `src/lib/format.ts`, `src/lib/freshness.ts`, the 21 files that use `inr*` (list: `grep -rlE "inr\(|inrBig|inrSigned" src`), `src/features/chart/{compare,intraday,kline,theme}.ts`, `src/features/chart/indicators/*`, `src/features/glossary/terms.ts`, `src/app/layout/FreshnessPill.tsx`, `src/features/stock/DetailsTab.tsx`. Create `src/lib/money.ts`, `src/components/DataNotice.tsx`

**Interfaces:** `moneyFor(country: Country): { price(v, dp?), signed(v, dp?), big(v), shares(v) }`; `useMoney()`. The `inr*` functions stay for fund and portfolio pages. `istToday` and similar gain a `timeZone` argument that defaults to India.

- [ ] **Step 1: Failing tests.** `price(1285.5)` is `$1,285.50`; `signed(-3)` is `−$3.00`; `big(4990351441920)` is `$4.99T`; `big(999999999)` is `$1.00B`, not `$1,000.00M`; missing shows as today; India's outputs are unchanged; a bar at 14:30 UTC on 29 Dec 2026 is `09:30 ET`; the US chart compares with "S&P 500"; US stock details show Ownership with one snapshot and no trend.
- [ ] **Step 2:** They fail. **Step 3:** Implement. The notice goes at the foot of every US page.
- [ ] **Step 4:** A test renders every US page in sample mode and finds none of the forbidden words. Checks pass.
- [ ] **Step 5: Commit** `feat(us): dollars, New York time and US wording`.

### Task 5: 503 stocks

**Files:** Modify `src/components/DataTable.tsx`, `src/features/markets/Treemap.tsx`, `src/features/screener/*`, `src/pages/Predictions.tsx`, `package.json`

- [ ] **Step 1: Failing tests.** With 503 rows at most 60 are in the page; `aria-rowcount` is 504 with the header; arrow keys reach row 503; sorting keeps the focused stock focused; tables under 100 rows render as today; the map shows 100 tiles and "Show all" shows the rest.
- [ ] **Step 2:** They fail. **Step 3:** Implement. **Step 4:** Sorting 503 rows takes under 100 ms in a production build on this machine. Checks pass.
- [ ] **Step 5: Commit** `perf(table): draw only visible rows`.

### Task 6: Assistant and full check

**Files:** Modify `src/features/assistant/*`, `src/data/chat/{types,http,sample}.ts`, `README.md`. Create `e2e/us.spec.ts`

**Interfaces:** `ChatSession.market`, `ChatMessage.cross_country` as in the AI plan. New chats send the screen's country, and the list asks for it.

- [ ] **Step 1: Failing tests.** US starting prompts name US stocks and never funds; the disclaimer shows under a finished answer with `cross_country: true`, also after reloading, and not otherwise; opening an Indian chat at a `/us/assistant/…` link moves to its Indian address; a running answer survives switching country.
- [ ] **Step 2:** They fail. **Step 3:** Implement. Disclaimer text comes from one constant equal to the AI plan's.
- [ ] **Step 4: Browser tests.** `e2e/us.spec.ts`: switch to US, open a stock, star it, compare with S&P 500, search, open news and predictions, ask a question, switch back. A second test signs in as a Reader and finds no way to the US screen. Run at desktop and phone widths with the accessibility check. The existing browser tests pass unchanged.
- [ ] **Step 5: Commit** `feat(assistant): US chats and cross-country notice`.
- [ ] **Step 6: Look and feel.** Claude reviews both screens on the real stack, at desktop and phone widths, before the pull requests are opened.
