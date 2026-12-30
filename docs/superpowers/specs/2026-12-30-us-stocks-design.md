# US stocks: design

> Status: **approved by the owner on 30 Dec 2026**, with the stock limit raised to 1,000 in both countries. Later the same day the owner dropped FINRA short volume and limited US data to Writers and above (section 11). Nothing is built yet.
> Plans: [Data](../../../../FinAiMine-Data/docs/superpowers/plans/2026-12-30-us-stocks-data.md) · [AI](../../../../FinAiMine-AI/docs/superpowers/plans/2026-12-30-us-stocks-ai.md) · [UI](../plans/2026-12-30-us-stocks-ui.md)
> Covers FinAiMine-Data, FinAiMine-AI and FinAiMine-UI. It extends [the API contract](2026-12-10-platform-api-contract.md), [the platform UI design](2026-12-10-platform-ui-design.md) and [the Assistant design](2026-12-21-assistant-design.md).
> "Owner" marks a decision the owner made. "Call" marks one made while writing this, open to correction.

## 1. What and why

The owner is happy with the Indian platform and wants the same thing for US stocks: pick **United States** in a dropdown beside the search bar and the dashboard becomes the US one. US data lives in its own databases with its own config, jobs, pipelines and schedules. The Assistant knows which screen it is on, and can still answer about the other country with values converted between rupees and dollars. Every source must be free.

**Goals**
- A US screen for stocks: Markets, Stocks, News, Predictions, Watchlist, Tracking and Assistant (Owner).
- The S&P 500 as the starting list (Owner).
- US databases, config, run state, jobs, pipelines and schedules separate from India's (Owner).
- The Wiki and the Data Assistant cover both countries (Owner).
- Only Writers, Contributors and the Admin see anything about US stocks (Owner).

**Not in this work**
- US funds, the US Funds Calculator and their tables `mutual_funds` and `fund_nav_cache` (Owner).
- My Portfolio on the US screen (Owner).
- Short-sale volume (Owner, section 10).
- Pre-market and after-hours prices, options, 13F filings, paid data (Call).

**It has failed if** India's numbers, jobs or pages change; a dollar figure is ever shown as rupees or the reverse; missing US data is shown as zero; or a Viewer or Reader can reach US data.

## 2. Approaches

| | How | Trade-off |
|---|---|---|
| **A. One codebase with a country setting (picked by the owner)** | The same ETL, models and API code runs for either country. A country profile supplies paths, config folder, calendar, currency and index. | Data is fully separate and fixes happen once. India's code must be refactored carefully. |
| B. Copy the code into US versions | `etl_us/`, `models_us/` and so on | India's code is untouched, but every fix is made twice. FinAiMine-AI's copies of Data's code have already drifted this way. |
| C. A second full installation | Five more containers with their own accounts | Total isolation, but double the memory, two sets of accounts, and no cross-country answers. |

## 3. Sources, tested on 30 Dec 2026

| Data | Source | Cost and limit | Result |
|---|---|---|---|
| Daily prices, splits, dividends | yfinance 1.9.0 | Free, unofficial, no published limit | 503 of 503 tickers for one month in 36.8 s; 37 tickers for 10 years in 5.4 s |
| 5-minute bars | yfinance | Same; last 60 sessions only | Works (3 tickers) |
| Profile, ratios, insider and institutional % | yfinance | Same | 40 of 40 in 3.2 s with 4 threads |
| Quarterly and yearly results | SEC EDGAR `data.sec.gov` | Free, no key, 10 requests/s | Works without a contact e-mail |
| Ticker to SEC company number (CIK) | Wikipedia's S&P 500 table; `www.sec.gov` for other stocks | Free | Wikipedia lists a CIK for all 503. `www.sec.gov` answered 403 without a contact e-mail |
| Listed stocks and ETFs | Nasdaq Trader symbol files | Free | Works |
| News | Google News US, Yahoo, CNBC, MarketWatch feeds | Free | All returned articles |
| USD/INR rate | yfinance `USDINR=X` | Free, unofficial | 2,600 days from 30 Dec 2016 |
| Logos | Existing Wikidata, Wikipedia and website job | Free | Not tested for US stocks |

