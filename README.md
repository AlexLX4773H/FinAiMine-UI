# FinAiMine-UI

The dashboard for FinAiMine, a self-hosted research platform for Indian stocks and mutual funds.

This is where you look at what the warehouse knows: how the market did today, which stocks saw unusual delivery, what the news is saying, and how a share compares with the Nifty 50. Upload your broker's holdings file and it shows your own portfolio the same way. If you're learning, explanations are built in. If you already read charts, you get indicators, drawings and your own formulas.

It holds no market data itself. It is a React app served by nginx, which passes requests on to the other two repositories:

| Repository | What the dashboard uses it for | Default port |
|---|---|---|
| **FinAiMine-UI** (this one) | The dashboard you open in a browser | 5173 |
| [FinAiMine-Data](https://github.com/AlexLX4773H/FinAiMine-Data) | Sign-in, prices, funds, news, watchlists, portfolios and tracking requests | 8090 |
| [FinAiMine-AI](https://github.com/AlexLX4773H/FinAiMine-AI) | The Assistant page | 8000 |

**Contents:** [What you can do](#what-you-can-do) · [Your portfolio](#your-portfolio) · [When a service is missing](#when-a-service-is-missing) · [Before you start](#before-you-start) · [Windows](#deploy-on-windows) · [Linux](#deploy-on-linux) · [CasaOS](#deploy-on-casaos) · [Settings](#settings) · [Update or rebuild](#update-or-rebuild) · [Development](#development)

## What you can do

| Page | What it shows |
|---|---|
| **Markets** | The Nifty 50, Bank Nifty and SENSEX, each with a market map of its tracked members and selectable timeframes (`1D` to `All`), gainers and losers, market breadth, sentiment and a Market-wide model summary. Every panel has a top-right arrow to minimise or reopen it, saved per account |
| **My Portfolio** | Your own holdings from an uploaded file: named page heading, value, invested cost, day change, profit or loss, a chart against the Nifty 50, movers, a map coloured by price change (`1D` to `All`) or your profit or loss, news sentiment and Market-wide model estimates. Every panel can be minimised and reopened with its top-right arrow, saved per account |
| **Stocks** | A screener for tracked stocks, with company logos, filters and columns you choose, including the Piotroski F-score and the Magic Formula rank |
| **Stock detail** | A full chart, Scores (the nine Piotroski checks and the Magic Formula rank), two-column Fundamentals (with ROE, Book value, Face value, Sector P/E and TTM ratios), Financial performance (Quarterly/Yearly Revenue and Profit with losses below zero), Shareholding pattern tabs (Promoters, Public, DIIs, FIIs), news and performance against the Nifty 50 |
| **Funds** | NAV history and returns for tracked mutual funds |
| **Funds Calculator** | Past-performance and expected-return calculators for mutual fund SIPs and lump sums, with Direct vs Regular comparison |
| **News** | Recent headlines with a sentiment label |
| **Predictions** | Model picker across Market-wide (`pooled-gb`), Stock-specific (`stock-gb`), Sector peers (`sector-gb`) and historical models, separate **Real guesses** and **Tested on past prices** cards, **Latest guesses** across horizons (`1D` to `1Y`) with search by symbol or company name (and a plain note when most guesses point the same way), and per-stock **Guess history** (when enabled for your account). Every section card has a top-right arrow to minimise or reopen it, saved per account |
| **Watchlist** | Your own list of stocks and funds, also docked beside every page |
| **Tracking** | Search for a stock, ETF or fund that isn't tracked yet, ask for it to be added, and follow the request. Upload a holdings file to ask for many at once |
| **Assistant** | Ask questions in plain language and see which data was looked up |
| **Account** (`/profile`) | Save an unverified email, change your password and request a higher access level |

The stock chart supports intraday views (`1D` and `2D` at 5-minute bars, `1W` merged to 15-minute bars in IST, polled gently only while open and visible) and daily ranges from `2W` to `All` (fund charts start at `1W` on daily NAVs). Ranges switch to a dropdown menu when the bar is narrow. It supports daily/weekly/monthly bars (turned off when the range is too short), and common indicators such as SMA, EMA, RSI, MACD, Bollinger Bands and Golden Cross (the 50- and 200-day averages, with a marker where they cross). Each indicator and formula can be on the chart once: clicking it again in the menu removes it. Piotroski F-score and Magic Formula are drawn from the day each year's results were known. It also has some built on FinAiMine's own data: NSE delivery percentage, delivery spikes, news sentiment and return against the Nifty 50 (daily views only). You can draw on it, compare securities, write formulas and save layouts.

- **Prices are end of day**, in rupees, from NSE sessions. Nothing here is a live tick.
- **Adjustable side bars:** on desktop and wide windows, drag the border beside the left bar or right dock to resize it (or focus the border and use the arrow keys, `Home`, `End` or `Enter`). Double-click a border to return that side to its standard width, or use **Reset widths** in the top bar to reset both. Custom widths are saved with your account settings.
- **Company filings** (shareholding pattern, quarterly/yearly financial performance, and extended ratios) come from NSE filings. Missing figures stay `—` (for example, P/E for loss-making companies, debt to equity for banks, and filings for ETFs).
- **Scores need full annual figures.** Most banks and insurers don't report some of them (current assets, gross profit), so they have no Piotroski F-score. The Magic Formula ranks tracked stocks against each other and leaves out financial and power companies (utilities in the US), as its author does.
- **Missing values are shown as missing**, never as zero.
- **Model estimates appear with their baseline**, so you can judge whether they are useful. Markets, Portfolio and Stock Details show the default **Market-wide** model (`pooled-gb`); the Predictions page lets authorised users switch between **Market-wide**, **Stock-specific** (`stock-gb`) and **Sector peers** (`sector-gb`).
- **Funds Calculator** has two modes: **Past performance** (uses real AMFI NAVs from the warehouse, cache or `mfapi.in`, shows XIRR for SIPs and CAGR for lump sums, deducts 0.005% stamp duty from 1 Jul 2020, supports yearly step-up, and compares Direct vs Regular plans over the exact same schedule) and **Expected return** (projects a SIP or lump sum at the rate you enter, with optional yearly step-up). Amounts you enter stay in your browser and are never sent to the server. Exit loads, taxes and IDCW payouts are not included.

You can't place orders here, and nothing it shows is financial advice.

## India and United States

Accounts with **Reader+**, **Writer**, **Contributor** or **Admin** access get a country dropdown right after the search bar (**India** and **United States**). **Viewer** and **Reader** accounts see the India screen only: no dropdown, no US requests, and any `/us/…` address opens India. The server enforces this; the dashboard follows `us_access`.

- **Separate screens and saved state:** US pages live under `/us/…` (dollars, New York time labelled ET, S&P 500, SEC filings and Ownership). Funds, the Funds Calculator and My Portfolio are India-only. Watchlists, chart layouts, drawings, recent searches, table columns and Assistant chats are kept per country.
- **Cross-country Assistant disclaimer:** when an Assistant answer uses data from the other country, it shows both currencies as returned by the server and ends with: *"Comparing stocks between countries is experimental and can give mixed results."*

## Your portfolio

1. Export your **holdings** report from your broker or fund app. A trade book or order book won't work, because it lists trades and not what you hold.
2. On **My Portfolio**, choose **Upload** (or **Add a portfolio** in the portfolio switcher), give the portfolio a name, and pick the file. Leave account numbers, PANs and e-mail addresses out of the name.
3. Check what was found. You can correct a quantity or cost, choose between similar names, edit the portfolio name, or leave a row out.
4. Save it as a new portfolio. To replace an existing portfolio from a file, open it and choose **Manage → Replace from a file**. You can keep up to 10; the portfolio switcher shows as soon as you have one, and **All portfolios** adds them up when you have two or more.

Anything FinAiMine doesn't track yet is requested for you unless you untick that box (the upload dialog notes that the names are visible to the admin and to people with workspace access, not who asked or how much is held). It shows a price after the admin approves the request and the next daily refresh has run. Until then the page lists it and leaves it out of the totals.

| File | What is read |
|---|---|
| CSV, TSV, Excel (`.xlsx`, `.xls`, `.xlsm`) or a saved HTML table | A table with a column for the name, symbol or ISIN and one for the quantity. A cost column is optional |
| PDF | A CAMS or KFintech fund statement, an NSDL or CDSL statement, or a broker report with text in it. A scanned picture can't be read |

The column names used by Zerodha, Groww, Upstox, Angel One and other apps are recognised, but only the Zerodha Kite CSV headings were checked against a published example. The rest are best guesses, tested on made-up files. Apps change their exports, so compare the review list with your app before saving. If a file isn't read well, make a CSV with the headings `Symbol`, `ISIN`, `Quantity` and `Average cost`.

Limits are 10 MB, 500 holdings and 60 PDF pages. Government and corporate bonds, gold bonds, foreign shares and partly paid shares can't be used, and the review list says so.

**What leaves your device.** The browser reads the file itself in a worker. The file, its name, lines above or below the holdings table (such as your name, client code, PAN, address or demat number) and any PDF password are never sent. Labelled identity/footer lines are skipped locally, ISINs are checked for shape and check digit (invalid ones stay local as `bad_isin`), `exchange` is sent only when it is `NSE` or `BSE`, and a name-only row is sent only when the table has a quantity column with a sensible quantity. Symbols and names that look like a PAN, an e-mail address, 9+ digits or a labelled identifier (`Client ID: AB1234`, `Demat IN12345678`) are dropped before sending. The quantities and costs you confirm are then saved on FinAiMine-Data under your account's permanent `account_id`, encrypted with a key only its web app has. Other dashboard users can't see them. Signing out removes your remembered portfolio id from this device. Someone with access to the server's web app or key can read stored portfolios, including Contributors who can run code on it.

**What the figures mean.** Stocks use the latest close and funds their latest NAV, with the dates shown. **Invested** and **Profit or loss** cover only holdings that have both a recent price and a known cost; unpriced holdings are excluded, and in **All portfolios** a merged holding's cost is treated as unknown if any contributing portfolio lacks a cost. When nothing was paid in total, **Invested** is ₹0 and the percentage is left blank. The holdings map can switch between **Price change** (how the share or fund moved over the chosen range, not your gain) and **My profit or loss** (what each holding is worth now compared with what you paid for it). The chart applies today's holdings to past prices, so it isn't your account's history.

**Logos** are links to Wikimedia or company websites, found by FinAiMine-Data. Your browser loads each picture directly from that host with `referrerPolicy="no-referrer"`, so the host sees your IP address but not the page you were on. A company without a confirmed logo shows its initials.

## When a service is missing

The dashboard starts and loads by itself. If another service can't be reached, a banner at the top says which one, and the parts that depend on it are greyed out. A failed check is repeated after 2 seconds before the banner appears, so a brief drop goes unnoticed. The dashboard keeps checking and recovers by itself.

| What's offline | What still works |
|---|---|
| **AI** | Everything except the Assistant |
| **Model** (Ollama isn't running or doesn't have the model) | Everything, but the Assistant can't answer. Earlier chats still open. The dashboard tries 5 times, then waits until you choose **Retry**, return to the tab or open the Assistant |
| **Data** | The page you are on stays, with what had already loaded. Other pages, sign-in and new market data wait until Data is back |

## Before you start

You need Git and Docker with Compose v2 (`docker compose version` should print a version). Node.js isn't needed, because the build happens inside Docker. The build needs internet access to `registry.npmjs.org` and `cdn.sheetjs.com`, where the spreadsheet reader is published.

Accounts come from FinAiMine-Data, so deploy that first. Its admin creates users on the **Users** page, and the same username and password work here. If the admin enables self-sign-up (`JOBRUNNER_SIGNUP_ENABLED=true` on Data), the sign-in screen replaces the admin-only notice with a **Create an account** link that creates a `viewer` account.

- **What Viewers can use:** markets, stocks, funds, news, watchlists, saved layouts, tracking requests and the Assistant. Predictions are hidden unless enabled by the admin, and Data workspace and wiki links are not shown.
- **Account page (`/profile`):** available from the user menu for every role. Users can add or clear an optional unverified email (used only for access requests, not sign-in or recovery), change their password (signs out other devices and Data workspace sessions while keeping the current tab signed in), and request a strictly higher role (**Reader**, **Reader+**, **Writer** or **Contributor**) or withdraw a pending request. Admin accounts are managed outside the dashboard.
- **Access levels:** **Reader** adds predictions and read-only Data workspace access (tables, SQL and wiki); **Reader+** adds US stocks; **Writer** adds running jobs. All three see predictions on a public dashboard, but can open the Data workspace only on the home network. **Contributor** is trusted access that adds editing settings and running notebooks and custom code on the server.
- **Separate sessions:** the dashboard and the Data workspace keep separate cookies (`finaimine_ui_session` and `finaimine_session`), so you can use a different account in each.

> [!WARNING]
> On a home network, the container speaks plain HTTP. Never forward port `5173`, `8090` or `8000` directly to the internet. To publish remotely, use an HTTPS tunnel with two separate hostnames as described in [Publishing behind an HTTPS tunnel](#publishing-behind-an-https-tunnel).

## Deploy on Windows

Use Docker Desktop with Linux containers. Run these in PowerShell:

```powershell
git clone https://github.com/AlexLX4773H/FinAiMine-UI.git
cd FinAiMine-UI
if (!(Test-Path deploy/.env)) { Copy-Item deploy/.env.example deploy/.env }

# The defaults suit Data and AI on this PC. Otherwise edit the addresses, then save and close Notepad.
Start-Process notepad.exe -ArgumentList deploy/.env -Wait

docker compose -f deploy/docker-compose.yml up -d --build --wait
Start-Process http://localhost:5173
```

## Deploy on Linux

If your user isn't in the `docker` group, put `sudo` in front of each `docker` command.

```bash
git clone https://github.com/AlexLX4773H/FinAiMine-UI.git
cd FinAiMine-UI
[ -f deploy/.env ] || cp deploy/.env.example deploy/.env

# The defaults suit Data and AI on this machine. Otherwise edit the addresses.
nano deploy/.env

docker compose -f deploy/docker-compose.yml up -d --build --wait
curl -fsS http://localhost:5173/healthz
```

Then open `http://<server-ip>:5173`.

## Deploy on CasaOS

CasaOS can't build images, so both options start over SSH. Choose one. They use the same port and project name and can't run side by side.

Replace `192.168.1.50` with your server's address in everything below. If `docker` reports a permission error, put `sudo` in front of it.

```bash
sudo install -d -o "$(id -u)" -g "$(id -g)" /DATA/FinAiMine/src
cd /DATA/FinAiMine/src
git clone https://github.com/AlexLX4773H/FinAiMine-UI.git
cd FinAiMine-UI
```

### Option A: Docker Compose over SSH (recommended)

```bash
[ -f deploy/.env ] || cp deploy/.env.example deploy/.env
docker compose -f deploy/docker-compose.yml up -d --build --wait
```

Open `http://192.168.1.50:5173`. The defaults already reach Data and AI on the same server.

### Option B: Install from the CasaOS web UI

1. Build the image:

   ```bash
   docker build -t finaimine-ui .
   ```

2. In CasaOS, choose **+ → Install a customized app → Import**.
3. Paste this with your server's IP, then install it:

   ```yaml
   name: finaimine-ui
   services:
     finaimine-ui:
       image: finaimine-ui
       pull_policy: never
       environment:
         DATA_URL: "http://192.168.1.50:8090"
         AI_URL: "http://192.168.1.50:8000"
       ports: ["5173:8080"]
       restart: unless-stopped
   x-casaos:
     architectures: [amd64, arm64]
     main: finaimine-ui
     author: FinAiMine
     developer: FinAiMine
     category: Developer
     title: { en_us: FinAiMine Dashboard }
     tagline: { en_us: Charts, news and research for Indian stocks and funds }
     icon: http://192.168.1.50:5173/logo.svg
     port_map: "5173"
     scheme: http
     index: /
   ```

## Settings

Settings live in `deploy/.env`. After a change, run `docker compose -f deploy/docker-compose.yml up -d --wait`. With CasaOS option B, change them in the app's settings instead.

| Setting | Default | Meaning |
|---|---|---|
| `DATA_URL` | `http://host.docker.internal:8090` | Where FinAiMine-Data runs |
| `AI_URL` | `http://host.docker.internal:8000` | Where FinAiMine-AI runs |
| `UI_PORT` | `5173` | The port you open in the browser |
| `VITE_DATA_MODE` | `api` | `sample` shows built-in sample data without Data or AI |
| `VITE_AUTH_MODE` | `session` | Keep this. `dev` is refused when `VITE_DATA_MODE` is `api` |
| `VITE_PREFS` | Empty | Where saved layouts go: `server` (the default with `api`) or `local` (this browser only) |

The `VITE_*` settings are built into the image, so add `--build` after changing them. They end up in the browser, so never put a password or key in them. This container needs no secrets.

`host.docker.internal` means "the machine Docker runs on". Inside a container, `localhost` means the container itself, so don't use it here.

The browser only ever talks to the dashboard's origin. Production builds bake in same-origin proxies (`VITE_DATA_URL=/`, `VITE_AI_URL=/`, `VITE_WORKSPACE_URL=/`), and nginx forwards each request to the internal `DATA_URL` and `AI_URL` upstreams without exposing them to browsers. That lets you change upstream addresses without rebuilding, and accounts/sign-up/access requests need no extra UI environment variables.

### Running on separate machines

Give each machine a static IP. This example uses `192.168.1.10` for Data, `.20` for AI and `.30` for the UI.

| On | File | Set |
|---|---|---|
| UI | `deploy/.env` | `DATA_URL=http://192.168.1.10:8090`<br>`AI_URL=http://192.168.1.20:8000` |
| Data | `deploy/casaos/.env` | `JOBRUNNER_RETURN_ORIGINS=http://192.168.1.30:5173` |
| AI | `deploy/.env` | `UI_ORIGINS=http://192.168.1.30:5173` |

The last two must match the address people type in the browser, including the port. If you use more than one address, list them all with commas. This applies on a single machine too, as soon as you open the dashboard by IP instead of `localhost`.

### Publishing behind an HTTPS tunnel

Use two separate HTTPS hostnames at your tunnel or reverse proxy (never publish FinAiMine-AI publicly):

| Public hostname | Internal target | Access policy |
|---|---|---|
| `https://dashboard.example.com` | `http://localhost:5173` (UI) | Dashboard users |
| `https://data.example.com` | `http://localhost:8090` (Data) | Separate restricted policy (contributors/admin) |

Requirements at the tunnel ingress:

- Terminate HTTPS only, pass a fixed matching `Host` header for each hostname, overwrite `X-Forwarded-Proto` with `https` and overwrite the client IP header (for example `CF-Connecting-IP`) only when direct access to the ports is blocked.
- Deny unmatched hostnames and expose no direct public ports.
- `/workspace` on `dashboard.example.com` does not expose the Data workspace (Data rejects rewritten `/` on public dashboard hosts); contributors and admins open `https://data.example.com/` instead.

If you use Cloudflare:

- **Always Use HTTPS:** turn it on for the domain. Without it, `http://` addresses open unencrypted and the banner reports Data as unreachable.
- **Access:** to open the dashboard to everyone, remove the Access application from its hostname only and keep the one on `data.example.com`. If you do keep Access on the dashboard, add a **Bypass** policy for its `/health/` path. The health checks don't send cookies, so Access would block them and the banner would report both services as unreachable.
- **HTTP/3 (with QUIC):** if the banner reports Data and AI as unreachable at the same moment while both are running, try turning this off under **Speed → Settings → Protocol Optimization**. Some networks handle HTTP/3 badly.

Matching service settings (replace `example.com` with your own hostnames):

| On | Set |
|---|---|
| UI (`deploy/.env`) | Keep internal `DATA_URL` and `AI_URL` (same-origin production; no new UI variables) |
| Data | `JOBRUNNER_DASHBOARD_HOSTS=dashboard.example.com`<br>`JOBRUNNER_DATA_HOSTS=data.example.com`<br>`JOBRUNNER_DATA_URL=https://data.example.com` (optional; enables the Data workspace link for contributors/admins on the dashboard)<br>`JOBRUNNER_RETURN_ORIGINS=https://dashboard.example.com`<br>`JOBRUNNER_CLIENT_IP_HEADER=CF-Connecting-IP` (only behind a trusted overwriting ingress)<br>`JOBRUNNER_SIGNUP_ENABLED=false` initially (turn on after verifying backups, host checks and access policy) |
| AI | `UI_ORIGINS=https://dashboard.example.com`<br>Keep `WORKSPACE_URL` pointing to Data on the internal network; do not expose port `8000` |

On a home or office network, loopback addresses, private/link-local IPs, single-label hostnames, and `.local`, `.lan`, `.home.arpa` or `.internal` names continue to work automatically; `JOBRUNNER_INTERNAL_HOSTS` only adds extra internal names.

### Check the connections

```bash
curl http://localhost:5173/healthz       # the dashboard
curl http://localhost:5173/health/data   # Data, as seen from the dashboard
curl http://localhost:5173/health/ai     # AI, as seen from the dashboard
```

In Windows PowerShell, type `curl.exe` instead of `curl`.

## Update or rebuild

Windows, Linux and CasaOS option A:

```bash
git pull
docker compose -f deploy/docker-compose.yml up -d --build --wait
```

CasaOS option B. The path is where CasaOS normally keeps imported apps:

```bash
git pull
docker build -t finaimine-ui .
sudo docker compose -f /var/lib/casaos/apps/finaimine-ui/docker-compose.yml up -d
```

To rebuild from nothing:

```bash
docker compose -f deploy/docker-compose.yml down --remove-orphans
docker compose -f deploy/docker-compose.yml build --no-cache
docker compose -f deploy/docker-compose.yml up -d --wait
```

This container stores nothing, so there is no data to delete here. Watchlists, layouts and encrypted portfolios (encrypted with a key only the Data web app holds) are saved by Data, and chats by AI. To wipe those, use the clean reset in the [Data](https://github.com/AlexLX4773H/FinAiMine-Data#clean-reset) and [AI](https://github.com/AlexLX4773H/FinAiMine-AI#clean-reset) READMEs. Clearing this site's data in your browser removes what is stored locally (including your last chosen portfolio id per account).

## Troubleshooting

| Problem | What to check |
|---|---|
| The banner says Data or AI can't be reached | Run the connection checks above, then check `DATA_URL`, `AI_URL` and the other machine's firewall |
| Data and AI both drop out briefly, only on the public address | Check the Cloudflare settings under [Publishing behind an HTTPS tunnel](#publishing-behind-an-https-tunnel) |
| Signing in doesn't bring you back to the dashboard, or chat is refused | Add the exact address you use to `JOBRUNNER_RETURN_ORIGINS` on Data and `UI_ORIGINS` on AI |
| Pages load but are empty | Run the full pipeline once in the Data workspace |
| An upload says the instrument lists aren't loaded, or every row is unmatched | Run **Instrument lists (NSE, BSE, AMFI)** once in the Data workspace |
| Every stock shows initials instead of a logo | Run **Company logos** (Wikimedia and company websites) once in the Data workspace |
| The build stops at `npm ci` with a `cdn.sheetjs.com` error | Allow that address through your firewall or proxy, then build again |
| Port 5173 is already in use | Change `UI_PORT` |

## Development

The app uses React 18, TypeScript and Vite, with KLineChart for the charts. It needs Node.js 22.

```bash
npm ci
npm run dev     # local dev server
npm test        # unit tests
npm run lint
npm run build
```

Copy `.env.example` to `.env.local` to point the dev server at your services. [PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md) describe the product and visual rules.
