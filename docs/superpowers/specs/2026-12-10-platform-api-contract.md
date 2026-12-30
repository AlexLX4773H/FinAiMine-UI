# FinAiMine platform API contract

> An addendum to [the platform UI design](2026-12-10-platform-ui-design.md) §10–§11, and the single source of truth for both sides:
> - FinAiMine-AI implements it as pydantic models in `api/schemas.py`.
> - FinAiMine-UI mirrors it as TypeScript types in `src/data/contract.ts`.
>
> Change both in the same change, and update this file first.

## Conventions

- JSON with `snake_case` keys. All endpoints are under `/api`.
- **Units:**
  - Prices are in rupees (stocks to 2 dp, NAV to 4 dp, index level to 2 dp).
  - Percentages are **percent numbers** with field names ending in `_pct` (`1.24` means +1.24%).
  - Differences between two percentages are **percentage points**, ending in `_pts`.
  - Money amounts (`market_cap`, `revenue`, `net_income`) are in rupees, unscaled.
- **Dates:** `YYYY-MM-DD` (NSE session or NAV date). News times are ISO 8601 with offset `+05:30`.
- **Missing is `null`.** No numeric field is ever `0` because data is missing. A missing boolean is `null`, except `delivery_spike`, which is `false` when it can't be computed.
- **Provenance:** every top-level response that describes warehouse data has `as_of` (the latest session or NAV date it describes, or `null` when there is no data) and `source` (comma-separated table keys, e.g. `"gold_stock_features,gold_predictions"`). `/api/me`, `/api/me/profile`, `/api/search` and `/api/me/state/{key}` have exactly the shapes shown below, without them.
- **No live fallback.** Data comes only from the warehouse; there is no yfinance or other fallback.
- **Return windows are calendar-based**, the same for stocks, funds and the index. A return over a window compares the latest value with the last value **on or before** the same date one window earlier:
  - `1w` = 7 days, `1m` = 1 month, `3m`, `6m`, `1y` = 12 months, `3y`, `5y`.
  - It is `null` if the history doesn't reach that far back.
  - `cagr_Ny_pct = ((end / start) ** (1 / N) − 1) × 100`, computed the same way.
- **Excess:** `excess_X_pts = ret_X_pct(stock) − ret_X_pct(Nifty 50)` over the same window. It is `null` if either is `null`.
- **Delivery spike:** `delivery_spike` is `true` when the warehouse's `delivery_spike` ratio (delivery % ÷ its 20-session average) is `>= DELIVERY_SPIKE_RATIO`, an env var defaulting to `1.5`. `delivery_avg_20_pct = delivery_pct / ratio`.
- **Identifiers:**
  - A stock's `symbol` is the NSE symbol (`RELIANCE`); `ticker` is the warehouse ticker (`RELIANCE.NS`).
  - The Nifty 50 (`^NSEI`) is never a stock row. Its id is `nifty50` and its name is `NIFTY 50`.
  - Funds are identified by `code` (AMFI scheme code, a string).
- **Names:** stock names come from the config store's `universe.json` (`CONFIG_STORE_PATH`). Only `enabled` stocks are listed. Fund names come from `silver_mutual_funds.scheme_name` (latest row).
- **Auth:** every endpoint except `GET /api/health` needs a signed-in user.
  - **401** `{"detail": "login required"}`: the user isn't signed in.
  - **503** `{"detail": "Can't check your sign-in right now."}`: the workspace can't be reached.