Known gaps: no delivery % or short volume, no free ownership history (it builds up from the first run), and no ISINs.

`SEC_CONTACT_EMAIL` is a new setting, empty for now (Owner). It is sent only to sec.gov hosts and never logged. While it is empty, the 503 starting stocks work, and a later addition that isn't in Wikipedia's table gets no SEC results; the job log says why.

## 4. Data

### 4.1 Country profile
One small module, `config/markets.py`, holds a frozen profile for `IN` and `US`: currency, timezone, session open, close and final times, main index, ticker suffixes, database prefix, config folder and the sources that apply. The `^NSEI`, `Asia/Kolkata`, `15:45` and `INR` values now scattered through the ETL, models and platform code come from it.

- **Jobs** run for one country per process. The job app starts a US job with `MARKET=US`, and `config.settings` builds its paths from that. India stays the default.
- **The web app** serves both at once, so it holds one warehouse, one universe and one live-price service per country, chosen per request. It must not depend on the process-wide setting.

| | India | United States |
|---|---|---|
| Index and calendar | `^NSEI` | `^GSPC` (S&P 500) |
| Session | 09:15–15:30 IST, final 15:45 | 09:30–16:00 New York, final 16:15 |
| Money | INR | USD |
| Ticker | `RELIANCE.NS` | `AAPL`, `BRK-B` |

New York times use the `America/New_York` zone, so daylight saving is handled. Half days need no special case: a session is final only after 16:15.

### 4.2 Databases and tables
Folders sit beside India's in the same warehouse: `us_bronze/`, `us_silver/`, `us_gold/`, `us_operations/`, with backups under `us_backup.*`. The catalog splits a table key at its first underscore today, so it must learn the `us_` prefix; the SQL editor, Tables, Storage, Wiki, backup and restore pages all depend on that.

| Table | US content |
|---|---|
| `us_bronze.prices`, `prices_intraday`, `news`, `fundamentals`, `instruments`, `financial_results`, `company_profile` | As India's, from the sources above |
| `us_bronze.shareholding` | One dated snapshot per run: insiders %, institutions % |
| `us_silver.*` | `prices`, `news`, `fundamentals`, `company_logos`, `shareholding`, `financial_results`, `company_profile` |
| `us_gold.*` | The same seven tables as `gold.*` |
| `bronze.fx_rates`, `silver.fx_rates` and the `us_` pair | New in both countries, see 4.4 |

There is no US `bhavcopy`, and the US price and feature tables have no delivery columns. India's `published_at_ist` is `published_at_local` in US tables, in New York time. Accounts reporting in another currency are converted to dollars, as India converts to rupees.

**SEC results.** Companies tag revenue differently, so the job tries an ordered list of tags and leaves revenue empty if none fits. A fourth quarter isn't filed on its own: it is the year minus the first nine months, and is marked as derived. A company's full data file is about 4 MB, so it is downloaded once and then only after a new 10-K or 10-Q.

### 4.3 Config
`/data/config/us/` holds its own `universe.json`, `ingestion.json`, `scoring.json`, `state/` and `.history/`. The Config page and the config API get a country choice.

- The stock limit becomes **1,000** in both countries (Owner); India's is 500 today. The S&P 500 has 503 tickers because three companies have two share classes.
- The starting list is a file in the repo, made once from Wikipedia. It doesn't follow index changes by itself; stocks are added or removed on the Config page (Call).
- US config has no `bhavcopy`, `nse_filings` or `mutual_funds` section. It has `sec_filings`.

### 4.4 Exchange rates
Each country has its own `fx_rates` table filled by its own job, so the two sides still share no database (Call). A row is one finished day of USD/INR; the other direction is one divided by the rate. Ten years are loaded first, then each daily run adds to it. A price is converted at the rate of its own date, or the last earlier one. If that rate is more than seven days older than the price, nothing is converted and the original currency is shown.

### 4.5 Jobs, pipelines and schedules
Every US job is India's id with a `us_` prefix, in its own groups on the Jobs page. `us_ingest_sec_filings` replaces the NSE filings job, and there is no US Bhavcopy job. Built-in pipelines: `us_pipeline_daily`, `us_pipeline_train`, `us_pipeline_models` and `us_backfill`.

