# FinAiMine-UI

FinAiMine-UI is the React dashboard for exploring Indian stocks, mutual funds and news. It reads end-of-day data from the FinAiMine API. The Data workspace handles sign-in and runs the pipeline. A dash (`—`) indicates an unavailable value.

**Start here:** [Docker deployment](#run-in-docker) · [Local and sample modes](#run-it) · [Assistant](#the-assistant) · [Repository structure](#repository-structure)

## What you can do

- **Markets** (`/`): the Nifty 50 line, breadth, movers, a market-cap map coloured by the day's move, news sentiment and the model's next-session read.
- **Stocks** (`/stocks`) and **a stock** (`/stocks/:symbol`): a sortable, filterable table; a chart (candles, indicators, compare, your own formulas, drawing tools) with detail panels.
- **Funds** (`/funds`, `/funds/:code`): the same shape for mutual funds, with NAV, returns and drawdown.
- **News** (`/news`), **Watchlist** (`/watchlist`) and a docked watchlist beside every page, plus a command palette (Ctrl or Cmd K) to jump to any stock or fund.
- **Assistant** (`/assistant`, `/assistant/:id`): a streamed chat about the data. It shows what it is doing from the moment a question is sent (waiting, reading a table, writing), keeps writing while you look at a chart, and ends every answer with the tables it read and *Not financial advice.* Chats are listed in the dock; a stock page and the command palette have a way in (see below).

The design intent is in [`PRODUCT.md`](PRODUCT.md). The design spec, the API contract and the plan are in [`docs/superpowers`](docs/superpowers).

## Run it

Use Node.js 22 and npm from the repo root. Run `npm ci` to install the locked dependencies. For a live development session, copy `.env.example` to `.env.local` once, set the browser URLs and run `npm run dev`. Visit [localhost:5173](http://localhost:5173). Stop the Docker UI first if it already owns that port.

To look around without a backend, run it on generated data:

```bash
npm run dev -- --mode sample   # reads .env.sample: sample data, dev sign-in
```

Sample mode shows a fixed **SAMPLE DATA — not real prices** ribbon on every page. Nothing in it is real.

## Run in Docker

### First deployment

Use Docker with Compose v2 or newer. The production image builds the app with Node.js and serves static files with unprivileged nginx. No Node.js installation is needed on the host.

1. Start [Data](https://github.com/AlexLX4773H/FinAiMine-Data#docker-quick-start) to create `finaimine-net`, then start [AI](https://github.com/AlexLX4773H/FinAiMine-AI#run-in-docker). Check [API health](http://localhost:8000/api/health) before signing in.
2. From this repo's root, copy `deploy/.env.example` to `deploy/.env` once. Use `Copy-Item deploy/.env.example deploy/.env` in PowerShell or `cp deploy/.env.example deploy/.env` in Bash.
3. Set the following values for a local deployment. These URLs must resolve **in the browser**. Keep credentials out of all `VITE_*` settings because the compiled JavaScript is public to users.

   ```dotenv
   VITE_API_URL=http://localhost:8000
   VITE_WORKSPACE_URL=http://localhost:8090
   VITE_DATA_MODE=api
   VITE_AUTH_MODE=session
   ```

4. Set Data's `JOBRUNNER_RETURN_ORIGINS` and AI's `UI_ORIGINS` to `http://localhost:5173`. For access from another machine, replace `localhost` in all four browser-facing URLs with the same server hostname. Apply any changes to the other services before signing in.
5. Build and start the UI from the repo root.

   ```sh
   docker compose -f deploy/docker-compose.yml config --quiet
   docker compose -f deploy/docker-compose.yml up -d --build --wait
   docker compose -f deploy/docker-compose.yml ps
   ```

### Check the running app

Open [Markets](http://localhost:5173) using `localhost` consistently across all services. Sign in with a workspace account. Check the **NSE close** date and the number of stocks with one-day returns. Open a stock chart, then ask [Assistant](http://localhost:5173/assistant) a question and check its sources.

| Symptom | What to check |
|---|---|
| Date looks old | The date is the latest stored NSE session. The active tab refreshes the overview every five minutes. Check the latest pipeline log, API warehouse mount and sample-data ribbon. |
| Few stocks in the breadth bar | The chart includes only stocks with one-day returns. Check the coverage count and the Data job's QA warnings. |
| Sign-in loops or returns to Jobs | Check the two allowed origins and use the same hostname on all ports. Mixing `localhost` and `127.0.0.1` breaks shared login. |
| Send is disabled | Check the API's chat status and confirm the host has `qwen3.5:9b` installed in Ollama. |

For logs use `docker compose -f deploy/docker-compose.yml logs --tail 100 finaimine-ui`. Use the same file with `stop` or `start` for routine operation. After a change to `deploy/.env`, rerun the build and start command above. Vite embeds these values during the build.

## Configuration

All settings are Vite environment variables, read once at start-up by `src/env.ts`. A value that is set but not one of the allowed choices stops the app with a message, rather than being ignored.

| Variable | Values | Default | What it does |
|---|---|---|---|
| `VITE_API_URL` | a URL | `http://localhost:8000` | The FinAiMine API. |
| `VITE_WORKSPACE_URL` | a URL | `http://localhost:8090` | The Data workspace, where people sign in and manage their account. |
| `VITE_DATA_MODE` | `api`, `sample` | `api` | `sample` serves generated data from inside the app and never calls the API. |
| `VITE_AUTH_MODE` | `session`, `dev` | `session` | `dev` skips sign-in and signs in as a fixed `dev` user. |
| `VITE_PREFS` | `server`, `local` | `server` in api mode, `local` in sample mode | Where watchlists, chart layouts and drawings are kept: on the server, or in `localStorage` under `finaimine:<user>:<key>`. |

A production build refuses `VITE_AUTH_MODE=dev` unless the data is also `sample` (`src/buildGuard.ts`), so a build cannot ship with sign-in switched off against live data. In an `api` build the sample generator is not in the bundle: `VITE_DATA_MODE` is a build-time constant, so the bundler drops it.

## How sign-in works

The app has no sign-in form and never sees a password. Accounts are created by a FinAiMine admin in the Data workspace. The app calls the API with the workspace's session cookie (`credentials: include`); when the API answers that nobody is signed in, the app shows a "Sign in" page whose button goes to `${VITE_WORKSPACE_URL}/login?next=<where you were>`, and the workspace sends you back after you sign in. The account menu links to the workspace's account page. In dev auth (`VITE_AUTH_MODE=dev`) none of that happens.

## The assistant

The page talks to the FinAiMine API's chat routes (`/api/chat/status`, `/api/chat/sessions`, and `POST /api/chat/sessions/{id}/messages`, which streams server-sent events: `accepted`, `status`, `step`, `token`, `title`, `done` or `error`). The contract is in [`docs/superpowers/specs/2026-12-10-platform-api-contract.md`](docs/superpowers/specs/2026-12-10-platform-api-contract.md) and the design in [`docs/superpowers/specs/2026-12-21-assistant-design.md`](docs/superpowers/specs/2026-12-21-assistant-design.md). The model runs on the API's side; if it is not running the page says so and Send is off.

- **Ways in:** the sidebar's Assistant item (on a phone, the last cell of the bottom bar, while the page's Chats button opens the chat list in a drawer), *Ask about SYMBOL* in a stock's Details, and the command palette, where `Ask the assistant: "…"` opens a new chat and sends what you typed. While an answer is being written in a chat you are not looking at, the Assistant navigation item shows `WORKING` (a dot on a phone), and a toast says *Answer ready* when it finishes.
- **What stops an answer:** Stop, deleting the chat, and closing or reloading the tab. Moving to another page or chat does not.
- **Sample chat:** in sample mode (`--mode sample`) the assistant is scripted and answers four starting prompts and a short generic reply from the sample data, with no model and no network. Its chats live in the page's memory, so a reload starts empty. Open `/assistant?sampleChat=slow` to slow it down (five seconds of thinking, a word every quarter second), which is how the end-to-end tests watch a run. An `api` build has no sample chat code in it.

## Build and test

```bash
npm run build                  # type-check, then a production build into dist/
npm run build -- --mode sample # the same, on sample data (what the end-to-end tests use)
npm run preview                # serve dist/
npm test                       # unit and component tests (Vitest, jsdom)
npm run test:e2e               # browser tests (Playwright), desktop 1440x900 and mobile 390x844
npx tsc --noEmit               # types only
npm run lint                   # ESLint, type-aware, no warnings allowed
```

ESLint (`eslint.config.js`) checks types across `src/` and `e2e/` (each has its own tsconfig). On top of the recommended rules it enforces the imports rule (no `import()`, no `import('…')` in a type, no import below other code) and exhaustive switches over unions and enums; a default case may stay for the `never` check. It runs the two classic React hooks rules, not the plugin's React Compiler rules, since the app is on React 18 without the compiler.

The unit tests mock the chart library, so `klinecharts` is pinned to an exact version and an upgrade must run `e2e/chart.spec.ts` (`npx playwright test chart`) before it is merged. The Playwright run builds the app in sample mode into `dist-e2e/` (not `dist/`) and serves that on port 4173 itself; it never reuses a server that is already running, so free the port first. First time only, install its browser with `npx playwright install chromium`. The end-to-end tests cover every route, the chart (an indicator, a trend line that survives a reload, a formula, a compare line), the assistant on the sample chat (a streamed answer with steps and sources, a slow run that keeps changing every second, Stop, leaving a running chat, reloading, renaming and deleting a chat, the entry points, no sideways scroll on a phone), an accessibility scan (axe, with WCAG 2.2 AA and best-practice rules; serious and critical findings fail the run) and forced-colours checks (up and down still differ when the browser drops fills; the assistant's step marks stay visible).

## Stack

React 18, TypeScript, Vite, React Router, TanStack Query, Radix UI primitives, cmdk, sonner, and klinecharts behind a small `ChartEngine` adapter. Plain CSS modules over the tokens in `src/styles/tokens.css`; system font only.

## Repository structure

| Path | Contents |
|---|---|
| `Dockerfile`, `deploy/` | Multi-stage build, Compose settings and nginx routing for direct links |
| `public/`, `index.html` | Static assets and browser entry point |
| `src/` | React application, API clients and colocated tests |
| `e2e/`, `playwright.config.ts` | Desktop and mobile browser checks |
| `docs/` | API contract, design decisions and implementation plans |

### Layout of `src`

- `app/` the shell: top bar, sidebar, dock, routes, providers.
- `data/` the API contract types, the HTTP source, the sample source and the query hooks; `data/chat/` is the same for the assistant (HTTP and sample sources, and the event-stream reader).
- `features/` one folder per area (markets, screener, stock, funds, news, chart, formula, watchlist, glossary, search, assistant).
- `components/` shared pieces (data table, segmented control, skeleton, tooltip, panel error).
- `pages/` one file per route.
- `styles/` tokens and base styles. Colours are defined only there.
