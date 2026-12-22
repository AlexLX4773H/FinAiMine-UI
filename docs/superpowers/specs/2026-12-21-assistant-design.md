# FinAiMine Assistant: design

> Status: **approved by the owner on 21 Dec 2026** (SQLite chat store, `qwen3.8:latest`). Being built.
> Plans that implement it:
> - FinAiMine-AI: [`docs/superpowers/plans/2026-12-21-assistant-api.md`](../../../../FinAiMine-AI/docs/superpowers/plans/2026-12-21-assistant-api.md)
> - FinAiMine-UI: [`docs/superpowers/plans/2026-12-21-assistant-ui.md`](../plans/2026-12-21-assistant-ui.md)
> - FinAiMine-Data: [`docs/NEW_PLAN_09_PLATFORM_CONTAINERS.md`](../../../../FinAiMine-Data/docs/NEW_PLAN_09_PLATFORM_CONTAINERS.md)
> - Progress across all three: [`../InProgress.md`](../../../../InProgress.md) (workspace root)
>
> It extends [the platform UI design](2026-12-10-platform-ui-design.md) §8.7 (the Assistant page, designed but not built) and [the API contract](2026-12-10-platform-api-contract.md). Once approved, the chat section below is copied into the contract, which stays the single source of truth for field names.

## 1. What and why

The owner wants the Assistant built: a chat on the platform UI that answers questions about the Nifty 50 stocks, the tracked funds and the news by **looking the data up with tools**, running on the **local Ollama** model. Because the local model is slow (see §3), the chat must **stream**: from the moment a question is sent, the user sees what the assistant is doing (waiting for the model, which data it is reading, then the answer as it is written), so it never looks stuck. Chats are **kept per user** and can be reopened. All three parts run in **their own containers**.

## 2. What exists today (found while planning)

- **FinAiMine-AI** already has `POST /api/chat`, `POST /api/stocks/{ticker}/chat` and `WebSocket /ws/chat`, all behind sign-in and the CSRF/Origin checks. Behind them:
  - **The LLM agent never runs.** `agent/agent.py` imports `create_tool_calling_agent` and `AgentExecutor` from `langchain.agents`; the installed LangChain is 1.5.3, where those no longer exist. The import fails inside a `try`, so every question goes to `run_agent_fallback`, a keyword matcher.
  - **The tools break the platform's data rules.** They default to `AAPL`/`MSFT`, fall back to live yfinance, print `$` prices and return invented numbers (`150.0`, `"confidence_score": "78.0%"`) when data is missing.
  - **The websocket "stream" is fake.** It waits for the whole answer, then sends it five words at a time.
  - **`OLLAMA_MODEL` defaults to `qwen3:8b`, which is not installed.**