| Schedule | When (IST) |
|---|---|
| US daily refresh | 06:00, Tue–Sat |
| US daily retrain | 06:30, Tue–Sat; waits for the refresh |
| US weekly maintenance | 08:30, Sun |

The US close is 01:30 or 02:30 IST, so 06:00 leaves time for Yahoo's final prices. Runs still go one at a time through the shared queue. Default schedules are only created on an empty install today, so existing installs need a one-time step that adds the US ones, off until the first US backfill has succeeded.

### 4.6 Models
The same three models are trained on US data only and stored in `us_gold`. Ownership is left out of the stock-specific model until enough history exists. Results are reported against "always up", as for India. The Wiki states that testing today's S&P 500 members over ten years flatters the result, because companies that dropped out are missing.

### 4.7 Size
India's main feature table (74 tickers) takes 151 MB in memory, so about 1 GB is expected for the US in each of the web app and the Assistant, before copies. US frames must load only the columns used, store tickers compactly and avoid whole-table copies. **Limit: at most 600 MB added to each service**, measured with all 503 stocks. This is checked first, before the rest is built on it. Fundamentals are fetched four at a time. Disk use should be roughly seven times India's 443 MB.

### 4.8 API
Existing dashboard routes take `market=in|us`, default `in`; anything else is 422. Fund and portfolio routes answer 404 for `us`. Below Writer, `us` answers 403 (section 11). `/api/index/sp500/history` is added, also to the list of routes the public dashboard host allows. Field names such as `nifty` stay as they are and mean "the country's main index", which keeps India's contract unchanged (Call); labels come from the country. Tracking requests go to the matching country's table, and deleting an account must detach its rows in both.

## 5. Wiki and Data Assistant
- One Wiki with both countries, a country filter, and entries for every US table, source, job, pipeline and schedule, plus `fx_rates`. US model notes are pages of their own, so they can be hidden from Readers.
- The Data Assistant answers from the question. "US", "S&P" or a `us_` name selects US entries, and Indian terms select India's. If the country is unclear, it covers both and labels them.
- The Assistant refuses a Wiki reply above 8 MB, so the larger Wiki is checked against that limit.
- README and CLAUDE.md in each repo are updated.

## 6. Assistant
- **Context.** Each chat stores the country it started in. The chat list shows the current country's chats. Existing chats are India's.
- **Default.** On the US screen, "how is the market?" means the US, in dollars. On the India screen it means India, in rupees.
- **The other country (Owner).** Asked about Reliance on the US screen, it says Reliance is on the India screen and still answers, in dollars. Converted prices and amounts show the original beside them, with the rate and its date.
- **Finding the stock.** Tools look in the screen's country first, then the other. If a symbol exists in both, the screen's country wins and the answer says so. Questions about a whole market take an optional country.
- **Arithmetic is done by the tools**, which return finished text such as `$15.20 (₹1,423.28)`. The model never converts anything.
- **Percentages are never converted.** A return is in the stock's own currency, and a cross-country comparison says so.
- **Disclaimer (Owner).** Any answer that used the other country's data ends with: "Comparing stocks between countries is experimental and can give mixed results." The server sets this from the tools that ran, so the model can't forget it.
- Predictions stay hidden from accounts that can't see them.
- Everything above about the US applies to Writers and above. Below that the Assistant knows only India (section 11).

## 7. UI
- **Dropdown** right after the search bar: India (default) and United States. Viewers and Readers don't get the dropdown. On a phone it shrinks to the country code. It works from the keyboard and names the current country to screen readers.
- **Links.** US pages live under `/us/…` (`/us/stocks/AAPL`). India's links don't change. The last country is remembered per account and used when the site is opened at its bare address.
- **Switching** keeps the same page where both have it. From a stock it goes to the other country's Stocks page; from Funds, Funds Calculator or My Portfolio it goes to US Markets.
- **On the US screen:** `$` with thousands, millions and billions; New York time, labelled ET; S&P 500 in place of Nifty 50; no delivery % column; an Ownership card with insiders and institutions; US wording in the glossary. Funds, Funds Calculator and My Portfolio are not in the menu, and search returns no funds.
- **Saved per country:** watchlist, chart layouts, drawings, recent searches and table columns, under `us:` keys. Panel widths and saved formulas are shared.
- **503 rows.** The stock table draws only visible rows, and the market map shows the 100 largest companies with a "Show all" choice (Call).
- Cached data is keyed by country, so switching never shows the other country's figures.

