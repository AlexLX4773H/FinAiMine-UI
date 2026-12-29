# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

A mix of people: some read charts confidently (they know TradingView or a broker terminal), others are learning to invest. Each person has an account the admin creates in the FinAiMine Data workspace (the "jobs" app), and signs in to this app with that same account.

## Product Purpose

The place where FinAiMine's users look at what the warehouse knows and work with it:

- browse the Nifty 50 stocks, the Nifty 50 index and a short list of Indian mutual funds;
- check mutual fund SIP and lump-sum returns in the Funds Calculator (Past performance on real AMFI NAVs and Expected return, with Direct vs Regular comparison);
- read the news with its sentiment, on its own page;
- upload a broker or fund holdings file and see their own portfolio the way the Nifty 50 is shown;
- open a stock and study it on a TradingView-style chart, adding indicators, drawings, their own formulas and comparisons;
- later (future scope), ask an AI assistant about stocks, funds, how to invest and what to watch out for.

Success: a learner can open a stock and understand what the numbers say; an experienced user can set up the chart they want and come back to it.

## Positioning

Built on FinAiMine's own Delta warehouse, so it shows what most stock apps don't:

- NSE delivery % and delivery spikes (how much of the traded volume was actually taken into demat accounts rather than traded intraday);
- every stock's return against the Nifty 50 (`excess_return`);
- daily news sentiment per stock, with the article counts behind it;
- a next-session return model shown with its zero-return baseline and whether it beats that baseline. It never shows a "confidence %".

## Operating Context

- Data is end-of-day. The Data pipeline runs on a schedule in the jobs app; prices are NSE session closes, not live ticks. News timestamps are in IST.
- Prices are in Indian rupees (₹). Large figures read naturally in lakh and crore for Indian users.
- The Data workspace, Spark and the warehouse run on the owner's CasaOS home server. This app reads through the FinAiMine-AI FastAPI backend, which reads Gold and Silver tables with `deltalake` (never Spark per request).
- Universe: `FinAiMine-Data/config/defaults/universe.json` (Nifty 50 constituents, `^NSEI`, mutual fund scheme codes), editable by the admin.

## Capabilities and Constraints

- Stack: the existing React 18 + Vite + TypeScript app in this repo.
- Sign-in reuses the Data workspace accounts (roles reader < writer < contributor < admin). Any signed-in role may use this app.
- Read-only on market data: no orders, no trading, no broker connection. A portfolio comes from a file the person uploads and names (never prefilled and never suggested from the file name). The browser reads the file in a worker; labelled identity lines stay local, ISINs and exchanges are validated, and only identifying fields (and confirmed quantities and costs) reach the server, where Data encrypts stored portfolios with a key only its web app has. Tracking request names are visible to the admin and workspace users, not who asked or how much is held. A portfolio switcher appears from the first portfolio.
- A portfolio belongs to one permanent `account_id` (a recreated account with the same name gets a new one) and is never shown to another account. Every portfolio and tracking call carries `X-FinAiMine-Expected-User` and `X-FinAiMine-Expected-Account`. Signing out clears the remembered portfolio id from this device. Its chart is today's holdings at past prices and says so.
- Missing data stays missing: never zero-filled, never invented. The UI says what is missing.
- The model target is the next-session return (and multi-horizon guesses from `1D` to `1Y` on the Predictions page across Market-wide, Stock-specific and Sector peers models). Show predicted return, baseline, `beats_baseline` (both better direction than always guessing up and lower error than zero) and test direction accuracy; never a made-up confidence number.
- Stock filings (shareholding pattern, quarterly/yearly financial performance, and extended fundamentals such as ROE, book value, face value and sector P/E) come from NSE filings. Missing or inapplicable values stay missing (`—`). No scope toggle is shown; the backend scope used (`Consolidated` or `Standalone`) is shown as read-only metadata.
- The **Funds Calculator** supports **Past performance** (on published AMFI NAVs from the warehouse, cache or `mfapi.in`) and **Expected return** for SIPs and lump sums, with yearly step-up, Direct vs Regular comparison on the same schedule, 0.005% stamp duty from 1 Jul 2020, and XIRR (SIP) / CAGR (lump sum). Amounts stay in the browser and are never sent to the server. Exit loads, taxes and IDCW payouts are not included.
- Not financial advice. Model and AI output carries that, stated plainly.
- AI assistant: future scope. It runs on FinAiMine-AI (Ollama, Qwen 3 8B).
- Each user has a watchlist, kept in a dock beside every page.
- Watchlists, chart layouts, drawings and formulas belong to the signed-in user and are saved on the server (FinAiMine-AI). Until that exists, they are saved in the browser under the user's name.
- Layout (owner's choice): a sidebar like the Data workspace's with icons, which collapses to an icon rail on smaller windows, plus a watchlist dock on the right that can also be collapsed. Both open bars can be dragged to adjust their width, with a reset button in the top bar.

## Brand Commitments

- Name: FinAiMine. Wordmark `◆ FINAIMINE` in letter-spaced caps, as in the Data workspace.
- Mark: the gold diamond, `FinAiMine-Data/jobrunner/static/logo.svg`.
- Palette pinned by the owner: Black, Gold and Silver, matching the Data workspace theme (`FinAiMine-Data/jobrunner/static/theme.css`). The two apps should read as one product.
- It must not look AI-generated: no glassmorphism, neon glows, gradient text or purple-cyan gradients.

## Evidence on Hand

- Real data: the Gold tables (`gold_stock_features`, `gold_sentiment_agg`, `gold_predictions`, `gold_portfolio_summary`) and Silver tables (`silver_news`, `silver_mutual_funds`, `silver_fundamentals`, `silver_shareholding`, `silver_financial_results`, `silver_company_profile`).
- The current UI's mock data (US tickers in dollars, an "84.5% confidence" prediction) is wrong for this product and must not be reused.
- No testimonials, user counts or performance claims exist. Do not invent any.

## Product Principles

1. Show the evidence, not a verdict. Every model or sentiment figure comes with what it is measured against.
2. Be honest about time. Every number carries its as-of date; end-of-day data never pretends to be live.
3. Dense by default, explained on demand. Experienced users get the full screen; learners get the meaning one step away.
4. Missing stays missing, and says why.
5. One product with the Data workspace: same login, same palette, same mark.