- **The UI** has the Assistant designed (§8.7) and a placeholder page with no input; the nav item is disabled with a `SOON` chip.
- **FinAiMine-Data** already runs in Docker (five containers on the `finaimine` compose project). FinAiMine-AI and FinAiMine-UI have no container files.
- **Installed and usable:** `langgraph` 1.3.1, `langchain-core` 1.9.3, `langchain-ollama` 1.2.0 (in FinAiMine-AI's `.venv`); FastAPI 0.166 has native server-sent events (`fastapi.sse.EventSourceResponse`).

## 3. The local model, measured

Ollama 0.40.3 on this machine has `qwen3.8:latest` (27.3B, Q4_K_M, 17 GB, capabilities `tools`, `thinking`, `vision`), `deepseek-r1:8b` and `llama3-chatqa`. The GPU is an RTX 3080 with 10 GB, so the 27B model runs partly on the CPU. A probe on 21 Dec 2026 (one tool, a two-line system prompt) measured:

| | Cold (model not loaded) | Warm |
|---|---|---|
| Loading the model | 52.8 s | 0 s |
| Time until it picked the tool | 86.7 s | — |
| Time to first answer word after the tool result | — | 3.6 s |
| Writing speed | 3.5 tokens/s | 6.1 tokens/s |

It chose the right tool with the right arguments (`get_stock_snapshot {"symbol": "RELIANCE"}`) and wrote a correct ₹ answer from the result. **What this means for the design:** a typical answer (one or two tool rounds, then about 300 words) takes roughly 30–90 s warm and over two minutes cold. Streaming, a visible step list, keeping the model loaded (`keep_alive`), warming it at start-up and a short system prompt are therefore requirements, not polish. Reasoning ("thinking") is off by default because it adds minutes at this speed.

> Note for the owner: a smaller model that fits the 10 GB card (for example `qwen3:8b`, about 5 GB) would be roughly ten times faster. The model is one setting (`OLLAMA_MODEL`), so this design works with either; it defaults to `qwen3.8:latest` as asked.

## 4. Goals, non-goals, anti-goals

**Goals**
1. Answers grounded in the warehouse, fetched with tools, with the **sources and their as-of dates** shown under every answer.
2. A **streamed** chat: steps (queued, loading the model, reading X, writing) and the answer text appear as they happen. The user can **stop** a run.
3. **Chat sessions per user**: a list of past chats, reopen, rename, delete.
4. Context: ask about one stock (from its page), about the watchlist, or about funds (§8.7 context chips).
5. LangGraph agent on local Ollama, with OpenAI keys reserved in `.env` for later but **unused**.
6. Each part runs in its own container: Data (existing stack), AI, UI.

**Non-goals (this release)**
- OpenAI or any cloud model at runtime. Only the settings and one factory seam exist.
- An AI brief on Markets, alerts, portfolio advice, uploading files or images (the model has vision, but nothing in the product needs it yet).
- Sharing chats between users, exporting chats, searching inside chats.
- Running Ollama in a container (it stays on the host, where the GPU is).

**Anti-goals** (failure even if it works)
- Any number in an answer that no tool returned, a `0` standing in for missing data, a "confidence %", a `$` price, a US ticker default.
- A spinner or pulsing dots as the only sign of life; a chat that sits silent for a minute.
- Glass, glows, gradient text, chat bubbles, emoji in the chrome (platform design §2 and DESIGN.md).
- One user able to read, list or write another user's chats.

## 5. Approaches considered

### 5.1 Streaming transport

| Approach | Trade-off | Pick |
|---|---|---|
| **Server-sent events over `POST`**, read with `fetch` and a stream reader | Plain HTTP: the existing cookie sign-in, CORS and `require_json_write` CSRF check apply unchanged; easy to test with `TestClient`; stop = abort the request. One direction only, which is all a chat turn needs. | **Chosen** |
| WebSocket (the existing `/ws/chat`) | Two-way, but has to re-implement sign-in and Origin checks per message, reconnect logic, and is harder to test and proxy. | Removed |
| Polling a run id | Simple, but laggy and chatty; poor feel for token streaming. | No |

### 5.2 Where chat sessions are stored (the owner asked for pros and cons)

| Option | Pros | Cons |
|---|---|---|
| **JSON / JSONL files** (one file per session, appended per message) | No dependency; human-readable; trivial append and backup. | Two tabs writing the same file can interleave or corrupt it; listing a user's chats means opening every file; renaming or deleting rewrites files; no transactions (a crash mid-write leaves half a line); per-user isolation is only folder discipline; unreliable on Windows bind mounts. |
| **SQLite** (a `chat.db` file, standard-library `sqlite3`, WAL mode) | Already how FinAiMine-AI stores saved UI state (`core/state_store.py`), so no new container, driver or secret; transactions; indexed "my chats, newest first"; cascade delete; one file to back up; FTS5 search possible later; LangGraph also ships a SQLite checkpointer if ever needed. | One host only (fine: one AI container); must sit on local disk or a Docker volume, not a network share or Windows bind mount; schema changes are hand-written migrations. |
| **MongoDB** (extra container) | Documents fit messages naturally; flexible schema; TTL indexes; scales out and replicates. | One more container (hundreds of MB of RAM on the home server), its own auth, backups and upgrades, a new driver; nothing here needs its scale. |
| **PostgreSQL** (extra container) | Robust, JSONB plus SQL, full-text search, LangGraph has a Postgres checkpointer; the natural next step if the AI service ever runs as several replicas. | Same operational cost as Mongo; more than one home server with a few users needs today. |
| **Redis** | Very fast; pub/sub would allow re-attaching to a running stream. | Memory-first; persistence needs tuning; poor as the only copy of chat history. |
| **LangGraph checkpointer only** (`SqliteSaver`) | Built in; stores full graph state per thread. | Opaque serialized blobs: listing, titling and showing chats in the UI still needs its own tables; ties stored history to LangGraph's internal format and versions. |

**Recommendation: SQLite, behind a small `ChatStore` class.** It matches the existing saved-state store, adds no container, and is more than enough for a home server. The routes only talk to `ChatStore`, so moving to PostgreSQL later means one new class and a copy script, not a redesign.

### 5.3 Agent shape

| Approach | Trade-off | Pick |
|---|---|---|
| **LangGraph `StateGraph`**: an `agent` node (the model with tools bound) and a `tools` node (`ToolNode`), looping until the model answers, with a round limit. **Stateless per turn**: the turn's history is loaded from `ChatStore`. | Explicit, testable with a scripted fake model; `astream(stream_mode=["messages", "updates"])` gives tokens and tool events, which map straight onto the streamed steps; one source of truth for history. | **Chosen** |
| `langchain.agents.create_agent` (LangChain 1.x prebuilt) | Less code, but hides the loop the stream needs to observe. | No |
| LangGraph with a checkpointer as the history store | See §5.2: still needs its own tables for the UI. | No |

## 6. Architecture

```
Browser ── fetch (cookie) ──► finaimine-ui (nginx, static SPA) :5173
   │
   └─ fetch / SSE, credentials: include ──► finaimine-ai (FastAPI) :8000
                                              ├─ sign-in: GET finaimine-jobs:8090/api/whoami (existing)
                                              ├─ /api/... existing data routes (unchanged)
                                              ├─ /api/chat/... sessions + SSE turns  (new)
                                              │     └─ agent runner ─► LangGraph graph ─► ChatOllama ─► host Ollama :11434
                                              │                          └─ tools ─► core builders ─► Warehouse (read-only)
                                              └─ ChatStore (chat.db) + StateStore (user_state.db) in a Docker volume
```

## 7. API (to be copied into the contract)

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

The old `POST /api/chat`, `POST /api/stocks/{ticker}/chat` and `WebSocket /ws/chat` are removed.

### 7.1 Stream events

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

### 7.2 Rules

- **One run per chat** (409 otherwise) and **one model run at a time** across the service (`CHAT_MAX_CONCURRENT_RUNS=1`); up to `CHAT_MAX_QUEUE=8` turns wait, each told its place (`status: queued`); beyond that, 429.
- **Run limits:** at most 4 tool rounds per answer. Two timeouts, both ending in `error: timeout` with the partial text kept: **idle** `CHAT_IDLE_TIMEOUT_S=180` (no token, reasoning or tool result from the model for that long; a cold start measured about 90 s to its first output) and **overall** `CHAT_RUN_TIMEOUT_S=600` from leaving the queue. A slow run that keeps making progress is never cut off by the idle timeout.
- **History sent to the model:** the chat's last 10 messages, each cut to 2,000 characters. Old tool results are not replayed; instead each past assistant message ends with one line naming its steps (`Steps: Reading RELIANCE prices, year to date; Reading the market overview`), so a follow-up such as "And TCS?" knows what was looked up.
- **No reasoning leak:** with `OLLAMA_THINK=false`, any `<think>…</think>` text the model still emits is dropped from tokens and from the stored answer.
- **Title:** the first question, whitespace collapsed, cut at a word boundary to 60 characters plus `…`. No extra model call.
- **Sources** are collected by the server from the tools that ran (each tool result carries `source` and `as_of`), never parsed from the model's text.
- **Context prefetch** (my call, for speed): when a turn's context is a stock, the server runs `get_stock` for it before the model starts, shows it as a step, and gives the result to the model. This saves one slow model round on the most common question.

## 8. The agent

- **Model:** `ChatOllama(model=OLLAMA_MODEL, base_url=OLLAMA_URL, temperature=0.2, keep_alive=OLLAMA_KEEP_ALIVE, num_ctx=OLLAMA_NUM_CTX, reasoning=OLLAMA_THINK)`, built by one factory `make_chat_model(settings)`. `LLM_PROVIDER` accepts only `ollama` for now; `openai` is reserved and makes start-up fail with "LLM_PROVIDER=openai is not implemented yet". `OPENAI_API_KEY` and `OPENAI_MODEL` are read into settings and never used.
- **Warm-up:** with `CHAT_WARMUP=true` the service asks Ollama to load the model in the background at start-up (an empty generate with `keep_alive`), so the first user doesn't wait 53 s.
- **Tools** (each returns compact JSON with `source` and `as_of`; missing values are `null`; an unknown symbol or code returns `{"error": "FinAiMine doesn't track X."}` instead of raising). All are built on the existing `core/` builders, so the assistant sees exactly what the pages show:

| Tool | Arguments | Built on | Step label |
|---|---|---|---|
| `find_securities` | `query` | `core.search.search` | Looking up "…" |
| `get_stock` | `symbol` | `core.stock_rows.build_detail` | Reading RELIANCE |
| `get_price_history` | `symbol` (or `nifty50`), `period` (`1m 3m 6m ytd 1y 3y 5y`) | `build_stock_history` / `build_nifty_history` | Reading RELIANCE prices, 1 year |
| `compare_stocks` | `symbols` (2–6) | stock rows | Comparing RELIANCE, TCS |
| `screen_stocks` | `sort_by`, `order`, `limit` (≤10), optional `delivery_spike`, `rsi_min`, `rsi_max`, `above_sma_200` | stock rows | Screening the Nifty 50 |
| `get_market_overview` | — | `core.market.build_market_overview` | Reading the market overview |
| `get_news` | `symbols?`, `sentiment?`, `days` (1–30, default 7), `limit` (≤10) | `core.news.query_news` | Reading news for RELIANCE |
| `get_funds` | `codes?` (none = all tracked funds) | `core.funds` builders | Reading funds |
| `get_my_watchlist` | — | the user's `watchlist` in `StateStore` | Reading your watchlist |

- **Prompt** (`prompts.py`, rewritten): FinAiMine, NSE Nifty 50 and Indian mutual funds, end-of-day data; every number from a tool, with its as-of date; missing stays missing and is said; rupees with Indian grouping (lakh, crore); never a "confidence %"; a model estimate always with its zero-return baseline and whether it beats it; no buy or sell calls, explain the evidence; concise, markdown tables allowed; the UI adds "Not financial advice." itself, so the model doesn't repeat it.

## 9. The Assistant page (UI)

Follows §8.7 and DESIGN.md. Sketch, desktop:

```
┌ sidebar ┐┌──────────────── Assistant ─────────────────────[ New chat ]┐┌ dock: Chats | Watchlist ┐
│         ││                                                            ││ Today                   │
│ ✦ Asst. ││              How did RELIANCE do against the Nifty...  ▐   ││  RELIANCE vs Nifty  ⋯   │
│         ││                                                            ││ Yesterday               │
│         ││  ✓ Reading RELIANCE · gold_stock_features · 18 Dec         ││  Compare my funds   ⋯   │
│         ││  ✓ Reading RELIANCE prices, 1 year                         ││                         │
│         ││  ● Writing the answer · 24 s                               ││                         │
│         ││  RELIANCE is up 11.2% this year against the Nifty's 8.4%…  ││                         │
│         ││  | Window | RELIANCE | NIFTY 50 | …                        ││                         │
│         ││                                                            ││                         │
│         ││  [About: RELIANCE ×] [About: my watchlist] [About: funds]   ││                         │
│         ││  ┌ Ask about a stock, a fund or the market…        [Send] ┐ ││                         │
└─────────┘└────────────────────────────────────────────────────────────┘└─────────────────────────┘
After the answer:  Sources  [gold_stock_features · 18 Dec] [silver_news · 18 Dec]   Not financial advice.
                   Used 2 tools · 41 s  ▸
```

- **Routes:** `/assistant` (a new chat; the session is created on the first send, then the URL becomes `/assistant/:sessionId`), `/assistant?about=RELIANCE` (new chat with that context chip set).
- **Conversation:** one column, max 760 px, centred; user turns right-aligned plain text on `--surface-2`; assistant turns full width, markdown (GFM tables) with no raw HTML; links only `http(s)`, opening in a new tab with `rel="noopener noreferrer"`. No bubbles.
- **Empty state:** the four starting-prompt groups from §8.7, now buttons that send the prompt.
- **The working indicator** (the owner's main ask), inside the assistant turn, from the instant of sending:
  - a **step list** that grows: `Waiting for the model` (or `In line: 1 question ahead`), `Loading the model (the first answer after a pause takes about a minute)`, `Reading RELIANCE`, `Working out the next step` (the model thinking after a tool), `Writing the answer`. Phase rows come from `status` events, tool rows from `step` events, in arrival order; a phase row is marked done when the next row arrives;
  - the current step shows a running time (`· 24 s`, plain text updated once a second). **This is the liveness signal:** while a turn runs, something visible changes at least every second, so the page never looks stuck. DESIGN.md gets one written exception ("elapsed status text may tick; no other number animates"). A step's mark changes from `●` to `✓` (or `✕` failed): a state change, not an animation (no spinners, no pulsing dots);
  - **away from the chat while it answers:** the Sidebar's Assistant item shows a `WORKING` chip (the old `SOON` chip's style), and when the answer is done a toast says *Answer ready* with an *Open* action;
  - answer text streams in under the steps; when it finishes, the steps fold into one line, `Used 2 tools · 41 s ▸`, which re-opens them;
  - with `OLLAMA_THINK=true`, a `Reasoning ▸` disclosure shows the reasoning text as it arrives (closed by default).
- **Composer:** a textarea fixed at the bottom; Enter sends, Shift+Enter adds a line; 4,000-character limit with a counter shown from 3,500; while a run is going the Send button becomes **Stop** and sending is disabled for this chat.
- **Context chips** (§8.7) above the composer: *About: SYMBOL* (from the stock page or `?about=`), *About: my watchlist*, *About: funds*. One at a time; sent with each message.
- **After every answer:** *Sources* chips (`table · 18 Dec`, from `sources`; when no tool ran: `No FinAiMine data used`) and *Not financial advice.*
- **Chats list:** a **Chats** tab in the right dock on the Assistant page, the default tab there (my call: it reuses the dock pattern instead of adding a third column). Grouped Today / Yesterday / Earlier; each row has a menu with *Rename* and *Delete* (delete asks to confirm). Below 960 px there is no dock: the Assistant has a sixth cell in the bottom bar, and a **Chats** button in the page's header opens the same list in the dock's drawer (dialog, focus held, Esc closes and gives focus back; choosing a chat opens it and closes the drawer).
- **Model status:** on opening the page, `GET /api/chat/status`. Not available: a notice above the composer, *"The assistant's model isn't running. Answers can't start until it is."*, and Send disabled. Not loaded: a quiet note *"The model is asleep; the first answer takes about a minute longer."*
- **Errors** appear inside the turn with *Try again* (re-sends the same question). A 401 goes through the existing `reportSessionExpired`.
- **Stopped** answers keep their partial text, marked *Stopped*.
- **Entry points:** the Sidebar's Assistant item is enabled (no `SOON`); the stock page's Details dock tab gets *Ask about RELIANCE* (→ `/assistant?about=RELIANCE`); the command palette lists *Assistant* and, while typing, *Ask the assistant: "…"*.
- **Accessibility:** a visually hidden polite live region announces step changes and "Answer ready" (never the streamed tokens); focus returns to the composer after an answer; all controls reachable by keyboard; axe clean at WCAG 2.2 AA.
- **Sample mode:** a scripted sample chat (deterministic steps and tokens on timers, under the existing *SAMPLE DATA* ribbon), so the page, the unit tests and the Playwright tests run without Ollama.

## 10. Containers

| Container | Repo | Image | Ports (host) | Notes |
|---|---|---|---|---|
| spark-master, spark-worker, spark-history, finaimine-jobs, finaimine-workspace | FinAiMine-Data (`deploy/casaos`) | existing | 9080, 9081, 9180, 8090, 8888 | unchanged except the network gets a fixed name |
| **finaimine-ai** | FinAiMine-AI (`deploy/`) | new `Dockerfile`, Python 3.12 slim, non-root `app` (uid 1000) | 8000 | joins the Data network; warehouse and config store mounted **read-only**; `chat.db` and `user_state.db` in the named volume `finaimine-ai-state`; `OLLAMA_URL=http://host.docker.internal:11434` (with `extra_hosts: host.docker.internal:host-gateway` so it also works on Linux); `WORKSPACE_URL=http://finaimine-jobs:8090` |
| **finaimine-ui** | FinAiMine-UI (`deploy/`) | new multi-stage `Dockerfile`: Node build, then `nginx:alpine` serving `dist/` | 5173 → 8080 | `VITE_*` are build arguments (`VITE_API_URL=http://localhost:8000`, `VITE_WORKSPACE_URL=http://localhost:8090`, `VITE_DATA_MODE=api`, `VITE_AUTH_MODE=session`); SPA fallback; long cache for hashed assets, no cache for `index.html` |
| Ollama | — | runs on the host (GPU) | 11434 | not containerised (non-goal) |

No extra container is needed with SQLite. The browser talks to the UI (`:5173`), the API (`:8000`) and the workspace (`:8090`) on **the same host name**, which is what the shared sign-in cookie needs (platform design §11.1). Settings to line up: FinAiMine-AI `UI_ORIGINS=http://localhost:5173`; FinAiMine-Data `JOBRUNNER_RETURN_ORIGINS=http://localhost:5173` (the owner sets this in the Data `deploy/casaos/.env`; agents never open real `.env` files).

**Start order:** Data stack, then `finaimine-ai`, then `finaimine-ui`, each with `docker compose up -d --build` in its repo's `deploy/` folder. The saved UI state now lives in the container's volume; the AI plan documents a one-time copy of the existing local `state/user_state.db` into it.

## 11. Settings added to FinAiMine-AI

| Variable | Default | Notes |
|---|---|---|
| `LLM_PROVIDER` | `ollama` | only `ollama` works; `openai` is reserved |
| `OLLAMA_URL` | `http://localhost:11434` | container: `http://host.docker.internal:11434` |
| `OLLAMA_MODEL` | `qwen3.8:latest` | was `qwen3:8b` (not installed) |
| `OLLAMA_KEEP_ALIVE` | `30m` | how long Ollama keeps the model loaded after a turn |
| `OLLAMA_NUM_CTX` | `16384` | context window per request |
| `OLLAMA_THINK` | `false` | `true` streams the model's reasoning |
| `CHAT_DB_PATH` | `./state/chat.db` | local disk or a Docker volume only |
| `CHAT_IDLE_TIMEOUT_S` | `180` | no progress from the model for this long ends the run |
| `CHAT_RUN_TIMEOUT_S` | `600` | overall cap from leaving the queue |
| `CHAT_MAX_CONCURRENT_RUNS` | `1` | |
| `CHAT_MAX_QUEUE` | `8` | |
| `CHAT_WARMUP` | `true` | load the model at start-up |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | empty | reserved, **not used** |

## 12. Calls I made (please check)

1. **SQLite** for chats (§5.2), in its own `chat.db` next to `user_state.db`.
2. **SSE over POST** replaces the websocket; the old chat routes are removed.
3. **Stop, deleting the chat, or closing the tab cancels the run** and keeps the partial answer; moving around the app does not.
4. **Stock context is prefetched** server-side to save one slow model round.
5. **Reasoning off by default** (`OLLAMA_THINK=false`), because of the measured speed.
6. **A running-seconds label** on the current step, updated once a second as plain text, with a written exception in DESIGN.md.
7. **Chats live in a dock tab**, not a third column.
8. **Titles come from the first question**, not a model call.
9. **The UI container serves static files only**; the browser calls the API directly on `:8000`, as the platform already does (no reverse proxy).
10. **Ollama stays on the host.**

## 13. Validation

Agreed with Grok on 21 Dec 2026 (the discussion is summarised in `InProgress.md`). Each plan ends with its own "Validation (agreed with Grok)" section: per-task commands, pass conditions and adversarial probes. The AI plan holds the live-model check (timing gates for a slow local model, a strict grounded-number rule, no reasoning leak). The UI plan holds the final look-and-feel review on the real stack.

## 14. Left to the builder

Exact pixel values within the token scales; exact copy of step labels beyond the ones fixed here (plain words, reviewed with `better-writing`); internal module boundaries inside the AI plan's files.