## 8. Order of work and checks

| Step | Work | Builder | Checker |
|---|---|---|---|
| 1 | Country profile, catalog, config, memory check at 503 stocks | Astra (medium) | Claude |
| 2 | US sources, SEC results, exchange rates | Helium | Astra (high) |
| 3 | Silver, Gold, models, quality checks, jobs, schedules | Sol | Claude |
| 4 | Dashboard API, live prices, tracking | Astra (medium) | Claude |
| 5 | Wiki and workspace pages; then the Reader limits in the workspace | Helium; then Astra (medium) | Astra (high); then Claude |
| 6 | Assistant | Sol | Claude |
| 7 | UI | Helium | Astra (high), then Claude for look and feel |
| 8 | Full US backfill and a check of both countries on the running stack | Claude | Astra (high) |

**India must not change.** Before step 1, India's API answers and Silver and Gold tables are saved from a fixed copy of the data. After each step the same run must give the same values, apart from run ids and timestamps, and all existing tests must pass.

**US checks**
- Prices for a sample of stocks match Yahoo, and yearly revenue matches the company's 10-K.
- Session dates are right across a daylight-saving change, a holiday and a half day.
- A US job cannot write to an India path or config file, and the reverse.
- Assistant questions on both screens, including Reliance from the US screen, Apple from the India screen, one comparison and one missing rate.
- A Viewer, a Reader and a Writer are each tried on every route, page and Assistant question in section 11.
- Every US page is searched for `₹`, "Nifty", "NSE", "crore" and "IST".

Work happens on branches with a pull request per repo. The three repos ship together.

## 9. Left to the builder
Module layout beyond `config/markets.py`, column types for new tables, the SEC revenue tag order, request pacing within the limits above, how rows are windowed, and visual details that follow `DESIGN.md`.

## 10. Terms of use and notices (added 30 Dec 2026)
Checked in the providers' own terms on 30 Dec 2026. This is a reading of the terms, not legal advice.

- **SEC:** its content is free to access and reuse. The contact e-mail only identifies the script.
- **FINRA:** its page calls the short-volume files free for non-commercial use, but the site's general terms forbid creating a database from the site and copying it with automated tools. **Short volume is therefore left out (Owner).**
- **Yahoo:** its terms forbid automated collection, and redistribution without permission. This already applies to the Indian data. The risk grows when other people can see the data. The owner decides who gets access.
- **Notice on US pages:** "For research and education only. Not financial advice. Data may be delayed or wrong. FinAiMine is not affiliated with Yahoo, the SEC, Nasdaq, NYSE or S&P Dow Jones Indices." A notice informs readers. It does not grant rights to the data.

## 11. Who can see US data (Owner, 30 Dec 2026)
Self sign-up stays on. Accounts made that way are Viewers. **Viewers and Readers get the India screen and nothing about US stocks. Writers, Contributors and the Admin get both.** The rule is fixed in code and has no setting. It is enforced on the server; hiding the dropdown alone would not be enough, because Readers can also use the SQL editor and other workspace pages.

| Where | What a Viewer or Reader gets |
|---|---|
| Dashboard | No dropdown. `/us/…` links open India. |
| API | 403 for anything US |
| Assistant | India only. Asked about Apple, it says US stocks aren't available to this account. |
| Tables, Storage, Wiki, Data Assistant, Config, Jobs, Runs, Schedules, Pipelines, Tracking requests | US entries are left out, and their direct links answer 404 (a page asked for with `market=us`: 403) |
| SQL editor | Queries on `us_*` databases are refused. Other people's US queries and results aren't shown. |
| Notebooks and their output | Hidden if they name a US table, job or config path |

- When a Writer becomes a Reader, saved US watchlists, chats and requests are kept but hidden. They return if the role is raised again.
- Limit: a notebook that shows US figures without naming any US table, job or path can't be recognised. Contributors should keep such notebooks out of the shared folder.
- While a US job runs, a Reader sees "Another job is running" without its name, so the queue still makes sense.
