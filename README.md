# FinAiMine-UI

The FinAiMine platform front end: a dark, dense workspace for reading the Nifty 50 and a set of mutual funds. It is a React single-page app that reads the FinAiMine API; it holds no data of its own, and shows `—` with a reason wherever the API has none.

What is in it:

- **Markets** (`/`): the Nifty 50 line, breadth, movers, a market-cap map coloured by the day's move, news sentiment and the model's next-session read.
- **Stocks** (`/stocks`) and **a stock** (`/stocks/:symbol`): a sortable, filterable table; a chart (candles, indicators, compare, your own formulas, drawing tools) with detail panels.
- **Funds** (`/funds`, `/funds/:code`): the same shape for mutual funds, with NAV, returns and drawdown.
- **News** (`/news`), **Watchlist** (`/watchlist`) and a docked watchlist beside every page, plus a command palette (Ctrl or Cmd K) to jump to any stock or fund.
- **Assistant** (`/assistant`): a placeholder page; the assistant itself is not built yet.

The design intent is in [`PRODUCT.md`](PRODUCT.md). The design spec, the API contract and the plan are in [`docs/superpowers`](docs/superpowers).

## Run it

```bash
npm install
cp .env.example .env.local     # then adjust; never commit real values
npm run dev                    # http://localhost:5173
```

To look around without a backend, run it on generated data:

```bash
npm run dev -- --mode sample   # reads .env.sample: sample data, dev sign-in
```

Sample mode shows a fixed **SAMPLE DATA — not real prices** ribbon on every page. Nothing in it is real.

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

The unit tests mock the chart library, so `klinecharts` is pinned to an exact version and an upgrade must run `e2e/chart.spec.ts` (`npx playwright test chart`) before it is merged. The Playwright run builds the app in sample mode into `dist-e2e/` (not `dist/`) and serves that on port 4173 itself; it never reuses a server that is already running, so free the port first. First time only, install its browser with `npx playwright install chromium`. The end-to-end tests cover every route, the chart (an indicator, a trend line that survives a reload, a formula, a compare line) an accessibility scan (axe, with WCAG 2.2 AA and best-practice rules; serious and critical findings fail the run) and a forced-colours check (up and down still differ when the browser drops fills).

## Stack

React 18, TypeScript, Vite, React Router, TanStack Query, Radix UI primitives, cmdk, sonner, and klinecharts behind a small `ChartEngine` adapter. Plain CSS modules over the tokens in `src/styles/tokens.css`; system font only.

## Layout of `src`

- `app/` the shell: top bar, sidebar, dock, routes, providers.
- `data/` the API contract types, the HTTP source, the sample source and the query hooks.
- `features/` one folder per area (markets, screener, stock, funds, news, chart, formula, watchlist, glossary, search).
- `components/` shared pieces (data table, segmented control, skeleton, tooltip, panel error).
- `pages/` one file per route.
- `styles/` tokens and base styles. Colours are defined only there.
