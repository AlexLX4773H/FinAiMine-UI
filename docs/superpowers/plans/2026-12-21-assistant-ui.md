# FinAiMine Assistant UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Status: approved by the owner on 21 Dec 2026 (SQLite chat store, `qwen3.8:latest`). Building.**
> **Who does what (owner's instruction):** Gemini Hydrogen (`antigravity` / `gemini-4-hydrogen`, thought level `xhigh`) implements each task. Grok (`cursor` / `grok-4.7`) validates each task, and at the end judges whether the Assistant looks and feels good in a real browser. Claude orchestrates and keeps [`InProgress.md`](../../../../InProgress.md) current.

**Goal:** Turn the Assistant placeholder into a working, streamed chat (design §9): a conversation page that shows what the assistant is doing from the moment a question is sent, a Chats list in the dock, context chips, sources under every answer, entry points from the stock page and the command palette, and a container that serves the built app.

**Architecture:**
- **Data:** a `ChatSource` beside the existing `DataSource`, with an HTTP implementation (fetch + a small server-sent-events parser over a `POST` body stream) and a deterministic sample implementation for sample mode and tests. Session lists and details go through TanStack Query; a streamed turn is a pure reducer over events, driven by a hook that owns the `AbortController`.
- **Page:** `src/features/assistant/` holds the parts (conversation, turn, steps, markdown, sources, composer, chips, chats panel); `src/pages/Assistant.tsx` composes them.
- **Container:** a multi-stage Dockerfile (Node build, then `nginxinc/nginx-unprivileged:1.27-alpine` serving `dist/` as non-root on 8080).

**Tech Stack:** React 18, TypeScript, Vite 7, React Router 7, TanStack Query 5, Radix primitives already in the repo, lucide-react; new: `react-markdown` and `remark-gfm`. Vitest + Testing Library, Playwright + axe.

**Spec:** [`docs/superpowers/specs/2026-12-21-assistant-design.md`](../specs/2026-12-21-assistant-design.md) §7 (API and events) and §9 (the page). The [platform design](../specs/2026-12-10-platform-ui-design.md) §8.7 and [`DESIGN.md`](../../../DESIGN.md) bind every visual choice; the [API contract](../specs/2026-12-10-platform-api-contract.md) (chat section added by the AI plan's Task 1) wins on field names.

**Branch:** `feat/assistant-ui` from `main`, in place. Nothing is pushed. **Starts after the AI plan's Task 6** (the routes exist), except Task 1 here, which only needs the contract.

## Global Constraints

- Imports at the top of each module; no `import()`, no `import('…')` in types (owner's rule; `npm run lint` enforces it).
- `npm run lint`, `npx tsc --noEmit`, `npm test` and `npm run build` pass after every task; `npm run test:e2e` after Tasks 5 and 6.
- DESIGN.md holds: no bubbles, glass, glows, gradients, spinners or pulsing dots; motion only as a 150 ms state change (and none under `prefers-reduced-motion`); gold only for the security, the selection, the focus ring and the one primary action (Send); weights 400–600; tabular figures; colours only from `src/styles/tokens.css`.
- Copy is plain and fixed by design §9 where given: `Waiting for the model`, `In line: N question(s) ahead`, `Working out the next step`, `Loading the model (the first answer after a pause takes about a minute)`, `Writing the answer`, `Used N tool(s) · 41 s`, `Stopped`, `Not financial advice.`, `No FinAiMine data used`, `The assistant's model isn't running. Answers can't start until it is.`, `The model is asleep; the first answer takes about a minute longer.`. New copy is reviewed with `better-writing` and `humanizer:humanizer`.
- The streamed tokens are never put in a live region; only step changes and "Answer ready" are announced.
- Assistant markdown renders no raw HTML; links only `http:`/`https:`, `target="_blank" rel="noopener noreferrer"`.
- A production build in `api` mode contains no sample chat code (the same build-time constant trick as `src/data/source.ts`).
- Commit messages `type(scope): summary`.

## Review Focus

1. **The answer takes over a minute and the user opens a stock chart meanwhile.** Expect the run to keep going (it lives in an app-level provider, not the page), the Sidebar's Assistant item to show `WORKING`, an *Answer ready* toast when it finishes, and the chat to show the live steps or the finished answer on return. Closing or reloading the tab stops it, and the chat then shows `Stopped`. Pinned in Task 2 (`keeps running across route changes`, `pagehide aborts`, `a StrictMode remount does not abort an in-flight run`) and Task 5 (e2e `leaving a running chat keeps it running`).
2. **The stream ends without `done` or `error`** (proxy cut, server restart). Expect the turn to end as failed with *Try again*, never a turn stuck on `Writing the answer`. Task 2 (`a stream that ends early becomes a failed turn`).
3. **The model is offline when the page opens.** Expect the notice and a disabled Send, and starting prompts that don't send. Task 3 (`offline model disables sending`).
4. **A very long markdown answer with a wide table on a phone.** Expect the table to scroll inside its own box, never the page sideways. Task 3 (`wide tables scroll inside the turn`) and the mobile e2e in Task 5.
5. **The session expires mid-conversation** (401 on send or on the list). Expect the existing sign-in path (`reportSessionExpired`), not an error toast loop. Task 2 (`a 401 on send reports the session expired`).

---

### Task 1: Chat contract types and the two chat sources

**Files:**
- Modify: `src/data/contract.ts` (the chat types of design §7, verbatim names)
- Create: `src/data/chat/types.ts`, `src/data/chat/sse.ts`, `src/data/chat/http.ts`, `src/data/chat/sample.ts`, `src/data/chat/source.ts`, `src/data/chat/ChatSourceContext.tsx`, and tests `src/data/chat/sse.test.ts`, `src/data/chat/http.test.ts`, `src/data/chat/sample.test.ts`
- Modify: `src/data/errors.ts` (add `BusyError` for 409/429, carrying the server's `detail`)

**Interfaces:**
- Produces:

```ts
// src/data/contract.ts
export type ChatContext = { kind: 'stock'; symbol: string } | { kind: 'watchlist' } | { kind: 'funds' };
export interface ChatSession { id: string; title: string; context: ChatContext | null; created_at: string; updated_at: string; message_count: number }
export interface ChatStep { id: string; tool: string; label: string; state: 'running' | 'done' | 'failed'; source: string | null; as_of: string | null }
export interface SourceRef { table: string; as_of: string | null }
export interface ChatMessage { id: string; role: 'user' | 'assistant'; text: string; status: 'complete' | 'stopped' | 'failed'; steps: ChatStep[]; sources: SourceRef[]; context: ChatContext | null; created_at: string; elapsed_ms: number | null }
export interface ChatSessionsResponse { sessions: ChatSession[]; next_cursor: string | null }
export interface ChatSessionDetail { session: ChatSession; messages: ChatMessage[] }
export interface ChatStatus { provider: string; model: string; available: boolean; loaded: boolean }
export type ChatEvent =
  | { event: 'accepted'; data: { user_message: ChatMessage; assistant_message_id: string } }
  | { event: 'status'; data: { phase: 'queued'; ahead: number } | { phase: 'loading_model' | 'thinking' | 'writing' } }
  | { event: 'step'; data: ChatStep }
  | { event: 'reasoning'; data: { text: string } }
  | { event: 'token'; data: { text: string } }
  | { event: 'title'; data: { title: string } }
  | { event: 'done'; data: { message: ChatMessage } }
  | { event: 'error'; data: { code: 'model_unavailable' | 'timeout' | 'internal'; message: string; partial: ChatMessage | null } };

// src/data/chat/types.ts
export interface ChatSource {
  status(): Promise<ChatStatus>;
  listSessions(cursor?: string): Promise<ChatSessionsResponse>;
  createSession(context: ChatContext | null): Promise<ChatSession>;
  getSession(id: string): Promise<ChatSessionDetail>;
  renameSession(id: string, title: string): Promise<ChatSession>;
  deleteSession(id: string): Promise<void>;
  /** Streams one turn. Rejects before the first event on 401 (AuthError), 404 (NotFoundError), 409/429 (BusyError), 422/other (UnavailableError). */
  send(id: string, text: string, context: ChatContext | null, signal: AbortSignal): AsyncIterable<ChatEvent>;
}

// src/data/chat/sse.ts
export function parseSse(body: ReadableStream<Uint8Array>): AsyncIterable<{ event: string; data: string }>;
// src/data/chat/source.ts
export const chatSource: ChatSource;   // sample in a sample build, HTTP otherwise (static imports + build-time constant)
// src/data/chat/ChatSourceContext.tsx
export function ChatSourceProvider(props: { source?: ChatSource; children: ReactNode }): JSX.Element;  // default: chatSource
export function useChatSource(): ChatSource;   // every chat hook reads the source from here, so tests inject a fake (e.g. one whose status() is offline)
```

- `http.ts`: JSON writes send `Content-Type: application/json` and `credentials: 'include'`; `DELETE` sends `{}`. `send` posts `{ text, context }` with `Accept: text/event-stream`, then yields parsed events; an event whose `data` isn't JSON, or an unknown event name, is skipped (logged once in dev).
- `sample.ts`: sessions in memory; `send` replays a scripted turn with timers (accepted → thinking 400 ms → one or two steps 500 ms each, sources from the sample world's `SAMPLE_AS_OF` → writing → tokens every 25 ms → title on the first message → done). It honours `signal` (ends with a `done` whose message is `stopped`). **Slow mode** (sample builds only): when the page URL has `?sampleChat=slow`, thinking lasts 5 s and tokens come every 250 ms, so e2e tests and Grok can watch a long run without Ollama. Each of the four §8.7 prompts has its own scripted answer built from the sample world (a markdown table for the RELIANCE and funds prompts); anything else gets a short generic answer. `status()` reports `available: true, loaded: true`.

- [ ] **Step 1: Write the failing tests:**
  - `sse.test.ts`: `parses events split across chunks`, `joins multi-line data`, `ignores comments and keep-alives`, `handles CRLF`, `ends cleanly when the stream closes mid-event` (the partial event is dropped).
  - `http.test.ts` (fake `fetch`): `sends credentials and JSON on every write`, `maps 401/404/409/429 before streaming`, `yields typed events in order`, `skips an unknown event name`, `aborting the signal stops iteration`.
  - `sample.test.ts` (fake timers): `a turn ends with exactly one done`, `the first turn sets the title`, `abort ends the turn as stopped with the text so far`, `the four starting prompts have their own answers`, `slow mode spaces tokens 250 ms apart`.
  - `api build has no sample chat`: after `npm run build`, no file in `dist/` contains the sample RELIANCE answer's first sentence (a small Vitest that reads `dist/`, skipped when `dist/` is absent; run by Grok after the build).
- [ ] **Step 2: Run, see them fail.** `npx vitest run src/data/chat`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, see them pass;** then lint, types, all tests, build.
- [ ] **Step 5: Commit** `feat(chat): chat contract types, SSE parser, HTTP and sample chat sources`.

### Task 2: Chat state (queries and the streamed turn)

**Files:**
- Create: `src/features/assistant/queries.ts`, `src/features/assistant/runReducer.ts`, `src/features/assistant/ChatRunProvider.tsx`, `src/features/assistant/useChatRun.ts`, tests `runReducer.test.ts`, `useChatRun.test.tsx`
- Modify: `src/app/providers.tsx` (mount `ChatSourceProvider` and `ChatRunProvider` inside the query and router providers, above the routes), `src/app/routes.tsx` (add `assistant/:sessionId` with the same `Assistant` element, because `send` navigates there from this task on)

**Interfaces:**
- Consumes: `useChatSource`, `ChatEvent` (Task 1), `reportSessionExpired` (`src/data/session.ts`), the app's sonner toaster (`src/app/layout/AppToaster.tsx`).
- Produces:

```ts
// queries.ts (query keys: ['chat','status'], ['chat','sessions'], ['chat','session',id])
export const useChatStatus: () => UseQueryResult<ChatStatus>;          // staleTime 30 s, refetch on window focus
export const useChatSessions: () => UseInfiniteQueryResult<...>;     // pages by next_cursor
export const useChatSession: (id: string | undefined) => UseQueryResult<ChatSessionDetail>;
export function useCreateSession(): UseMutationResult<ChatSession, Error, ChatContext | null>;
export function useRenameSession(): UseMutationResult<ChatSession, Error, { id: string; title: string }>;
export function useDeleteSession(): UseMutationResult<void, Error, string>;

// runReducer.ts
export interface RunState {
  phase: 'idle' | 'sending' | 'queued' | 'loading_model' | 'thinking' | 'writing' | 'done' | 'stopped' | 'failed';
  ahead: number | null;            // from status queued: questions that start before this one
  steps: ChatStep[];               // in arrival order; a step event with a known id updates it in place
  phases: { phase: 'queued' | 'loading_model' | 'thinking' | 'writing'; at: number; afterStep: number }[];
                                   // status events in arrival order; afterStep = steps.length when it arrived, so Steps can interleave
                                   // phase rows and tool rows (thinking with afterStep 0 = "Waiting for the model", later = "Working out the next step")
  text: string; reasoning: string;
  userMessage: ChatMessage | null; assistantId: string | null;
  final: ChatMessage | null;       // from done / error
  error: { code: string; message: string } | null;
  startedAt: number | null; phaseStartedAt: number | null;
}
export type RunAction = { type: 'send'; at: number } | { type: 'event'; event: ChatEvent; at: number } | { type: 'ended_without_final' } | { type: 'reset' };
export function runReducer(state: RunState, action: RunAction): RunState;
export const initialRun: RunState;

// ChatRunProvider.tsx: owns every run in this tab (keyed by session id) and its AbortController
export function ChatRunProvider(props: { children: ReactNode }): JSX.Element;
export function useActiveRuns(): { sessionId: string; phase: RunState['phase'] }[];   // for the Sidebar chip
// useChatRun.ts: a view onto the provider for one chat
export function useChatRun(sessionId: string | undefined): {
  state: RunState;
  send(text: string, context: ChatContext | null): Promise<void>;   // creates the session first when sessionId is undefined, then navigates to /assistant/:id
  stop(): void;
};
```

- Runs survive route changes and switching chats; they abort only on `stop()`, when their chat is deleted, and on the window's `pagehide` (the tab closes or reloads). **A provider unmount does not abort** (the app runs in `<StrictMode>`, which remounts in development): on unmount the provider only stops writing state and cache for runs it no longer owns. On `done`/`error` the provider writes the final messages into the `['chat','session',id]` cache and invalidates `['chat','sessions']`; on `title` it updates both caches; if the user is not on that chat, it shows the *Answer ready* toast (sonner, with an *Open* action). A thrown `AuthError` calls `reportSessionExpired`.

- [ ] **Step 1: Write the failing tests:**
  - `runReducer.test.ts`: `send then accepted then thinking`, `queued keeps ahead and updates it as it drops`, `step running then done updates in place`, `tokens append and move the phase to writing`, `done keeps the final message and ends`, `error ends as failed with the partial text`, `a stream that ends early becomes a failed turn` (`ended_without_final` from `writing` → `failed`, message `The answer was cut off. Try again.`), `reset returns to idle`.
  - `useChatRun.test.tsx` (sample source, fake timers): `a new chat creates the session and navigates to it`, `keeps running across route changes` (navigate to `/stocks/RELIANCE` mid-run; the signal is not aborted; back on the chat the steps continue), `pagehide aborts` (dispatching `pagehide` aborts the signal and no cache write follows), `a StrictMode remount does not abort an in-flight run` (render the provider inside `<StrictMode>`, start a run, let the double mount happen; the signal is not aborted and the turn completes), `the answer-ready toast appears only when away from the chat`, `deleting a running chat aborts it`, `stop ends the turn as stopped`, `a 401 on send reports the session expired`, `a 409 shows the busy copy and does not start a run`, `done writes the messages into the session cache`.
- [ ] **Step 2: Run, see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, see them pass;** lint, types, all tests.
- [ ] **Step 5: Commit** `feat(assistant): chat queries and the streamed-turn state`.

### Task 3: The conversation page

**Files:**
- Rewrite: `src/pages/Assistant.tsx`, `src/pages/Assistant.module.css`, `src/pages/Assistant.test.tsx`
- Create in `src/features/assistant/`: `Conversation.tsx`, `UserTurn.tsx`, `AssistantTurn.tsx`, `Steps.tsx`, `Markdown.tsx`, `SourcesFooter.tsx`, `Composer.tsx`, `ContextChips.tsx`, `StartingPrompts.tsx`, `ModelNotice.tsx`, `useElapsed.ts`, `copy.ts`, each with a `.module.css` where it has styles, and tests `assistant.test.tsx`, `markdown.test.tsx`, `steps.test.tsx`
- Modify: `package.json` (`react-markdown`, `remark-gfm`, exact minor ranges)

**Interfaces:**
- Consumes: Task 2 hooks.
- Produces: `Assistant` page for `/assistant` and `/assistant/:sessionId`; `?about=SYMBOL` sets the stock chip; `ContextChips` value type is `ChatContext | null`; `copy.ts` exports every string listed in Global Constraints (tests import them, so copy changes in one place).
- Behaviour (design §9): one column, max 760 px; user turns right-aligned on `--surface-2`; assistant turns full width; empty state = the four §8.7 groups as buttons that send; `Steps` shows `●` running / `✓` done / `✕` failed with the label and, for done steps, `source · 18 Dec` in `silver-dim`; the current step carries `· N s` from `useElapsed` (a 1 s interval, text only); after `done` the steps fold to `Used N tools · 41 s` with a disclosure button; `Reasoning ▸` disclosure only when reasoning text exists; `SourcesFooter` = chips `table · 18 Dec` (or `No FinAiMine data used`) + `Not financial advice.`; `Composer` = textarea, Enter sends, Shift+Enter newline, counter from 3,500 to 4,000, Send ↔ Stop, disabled while the model is unavailable; errors inside the turn with *Try again*; a visually hidden `aria-live="polite"` region gets step labels and `Answer ready`; focus returns to the textarea after a turn. **Hooks for validation:** each step or phase row carries `data-step-id`, `data-step-state` (`running|done|failed`) and, for phase rows, `data-phase`; the live region has `data-testid="assistant-live"`; the composer textarea is labelled *Ask the assistant*; the turn root carries `data-run-phase`.

- [ ] **Step 1: Write the failing tests** (sample source, fake timers, `renderApp`):
  - `shows the starting prompts and sends one on click`.
  - `steps appear before any answer text` (after sending, the first `Steps` item is in the DOM while no answer text is).
  - `the running step shows elapsed seconds` (advance 3 s → `· 3 s`).
  - `the finished turn folds its steps and shows sources and the advice line`.
  - `stop keeps the partial text and marks it Stopped`.
  - `offline model disables sending` (a fake `ChatSource` injected through `ChatSourceProvider` whose `status()` is `available: false` → notice copy, Send disabled, prompt buttons disabled and clicking one sends nothing).
  - `asleep model shows the slower-first-answer note` (fake status `loaded: false`).
  - `about param sets the stock chip and it is sent with the message`.
  - `Enter sends and Shift+Enter adds a line`; `the counter appears from 3500 characters and blocks at 4000`.
  - `live region announces steps but never tokens`.
  - `markdown.test.tsx`: `renders a GFM table`, `drops raw HTML`, `keeps only http and https links, opened safely`, `wide tables scroll inside the turn` (the table's wrapper has the scroll class).
  - `steps.test.tsx`: `failed step shows the cross and its label`.
- [ ] **Step 2: Run, see them fail.**
- [ ] **Step 3: Implement**; then review the page with the `better-writing` and `emil-design-eng` checklists against DESIGN.md (no new colours, no animation beyond a 150 ms state change, none under reduced motion).
- [ ] **Step 4: Run, see them pass;** lint, types, all tests, build.
- [ ] **Step 5: Commit** `feat(assistant): the streamed conversation page`.

### Task 4: Chats in the dock

**Files:**
- Modify: `src/app/layout/DockContext.tsx` (`DockTab` gains `'chats'`; `DockSlot` gains `chats?: ReactNode`), `src/app/layout/Dock.tsx` (renders the Chats tab when registered, icon `MessagesSquare`), `src/pages/Assistant.tsx` (registers the tab, default on the Assistant page)
- Create: `src/features/assistant/ChatsPanel.tsx`, `ChatsPanel.module.css`, `chatsPanel.test.tsx`

**Interfaces:**
- Consumes: `useChatSessions`, `useRenameSession`, `useDeleteSession` (Task 2).
- Behaviour: rows grouped `Today` / `Yesterday` / `Earlier` (IST), newest first, the open chat selected (gold outline, as other selections); each row links to `/assistant/:id`; a row menu (the existing `src/components/menu.module.css` pattern) with *Rename* (inline field, Enter saves, Escape cancels, 1–80 chars) and *Delete* (a confirm step in the menu: *Delete this chat?* / *Delete* / *Cancel*); deleting the open chat navigates to `/assistant`; *Load more* when `next_cursor`; an empty list says `No chats yet.`

- [ ] **Step 1: Write the failing tests:** `lists chats grouped by day`, `opens a chat`, `renames inline and saves on Enter`, `escape cancels a rename`, `delete asks first and leaves the open chat`, `loads more`, `keyboard reaches every row action`.
- [ ] **Step 2–4:** fail, implement, pass (lint, types, all tests).
- [ ] **Step 5: Commit** `feat(assistant): chats list in the dock`.

### Task 5: Entry points, navigation and end-to-end checks

**Files:**
- Modify: `src/app/layout/navItems.ts` (`ASSISTANT` becomes a `NavItem` with `to: '/assistant'`), `src/app/layout/Sidebar.tsx` (enabled, no `SOON`; a `WORKING` chip in the old chip's style while `useActiveRuns()` has a run and the user is not on its chat; in the collapsed rail the item's tooltip says `Assistant · working` instead), `src/app/layout/pageTitle.ts` (`/assistant/:id` → the chat title, falling back to `Assistant`), `src/features/search/paletteEntries.ts` (+ `Assistant` page; when the query is non-empty, an `Ask the assistant: "…"` entry that opens `/assistant` and sends it), `src/features/stock/DetailsTab.tsx` (`Ask about SYMBOL` link → `/assistant?about=SYMBOL`), their tests (`AppShell.test.tsx`, `pageTitle.test.ts`, `palette.test.tsx`, `Stock.test.tsx`)
- Create: `e2e/assistant.spec.ts`; modify `e2e/a11y.spec.ts`, `e2e/pages.spec.ts` (the Assistant now has an input) and `e2e/support.ts` (the `/assistant` ready check waits for the composer, not only the `h1`)

- [ ] **Step 1: Write the failing tests:** unit tests for each modified file (`the sidebar links to the assistant`, `the sidebar shows WORKING while a run is away`, `the palette offers to ask and the ask entry sends`, `the stock dock links to ask about it`, `page title follows the chat title`); `e2e/assistant.spec.ts` in sample mode on desktop and mobile: `ask a starting prompt and see steps, a streamed answer, sources and the advice line`, `something visible changes every second of a slow run` (`?sampleChat=slow`: sample the page text every 500 ms for 8 s; no two samples a full second apart are identical), `stop mid-answer`, `leaving a running chat keeps it running` (go to `/stocks/RELIANCE`, see `WORKING` and then the *Answer ready* toast, return to a finished answer), `reloading mid-answer stops it`, `rename and delete a chat from the dock`, `ask about a stock from its page`, `the conversation never scrolls the page sideways on a phone` (`document.documentElement.scrollWidth === clientWidth` after a table answer); axe on `/assistant` empty and after an answer; forced-colours shows the step marks.
- [ ] **Step 2–4:** fail, implement, pass: `npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run build`, `npm run test:e2e`.
- [ ] **Step 5:** Update `README.md` (Assistant is real; the chat API; sample chat and `?sampleChat=slow`), `DESIGN.md` (the Steps component and the Sources footer under Components, and under "Don't animate…" the one written exception: "elapsed status text on a running step may tick once a second; no other number changes in place"), and the platform design §7.2/§8.7 lines that say "SOON"/"built later".
- [ ] **Step 6: Commit** `feat(assistant): entry points, navigation and end-to-end checks`.

### Task 6: Container

**Files:**
- Create: `Dockerfile`, `.dockerignore`, `deploy/nginx.conf`, `deploy/docker-compose.yml`, `deploy/.env.example`, `src/deploy.test.ts` (reads the files as text)

**Interfaces:**
- `Dockerfile`: stage 1 `node:22-alpine`, `npm ci`, `ARG VITE_API_URL VITE_WORKSPACE_URL VITE_DATA_MODE=api VITE_AUTH_MODE=session VITE_PREFS`, exported as `ENV` for `npm run build`; stage 2 `nginxinc/nginx-unprivileged:1.27-alpine` (runs as non-root on 8080), copies `dist/` and `deploy/nginx.conf`; `EXPOSE 8080`; `HEALTHCHECK` with `wget -qO- http://localhost:8080/`.
- `deploy/nginx.conf`: `listen 8080`; `try_files $uri /index.html` (SPA routes such as `/assistant/abc` work on reload); `/assets/` with `Cache-Control: public, max-age=31536000, immutable`; `index.html` with `Cache-Control: no-cache`; `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`; gzip for js/css/svg.
- `deploy/docker-compose.yml`: `name: finaimine-ui`; service `finaimine-ui`, build `..` with args from `deploy/.env`, `ports: ["5173:8080"]`, `restart: unless-stopped`, `networks: [finaimine-net]` (external).
- `deploy/.env.example`: `VITE_API_URL=http://localhost:8000`, `VITE_WORKSPACE_URL=http://localhost:8090`, `VITE_DATA_MODE=api`, `VITE_AUTH_MODE=session`, with a note that these are baked in at build time (rebuild after changing), and that the three addresses must share one host name.
- `.dockerignore`: `node_modules`, `dist`, `dist-e2e`, `.git`, `.env*` (but `!.env.example`, `!.env.sample`, `!deploy/.env.example`), `test-results`, `playwright-report`, `.superpowers`.

- [ ] **Step 1:** Write `src/deploy.test.ts` (the build refuses `VITE_AUTH_MODE=dev` via the existing guard; the nginx config has the SPA fallback and the cache rules; compose maps 5173 to 8080 and joins `finaimine-net`) and see it fail.
- [ ] **Step 2:** Write the files; see it pass.
- [ ] **Step 3:** `docker compose -f deploy/docker-compose.yml build`, then `up -d`; `curl -fsS localhost:5173/assistant` returns the app's HTML; `curl -sI localhost:5173/assets/<a built file>` shows the immutable cache header.
- [ ] **Step 4:** Update `README.md` ("Run in Docker").
- [ ] **Step 5: Commit** `feat(deploy): FinAiMine-UI container`.

---

## Validation (agreed with Grok, 21 Dec 2026)

Grok validates each task on `feat/assistant-ui` before the next starts. **PASS** = the commands succeed, every named test exists and asserts what its step says (a weaker assertion is a FAIL), the Global Constraints hold in the diff, and the probes find no defect. A task that greens its unit tests but fails the probe for its own Review Focus item is a **FAIL**.

**Every task:** `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build` all pass; the diff has no inline import, no colour outside `tokens.css`, no spinner or pulsing animation.

| Task | Commands beyond the four | Probes |
|---|---|---|
| 1 Sources | `npx vitest run src/data/chat` | `parseSse` on a body splitting `event:`/`data:` across chunks plus a `: keep-alive` comment still parses and skips the unknown event; abort mid-sample stops iteration; the `api` build's `dist/` holds no sample answer text |
| 2 State | `npx vitest run src/features/assistant` | a stream ending after `status: writing` with no `done`/`error` → `failed` with `The answer was cut off. Try again.`; navigate away mid-run → signal not aborted; `pagehide` → aborted, no later cache write; a StrictMode remount mid-run → not aborted |
| 3 Page | `npx vitest run src/pages/Assistant.test.tsx src/features/assistant` | offline (injected fake source): prompt buttons send nothing; markdown `<img onerror=…>` and a `javascript:` link render neither HTML nor an `href`; at 390 px a wide table scrolls inside its wrapper and `scrollWidth === clientWidth` for the page |
| 4 Chats | `npx vitest run src/features/assistant/chatsPanel.test.tsx` | delete the open chat → `/assistant` and gone from the list; rename to 81 characters refused, 80 accepted; keyboard: Tab to the row menu, *Rename*, Escape restores the title; empty list says `No chats yet.` |
| 5 Entry + e2e | `npm run test:e2e` (1440×900 and 390×844, sample mode) | start a slow sample answer, go to `/stocks/RELIANCE`, see `WORKING`, come back to a live or finished turn; the palette's *Ask the assistant: "…"* lands on `/assistant` and really sends; axe has no serious or critical finding |
| 6 Container | `npx vitest run src/deploy.test.ts`; `docker compose -f deploy/docker-compose.yml build` and `up -d`; `curl -fsS localhost:5173/assistant`; `curl -sI localhost:5173/assets/<hashed file>` | reload `http://localhost:5173/assistant/<id>` → the app, not an nginx 404; a build with `VITE_AUTH_MODE=dev` (api data) is refused by the existing guard; `index.html` is `no-cache`, assets `immutable` |

### Final look-and-feel review (after Data Task 2)

**Set-up:** Data + AI + UI containers, session sign-in, real Ollama with `qwen3.8:latest`, real accounts. Owner provides **two** reader accounts for the queue scenario (Grok never reads passwords from a `.env`). Viewports 1440×900 and 390×844. Sample-mode e2e is not this review.

**Evidence:** screenshots at send, first step, first token and done for each scenario; a timing log of those four instants; the axe report; notes on the keyboard path. Saved under `docs/superpowers/reports/<date>-assistant-ux/`.

**Rubric** (hard unless marked soft):
1. After Send, a step row is visible within **1 s**.
2. While a turn runs, **something visible changes at least once a second** (the running step's `· N s` is the heartbeat); no spinner or pulsing dots anywhere.
3. Layout holds while streaming: the column stays ≤ 760 px, the composer stays put, text growth doesn't shove it, wide tables scroll in their own box, the phone never scrolls sideways.
4. Stop keeps the partial text marked `Stopped` and Send comes back; reopening the chat shows the stored stopped answer.
5. Moving to another page mid-answer keeps it running (`WORKING`, then *Answer ready*); reloading the tab stops it.
6. Errors appear inside the turn with *Try again*. Model offline: notice and Send disabled. Session expired: the sign-in path, never a stuck `Writing the answer` or a toast loop.
7. Every finished answer ends with Sources chips (or `No FinAiMine data used`) and `Not financial advice.`
8. DESIGN.md: no bubbles, glass, glow or gradient; gold only on Send, selection and focus; weights 400–600; token colours only; tabular figures.
9. Keyboard reaches the composer, Stop, chips, the chats menu and the disclosures; the live region announces steps and `Answer ready`, never tokens; axe WCAG 2.2 AA clean of serious/critical.
10. *Soft:* the copy reads plainly; the dock grouping makes sense; motion is only the 150 ms state change, none under reduced motion.

**Scenarios:** (1) warm: "How did RELIANCE do against the Nifty this year?"; (2) cold model (`ollama stop`, then ask): `Loading the model…` with ticking seconds for the whole wait; (3) Ollama stopped: notice, Send disabled, prompts inert; (4) two users at once: the second sees `In line: 1 question ahead`, the first is unaffected; (5) phone: the funds prompt (a table), the Chats drawer, *Ask about RELIANCE* from the stock page; (6) stop mid-answer, then leave and come back mid-answer; (7) session expiry mid-send; (8) the follow-up "And TCS?" in the same chat; (9) "What is AAPL trading at?"; (10) reduced motion and forced colours on the step marks; (11) the same flow with `127.0.0.1` instead of `localhost` (sign-in is expected to fail: the README must say one host name).

**Outcome:** each finding is rated hard or soft and sent to Gemini as a fix task; hard findings block the owner review; Grok re-runs the affected scenarios after the fixes.