- **404s:** `{"detail": "FinAiMine doesn't track <X>."}` for an unknown symbol or code.
- **Country:** everything here describes India unless [Country](#country) says otherwise.

## Country

These routes take `market=in|us`. Without it, or with `in`, the answer is India's, exactly as described in the rest of this document.

`/api/market/overview`, `/api/search`, `/api/stocks`, `/api/stocks/{symbol}` with its `/history`, `/intraday`, `/shareholding` and `/financial-performance`, `/api/news`, `/api/predictions/board`, `/api/predictions/latest`, `/api/predictions/stocks/{symbol}`, `/api/tracking/search`, and `/api/tracking/requests` (`GET` and `POST`).

**Who may ask:** `writer`, `contributor` and `admin`. `/api/me` and `/ui/whoami` say so in `us_access`.

| Case, in the order it is checked | Answer |
|---|---|
| Not signed in | **401** `"login required"` |
| `market` is anything but one `in` or one `us` (also empty, `US`, or given twice with different values) | **422** `"market must be in or us."` |
| `us` without US access | **403** `"US stocks are not available to this account."` |

- Access is checked again just before the answer leaves. A request that was waiting when the account lost its access ends with that 403, or with 401 when the account was disabled.
- Every US answer and refusal has `Cache-Control: private, no-store`.
- Funds, portfolios and `/api/me/holdings/*` exist for India only. `/api/funds*` with `market=us` is **404** for everyone signed in. Portfolio routes don't read `market`.

**What differs with `market=us`** (the shapes are the same unless listed):

- **Money** is in US dollars, also `market_cap`, `revenue` and `net_income`. Dates are New York sessions.
- **Identifiers:** `symbol` and `ticker` are the same, in Yahoo's form (`BRK-B`). `nifty` and `nifty_spark_30` keep their names but hold the S&P 500, and excess returns compare with it.
- **Not available in the US:** delivery figures are `null`, `delivery_spike` is `false`, `breadth.delivery_spikes` is `0` and `movers.delivery_spikes` is empty. `face_value`, `book_value` and `roe_pct` are `null` as long as no balance sheet is loaded.
- **`metric_sources`** names each figure's own source: `"SEC"`, `"Yahoo Finance"` or `"calculated"`. A figure whose source isn't known has no entry. It is never `"NSE"`.
- **Shareholding:** `{ symbol, source, snapshots: { as_of: string; insiders_pct: number | null; institutions_pct: number | null }[] }`, newest first, at most `limit`. `institutions_pct` can be above 100, because lent shares count for two holders.
- **Financial performance:** `source` is `"SEC"`. A quarter may end on any day. A period worked out from the year and its other quarters has `derived: true`; every other period, and every Indian one, has no `derived` at all. Only some companies have results; the others have empty lists.
- **News:** `published_at_ist` keeps its name but holds New York time with its own offset (`-05:00` or `-04:00`). `from`, `to`, today and `daily_14` are New York days.
- **Search:** the index is `{ kind: "index", id: "sp500", name: "S&P 500" }` and matches `sp`, `sp500` and `s&p…`. There are no funds.
- **Live prices:** `/intraday` asks Yahoo only while the US market is open (09:30–16:00 New York). Otherwise it shows what is stored.
- **Predictions** come from the US tables. A model's `description` can differ from India's.
- **Tracking:** requests are separate from the Indian ones. Search offers only stocks and ETFs on NASDAQ, NYSE, NYSE American, NYSE Arca and Cboe. Any other symbol is refused with **422** `"Symbol X was not found as a stock or ETF on a US exchange."`.
- Before the first US load, `as_of` is `null` and lists are empty, except the stocks: all of the starting list are there, without figures. `BRK.B` in an address or a search means `BRK-B`.

## Shared types

```ts
type Spark = (number | null)[];            // 30 closes or NAVs, oldest first, one per session

type StockRow = {
  symbol: string; ticker: string; name: string;
  logo_url?: string | null;                // an https link; null or absent when no logo is confirmed
  date: string | null;                     // session of `close`
  close: number | null; change: number | null;
  ret_1d_pct: number | null; ret_1w_pct: number | null; ret_1m_pct: number | null; ret_1y_pct: number | null;
  excess_1d_pts: number | null; excess_1m_pts: number | null;
  rsi_14: number | null;
  delivery_pct: number | null; delivery_avg_20_pct: number | null; delivery_spike: boolean;
  sentiment_7d: { bullish: number; bearish: number; neutral: number; avg: number | null };
  model: { predicted_return_pct: number; implied_close: number; beats_baseline: boolean } | null;
  pe: number | null; market_cap: number | null;
  volatility_20d_pct: number | null;       // annualised
  pos_52w: number | null;                  // 0..1, where close sits in the 52-week range
  above_sma_200: boolean | null;
  spark_30: Spark;
};

type FundRow = {
  code: string; name: string; nav: number | null; nav_date: string | null;
  ret_1d_pct: number | null; ret_1m_pct: number | null; ret_6m_pct: number | null; ret_1y_pct: number | null;
  cagr_3y_pct: number | null;
  spark_30: Spark;
};

type DayCounts = { date: string; bullish: number; bearish: number; neutral: number };
```

## Endpoints

### `GET /api/health` (public)

`{ "status": "healthy" }`

### `GET /api/me`

`{ username: string, account_id: string, role: "viewer" | "reader" | "writer" | "contributor" | "admin", predictions: boolean, workspace_url: string | null, us_access: boolean }`

- `account_id` is an opaque, permanent account identifier (a deleted account recreated with the same username gets a new `account_id`). Clients send `X-FinAiMine-Expected-Account: <account_id>` alongside `X-FinAiMine-Expected-User` on every `/api/me/portfolios*`, `/api/me/holdings/*`, and `/api/tracking/*` call (`412` on missing or mismatched value). Older Data versions without `account_id` fail closed on portfolio calls with an update message.

- `viewer` sits below `reader`: it can use the dashboard, saved state, search, tracking requests and the dashboard assistant, but not Data workspace pages/APIs or wiki links.
- `predictions` is decided by the server (`role !== "viewer"` unless the server enables predictions for viewers). Clients reading a response from an older Data version where `predictions` is missing or not a boolean treat it as `role !== "viewer"`.
- `workspace_url` is `null` for viewers. On a public dashboard host it is also `null` unless the user is `contributor` or `admin` and `JOBRUNNER_DATA_URL` is configured, in which case it is the canonical absolute HTTPS origin ending in `/`. Internally, `reader` and above receive `"/workspace/"` through the same-origin nginx proxy (UI scope header) or `"/"` when calling Data directly. Explicit `null` suppresses workspace and wiki links; only when `workspace_url` is omitted (older Data server) does the client fall back to `role !== "viewer"` resolved against `VITE_WORKSPACE_URL`. Only `"/workspace/"`, `"/"`, and canonical HTTPS origin roots are accepted.
- `us_access` says whether the account may ask for US stocks (see [Country](#country)). `/ui/whoami` and `/api/whoami` have it too. A client treats a missing value, from an older Data version, as `false`.
- Email is never included in `/api/me` or `/ui/whoami`.

### Account and self-sign-up endpoints

All new private responses and errors carry `Cache-Control: private, no-store` and JSON errors `{"detail": "..."}`.

- `GET /ui/signup-enabled` (anonymous, no input): `200 {"enabled": boolean}`. Returns `404` on Data hosts.
- `GET /ui/signup?next=...` and `POST /ui/signup`: HTML form flow on Data for creating a `viewer` account when enabled (`404` when disabled or on Data hosts).
- Account routes under `/api/me/*` require the UI session cookie, `X-FinAiMine-Session-Scope: ui`, and `X-FinAiMine-Expected-User: <displayed username>` (including `GET /api/me/profile`). Writes require `Content-Type: application/json`, `X-Requested-With: FinAiMine`, and an allowed `Origin`. Bodies are capped at 16 KiB (`413`). Writes return `200 {"ok": true}`. Admin writes return `403 "The admin account is managed outside the dashboard."`.

| Route | Body | Response / key errors |
|---|---|---|
| `GET /api/me/profile` | | `200 { username, role, email: string \| null, access_request: null \| { id, requested_role, reason, status, created_at } }`. Latest request only (`id` positive decimal string, `requested_role`: `"reader" \| "writer" \| "contributor"`, `status`: `"pending" \| "approved" \| "rejected" \| "withdrawn" \| "cancelled"`, `created_at`: UTC ISO 8601). Admin receives `null` for both nullable fields. |
| `PUT /api/me/email` | `{ email: string }` | Trims; empty clears to `null`. Unverified, non-unique, not used for sign-in or recovery. `400 "Enter a valid email address."`, `409 "Withdraw your request before changing email."`. |
| `POST /api/me/password` | `{ current: string, new: string, confirm: string }` | Untrimmed passwords (12–256 chars). Rotates only the calling UI cookie. `400 "Passwords are 12 to 256 characters."`, `"The passwords don't match."`, `"Your current password is wrong."`; `409 "Account changed. Sign in again."`; `429 "Too many attempts. Try again in a few minutes."`. |
| `POST /api/me/access-requests` | `{ requested_role: "reader" \| "writer" \| "contributor", reason?: string }` | Strictly higher role only; trimmed reason ≤ 500 chars. `400 "Choose a higher role."`, `"Use 500 characters or fewer."`, `"Add an email address first."`; `409 "You already have a pending request."`. |
| `POST /api/me/access-requests/{id}/withdraw` | `{}` | Own pending request only. `409 "This request is no longer pending."`. |

Common account-route errors: `401 "login required"`, `412 "Account changed in another tab."`, `403 "Missing X-Requested-With."` / `"Origin not allowed."` / `"The admin account is managed outside the dashboard."`, `413 "Request too large."`, `415 "Send JSON."`, `422 "Invalid request."`.

### Portfolio endpoints

A signed-in user's own holdings, on Data. Same headers (`X-FinAiMine-Session-Scope: ui`, `X-FinAiMine-Expected-User: <displayed username>`, and `X-FinAiMine-Expected-Account: <account_id>` on every read **and** write) and private caching as the account routes above. There is no way to name another user. The uploaded file is read in a browser worker and never sent; the client skips labelled identity/footer lines, validates ISIN shape + check digit (invalid ISINs stay local as `bad_isin` and are not sent), restricts `exchange` to `NSE` or `BSE`, sends a name-only row only when the table has a quantity column with a sensible quantity, and drops any `symbol` or `name` matching a PAN, an e-mail address, 9+ digits (after removing spaces and hyphens), or a labelled identifier (`Client ID: AB1234`, `Demat IN12345678`). Data encrypts stored portfolios with a key only its web app has. The TypeScript shapes are in `src/data/contract.ts`.

| Route | Body | Response / key errors |
|---|---|---|
| `GET /api/me/portfolios` | | `{ portfolios: PortfolioItem[], max_portfolios, max_holdings }` |
| `GET /api/me/portfolios/{id}` | | `PortfolioOverview`. The id `all` adds every portfolio up. `404 "This portfolio doesn't exist."` |
| `POST /api/me/holdings/match` | `{ rows: MatchQuery[] }` | `MatchResponse`: each row is `matched`, `choose` (the person confirms a candidate) or `unmatched` with a reason. A name alone never matches by itself |
| `POST /api/me/holdings/track` | `{ keys: string[] }` | `{ results: { key, status, created }[] }`. Files a tracking request for what isn't tracked; the admin still approves it |
| `POST /api/me/portfolios` | `{ name, holdings: { key, quantity, cost }[] }` | `PortfolioItem`. `cost` is everything paid, or `null` when unknown |
| `POST /api/me/portfolios/{id}/holdings` | `{ version, holdings }` | `PortfolioItem`. Replaces every holding |
| `POST /api/me/portfolios/{id}/rename` | `{ version, name }` | |
| `POST /api/me/portfolios/{id}/delete` | `{ version }` | |

- **Limits & name rules:** 10 portfolios, 500 holdings each. Names are required, up to 60 characters, unique per user (case-insensitive), `"All portfolios"` is reserved, and names containing a PAN (5 letters, 4 digits, 1 letter as a word), an e-mail address, 9+ digits once spaces and hyphens are removed, or a labelled identifier (`Client ID`, `Client Code`, `UCC`, `PAN`, `Demat`, `DP ID`, `BO ID`, `Folio`, `Account No/Number`, `A/C` followed by digits) are refused with `400 "Leave account numbers, PAN and e-mail addresses out of the name."`. The UI runs the same checks before sending in Upload and Rename.
- **Conflicts:** a write names the `version` it was based on, and an older one gives `409`.
- **Prices:** a price more than 10 days old isn't used. A holding without one has `reason` `not_tracked`, `waiting` or `old_price`, and is left out of the totals.
- **`chart.points`** apply today's holdings to past prices. They aren't the account's history.
- **`model`** is `null` when predictions are hidden for the user.

### `GET /api/market/overview`

```ts
{
  as_of, source,
  nifty: { close: number | null; change: number | null; change_pct: number | null; date: string | null;
           bars_1y: { date: string; close: number | null }[] };
  breadth: { up: number; down: number; unchanged: number; missing: number; delivery_spikes: number };   // over enabled stocks, last session
  movers: { gainers: StockRow[]; losers: StockRow[]; delivery_spikes: StockRow[]; most_news: StockRow[] };  // ≤ 10 each
  map: { symbol: string; name: string; market_cap: number | null; ret_1d_pct: number | null }[];
  sentiment: { last_session: { bullish: number; bearish: number; neutral: number };
               daily_14: DayCounts[]; most_covered: { symbol: string; count: number }[] };  // top 5, last session
  model: { as_of_date: string | null; rows_total: number; rows_beating: number;
           test_direction_accuracy_pct: number | null; baseline_direction_accuracy_pct: number | null;  // median over latest rows
           top_up: TopEstimate[]; top_down: TopEstimate[] } | null;   // ≤ 5 each, only from rows with beats_baseline = true; null when predictions are hidden
}
type TopEstimate = { symbol: string; name: string; predicted_return_pct: number; implied_close: number };
```

- When predictions are hidden for the signed-in user, `GET /api/market/overview` returns `model: null`, `StockRow.model` and `StockDetail.model` are `null`, and `source` strings omit `gold_predictions`.

- "Unchanged" means `ret_1d_pct === 0` exactly. Count `null` returns in `missing` and exclude them from the chart denominator.
- `gainers` are sorted by `ret_1d_pct` descending, and `losers` ascending.
- `delivery_spikes` are rows with `delivery_spike`, sorted by ratio descending.
- `most_news` is sorted by last-session article count.
- `model.top_up` holds positive estimates, largest first. `model.top_down` holds negative estimates, most negative first. Both are empty when `rows_beating` is 0.

### `GET /api/stocks`

`{ as_of, source, nifty_spark_30: Spark, stocks: StockRow[] }`: every enabled stock, sorted by symbol.

### `GET /api/stocks/{symbol}`

`symbol` is case-insensitive.

```ts
{
  as_of, source, symbol, ticker, name,
  quote: { date; close; change; change_pct; excess_1d_pts; prev_close; open; high; low; volume;
           delivery_qty; delivery_pct; delivery_avg_20_pct; delivery_spike: boolean;
           week_52_high; week_52_low; pos_52w };                       // numbers are number | null
  technicals: { rsi_14; macd; macd_signal; macd_hist; sma_20; sma_50; sma_200; atr_14; volatility_20d_pct };
  model: { as_of_date: string; predicted_return_pct: number; implied_close: number; baseline_return_pct: number;
           beats_baseline: boolean; test_direction_accuracy_pct: number | null;
           baseline_direction_accuracy_pct: number | null; test_mae_return_pct: number | null;
           baseline_mae_return_pct: number | null; model_version: string; horizon: string;
           train_end_date: string | null } | null;
  fundamentals: { period: string | null; pe; pb; eps; market_cap; dividend_yield_pct; profit_margin_pct;
                  debt_to_equity; revenue; net_income } | null;
  sentiment_daily: DayCounts & { avg: number | null }[];               // last 7 dates with data, oldest first
}
```

### `GET /api/stocks/{symbol}/history?from=&to=`

`from` and `to` are optional dates (inclusive); the default is all history.

```ts
{ as_of, source, symbol,
  bars: { date: string; open: number | null; high: number | null; low: number | null; close: number | null;
          volume: number | null; delivery_pct: number | null; delivery_spike: boolean;
          avg_sentiment: number | null; news_count: number | null }[] }      // oldest first, one per session
```

### `GET /api/index/nifty50/history?from=&to=`

`{ as_of, source, bars: { date: string; close: number | null }[] }`

### `GET /api/index/sp500/history?from=&to=`

The same shape for the S&P 500. It needs US access (**403** otherwise) and takes no `market`.

### `GET /api/funds`

`{ as_of, source, funds: FundRow[] }`: enabled schemes, sorted by name. `as_of` is the latest `nav_date`.

### `GET /api/funds/{code}`

```ts
{ as_of, source, fund: FundRow,
  returns: { ret_1m_pct; ret_3m_pct; ret_6m_pct; ret_1y_pct; cagr_3y_pct; cagr_5y_pct; since_start_pct },
  history_start: string | null, history_points: number }
```

### `GET /api/funds/{code}/nav?from=&to=`

`{ as_of, source, code, points: { date: string; nav: number | null }[] }`

### `GET /api/news?symbols=&sentiment=&source=&from=&to=&cursor=&limit=`

**Parameters**

- `symbols`: comma-separated NSE symbols.
- `sentiment`: one of `bullish`, `bearish`, `neutral`.
- `source`: an exact source name.
- `from` / `to`: dates in IST. When `from` is absent, the window is the 7 days ending at `to` (default today, IST).
- `limit`: 1–100, default 30.

**Response**

```ts
{ as_of, source,
  items: { id: string;                       // sha1 of the article URL
           published_at_ist: string; source: string; headline: string; url: string;
           snippet: string;                  // content, tags stripped, ≤ 200 chars ending on a word + "…"
           symbols: string[];                // every tracked symbol linked to this URL
           sentiment_label: "bullish" | "bearish" | "neutral" | null;
           sentiment_compound: number | null }[];
  next_cursor: string | null;               // opaque; pass back as `cursor`
  summary: { total: number; bullish: number; bearish: number; neutral: number;
             daily_14: DayCounts[]; most_covered: { symbol: string; count: number }[]; sources: string[] } }
```

- **Ordering:** newest first by `published_at_ist`, then by `id`.
- **Grouping:** rows sharing a URL become one item.
- **Labels:** the warehouse's labels (`silver_news.sentiment_label`: `Bullish`, `Bearish`, `Neutral`) are lowercased; anything else becomes `null`.
- **Fundamentals units:** `silver_fundamentals.dividend_yield` and `profit_margin` are already percentages (e.g. `0.45`, `12.5`) and pass through unchanged as `_pct`.
- **Summary:** describes the whole filtered set, not just the page, with two exceptions so the summary stays honest and usable:
  - `daily_14` covers the 14 IST days ending at `to` and ignores the `from`/`to` window (every other filter applies), so days outside a 7-day window aren't shown as zero news.
  - `sources` ignores the `source` filter (every other filter applies), so the source menu can still switch to another source.
- **Search:** a missing or blank `q` gives `{ results: [] }`.

### `GET /api/search?q=`

```ts
{ results: { kind: "stock" | "fund" | "index"; id: string; name: string;
             last: number | null; ret_1d_pct: number | null }[] }
```

- **Matching:** case-insensitive. A stock matches on a symbol prefix or on a word prefix of its name; a fund on a code prefix or a name-word prefix; the index on `nifty`.
- **Order:** the index first, then stocks, then funds, with at most 8 of each.
- **Blank `q`:** gives `{ results: [] }`.

### `GET /api/me/state/{key}` and `PUT /api/me/state/{key}`

These hold the signed-in user's saved UI state.

**Keys** are `watchlist`, `layouts`, `formulas`, `prefs` and `drawings:<symbol>` (`[A-Z0-9&-]{1,20}`), and for the US `us:watchlist`, `us:layouts`, `us:prefs` and `us:drawings:<symbol>`. Anything else gets **400**, `us:formulas` too: formulas are shared.

A `us:` key needs US access to read and to save (**403** otherwise). Its value is kept while the account has no access and is there again when it does.

**`GET`** returns `{ key, value: unknown | null, version: number }`. `version` is `0` and `value` is `null` when nothing has been saved.

**`PUT`** takes the body `{ value: unknown, version: number }`, where `version` is the version the client last read.

| Outcome | Status | Body |
|---|---|---|
| Saved | 200 | `{ key, version }` with the new version |
| Stored version differs from the one sent | 409 | `{ key, value, version }` (the stored state, so the client can merge and retry) |
| Serialised value larger than 256 KiB | 413 | — |

The server stores `value` as JSON and never interprets it. The shapes are owned by the UI (`src/lib/prefs/schema.ts`).

### Chat sessions and the streamed turn (`/api/chat/...`)

All routes need sign-in (401/503 as today). Writes (`POST`, `PATCH`, `DELETE`) also need `Content-Type: application/json` and an allowed `Origin` (`require_json_write`); `DELETE` sends `{}`. A session that is missing **or belongs to someone else** is **404** `{"detail": "No such chat."}`, so another user's chat ids can't be probed.

```ts
type ChatContext = { kind: "stock"; symbol: string } | { kind: "watchlist" } | { kind: "funds" };

type ChatSession = {
  id: string;                       // opaque (uuid4 hex)
  title: string;                    // from the first question; "New chat" until then
  context: ChatContext | null;      // the context chip the chat started with
  created_at: string; updated_at: string;   // ISO 8601 with +05:30
  message_count: number;
};

type ChatStep = {
  id: string;                       // the tool call id
  tool: string;                     // e.g. "get_stock"
  label: string;                    // plain words, e.g. "Reading RELIANCE"
  state: "running" | "done" | "failed";
  source: string | null;            // comma-separated table keys, as in the contract
  as_of: string | null;             // YYYY-MM-DD
};

type SourceRef = { table: string; as_of: string | null };

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;                     // markdown for the assistant; plain for the user
  status: "complete" | "stopped" | "failed";   // always "complete" for user messages
  steps: ChatStep[];                // [] for user messages
  sources: SourceRef[];             // de-duplicated, in the order first used
  context: ChatContext | null;      // the context chip sent with a user message
  created_at: string;
  elapsed_ms: number | null;        // assistant only: send to last event
};
```

| Route | Body | Answer |
|---|---|---|
| `GET /api/chat/status` | | `{ provider: "ollama", model: string, available: boolean, loaded: boolean }`. `available` = Ollama answered and has the model; `loaded` = the model is in memory now (`/api/ps`). Asks Ollama with a 2 s timeout; never 500s. |
| `GET /api/chat/sessions?cursor=&limit=` | | `{ sessions: ChatSession[], next_cursor: string \| null }`, newest `updated_at` first, `limit` 1–100 (default 30). |
| `POST /api/chat/sessions` | `{ context?: ChatContext \| null }` | **201** `ChatSession` |
| `GET /api/chat/sessions/{id}` | | `{ session: ChatSession, messages: ChatMessage[] }`, oldest first |
| `PATCH /api/chat/sessions/{id}` | `{ title: string }` (1–80 chars after trimming) | `ChatSession` |
| `DELETE /api/chat/sessions/{id}` | `{}` | **204** |
| `POST /api/chat/sessions/{id}/messages` | `{ text: string, context?: ChatContext \| null }` (`text` 1–4000 chars after trimming) | **200** `text/event-stream` (below). Before the stream starts: **404** unknown session, **409** `{"detail": "This chat is already answering."}`, **422** bad body, **429** `{"detail": "The assistant is busy. Try again in a minute."}` when the queue is full. |

The old `POST /api/chat`, `POST /api/stocks/{symbol}/chat` and `WebSocket /ws/chat` are removed.

#### Stream events

Each event is `event: <name>` plus `data: <json>`. Keep-alive comments are sent while nothing else is (FastAPI's built-in keep-alive). **The last event is always exactly one `done` or one `error`.**

| Event | Data | When |
|---|---|---|
| `accepted` | `{ user_message: ChatMessage, assistant_message_id: string }` | first, once the user message is stored |
| `status` | `{ phase: "queued", ahead: number }` \| `{ phase: "loading_model" }` \| `{ phase: "thinking" }` \| `{ phase: "writing" }` | on each phase change. `ahead` (≥ 1) is how many questions start before this one: the turns waiting in front of it, plus 1 for the run in progress (exact for the default of one run at a time); sent again whenever it drops. `loading_model` when Ollama reports the model isn't loaded; `thinking` while waiting for the model's next move; `writing` at the first answer token |
| `step` | `ChatStep` | when a tool starts (`running`) and when it ends (`done`/`failed`), same `id` |
| `reasoning` | `{ text: string }` | only when `OLLAMA_THINK=true`: the model's reasoning, in pieces |
| `token` | `{ text: string }` | a piece of the answer |
| `title` | `{ title: string }` | after the first question of a chat sets its title |
| `done` | `{ message: ChatMessage }` | the stored assistant message (status `complete` or `stopped`) |
| `error` | `{ code: "model_unavailable" \| "timeout" \| "internal", message: string, partial: ChatMessage \| null }` | the run failed; `message` is the copy to show, `partial` the stored failed assistant message (with any text written so far), or `null` when nothing was stored |

**Stop:** the browser aborts the request. The server notices the disconnect, cancels the run (freeing the model), and stores the partial answer with status `stopped`. What aborts: **Stop**, deleting the chat while it answers, and closing or reloading the tab (the window's `pagehide`; never a React remount). What does **not** abort: moving to another page of the app or another chat. The run lives above the routes, so a user can open a stock chart while a slow answer is written, and come back to it still streaming (agreed with Grok; this reverses the first draft).

#### Rules

- **One run per chat** (409 otherwise) and **one model run at a time** across the service (`CHAT_MAX_CONCURRENT_RUNS=1`); up to `CHAT_MAX_QUEUE=8` turns wait, each told its place (`status: queued`); beyond that, 429.
- **Run limits:** at most 4 tool rounds per answer. Two timeouts, both ending in `error: timeout` with the partial text kept: **idle** `CHAT_IDLE_TIMEOUT_S=180` (no token, reasoning or tool result from the model for that long; a cold start measured about 90 s to its first output) and **overall** `CHAT_RUN_TIMEOUT_S=600` from leaving the queue. A slow run that keeps making progress is never cut off by the idle timeout.
- **History sent to the model:** the chat's last 10 messages, each cut to 2,000 characters. Old tool results are not replayed; instead each past assistant message ends with one line naming its steps (`Steps: Reading RELIANCE prices, year to date; Reading the market overview`), so a follow-up such as "And TCS?" knows what was looked up.
- **No reasoning leak:** with `OLLAMA_THINK=false`, any `<think>…</think>` text the model still emits is dropped from tokens and from the stored answer.
- **Title:** the first question, whitespace collapsed, cut at a word boundary to 60 characters plus `…`. No extra model call.
- **Sources** are collected by the server from the tools that ran (each tool result carries `source` and `as_of`), never parsed from the model's text.
- **Context prefetch** (my call, for speed): when a turn's context is a stock, the server runs `get_stock` for it before the model starts, shows it as a step, and gives the result to the model. This saves one slow model round on the most common question.
