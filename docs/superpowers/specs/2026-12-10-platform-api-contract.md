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
- **Provenance:** every top-level response that describes warehouse data has `as_of` (the latest session or NAV date it describes, or `null` when there is no data) and `source` (comma-separated table keys, e.g. `"gold_stock_features,gold_predictions"`). `/api/me`, `/api/search` and `/api/me/state/{key}` have exactly the shapes shown below, without them.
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

## Shared types

```ts
type Spark = (number | null)[];            // 30 closes or NAVs, oldest first, one per session

type StockRow = {
  symbol: string; ticker: string; name: string;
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

`{ username: string, role: "reader" | "writer" | "contributor" | "admin" }`

### `GET /api/market/overview`

```ts
{
  as_of, source,
  nifty: { close: number | null; change: number | null; change_pct: number | null; date: string | null;
           bars_1y: { date: string; close: number | null }[] };
  breadth: { up: number; down: number; unchanged: number; delivery_spikes: number };   // over enabled stocks, last session
  movers: { gainers: StockRow[]; losers: StockRow[]; delivery_spikes: StockRow[]; most_news: StockRow[] };  // ≤ 10 each
  map: { symbol: string; name: string; market_cap: number | null; ret_1d_pct: number | null }[];
  sentiment: { last_session: { bullish: number; bearish: number; neutral: number };
               daily_14: DayCounts[]; most_covered: { symbol: string; count: number }[] };  // top 5, last session
  model: { as_of_date: string | null; rows_total: number; rows_beating: number;
           test_direction_accuracy_pct: number | null; baseline_direction_accuracy_pct: number | null;  // median over latest rows
           top_up: TopEstimate[]; top_down: TopEstimate[] };   // ≤ 5 each, only from rows with beats_baseline = true
}
type TopEstimate = { symbol: string; name: string; predicted_return_pct: number; implied_close: number };
```

- "Unchanged" means `ret_1d_pct === 0` exactly, or `null` (counted as unchanged).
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

**Keys** must match `^(watchlist|layouts|formulas|prefs|drawings:[A-Z0-9&-]{1,20})$`. Anything else gets **400**.

**`GET`** returns `{ key, value: unknown | null, version: number }`. `version` is `0` and `value` is `null` when nothing has been saved.

**`PUT`** takes the body `{ value: unknown, version: number }`, where `version` is the version the client last read.

| Outcome | Status | Body |
|---|---|---|
| Saved | 200 | `{ key, version }` with the new version |
| Stored version differs from the one sent | 409 | `{ key, value, version }` (the stored state, so the client can merge and retry) |
| Serialised value larger than 256 KiB | 413 | — |

The server stores `value` as JSON and never interprets it. The shapes are owned by the UI (`src/lib/prefs/schema.ts`).

### `POST /api/chat`, `POST /api/stocks/{symbol}/chat`

These are unchanged for now (Assistant plan). They need sign-in like everything else.
