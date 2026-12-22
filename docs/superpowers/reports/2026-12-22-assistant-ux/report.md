# Assistant look-and-feel review on the real stack (22 Dec 2026)

**Verdict: FAIL (2 hard, 17 soft)**

Reviewer: Claude (final UX reviewer). Stack: UI `http://localhost:5173` (container `finaimine-ui-finaimine-ui-1`), AI `:8000`, workspace sign-in `:8090`, host Ollama 0.40.3 with `qwen3.8:latest`. Browsers: Playwright 1.65.2 Chromium from `FinAiMine-UI/node_modules`, viewports 1440×900 and 390×844, two reader accounts in separate browser contexts. Scripts are in `.superpowers/sdd/2026-12-21-assistant-ui/ux-scripts/` (git-ignored); raw traces stay there.

Evidence in this folder:

- `timing.jsonl`: one row per scenario turn (send, first step row, first server row, first token, done, all in ms after send), plus the largest gap between visible changes while the turn ran, the composer's top edge (min and max), the turn's widest width, whether the page scrolled sideways, running animations, and long tasks.
- `answers.md`: every answer's text as the reader saw it.
- `axe.json`: axe results (WCAG 2.0/2.1/2.2 A and AA tags) for 6 states.
- `*.png`: screenshots at send, first step, first token and done for each scenario, plus the states named below.

Set-up notes:

- Ollama was **not running** when the review started (`curl localhost:11434/api/version` refused). I started it with the brief's `Start-Process` command before the first scenario. It is running at the end (`{"version":"0.40.3"}`).
- No container misbehaved; I did not need `docker logs` beyond one read of `finaimine-ai-finaimine-ai-1` during scenario 7 (it shows the 401s quoted there).
- Chats I created on the two reader accounts during the review are still there (a dozen or so for reader 1 and 2 for reader 2, several titled "New chat"). I deleted nothing.

## 1. Rubric

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Step row within 1 s of Send | PASS | First row at 100 to 114 ms in every turn (`timing.jsonl`, `firstRow`); `s01-warm-2-first-step.png` |
| 2 | Something visible changes at least once a second; no spinner or pulsing dots | PASS | Largest gap between changes while running: 1,002 to 1,107 ms (100 ms sampling, so within one tick). `document.getAnimations()` saw only the 150 ms colour transitions on buttons, tabs and the pill; no keyframe animation. The running row's `· N s` ticked through a 34 s cold load and a 98 s queue wait (`s02-cold-loading-15s.png`, `s04-r2-queued-8s.png`) |
| 3 | Layout holds while streaming | PASS | Turn width 712 px (column ≤ 760); composer top fixed at 843 px (desktop) and 730 px (phone) for every turn; no sideways page scroll at 1440 or 390; the funds table scrolls inside its wrapper at 390 px (wrapper 581 vs 358 px, page 390 = 390). `s05-phone-table-scrolled.png` |
| 4 | Stop keeps partial text marked `Stopped`, Send comes back, reopening shows the stored stopped answer | PASS | Stop settled in 62 ms, button back to Send; reload of the chat shows the same text and `Stopped`. `s06-stop-4-stopped.png`, `s06-stop-5-reopened.png`. See S9 for the missing time on the live stopped turn |
| 5 | Another page mid-answer keeps it running (`WORKING`, then *Answer ready*); reload stops it | PASS | `WORKING` chip on Stocks, toast *Answer ready* with *Open* on Markets, Open lands on the finished answer; reload mid-answer shows `Stopped` at once and the next question did not queue. `s06-leave-1-working-chip.png`, `s06-leave-4-answer-ready-toast.png`, `reload-2-after-1s.png`. See S1 for where the sidebar link takes you |
| 6 | Errors inside the turn with *Try again*; model offline: notice and Send disabled; session expired: sign-in path | PASS | Model gone after the page opened: the turn fails in 206 ms with the error and *Try again* (`s03-a-send-after-model-died-4-done.png`). Fresh page while down: notice, Send disabled, prompts disabled, no POST sent (`s03-b-offline-notice.png`). Expired session: straight to the sign-in screen, no toast, no stuck row (`s07b-new-chat-2-after-1s.png`). See S3, S4, S6 |
| 7 | Every finished answer ends with Sources chips (or `No FinAiMine data used`) and `Not financial advice.` | PASS | All 11 finished or stopped answers in `answers.md` |
| 8 | DESIGN.md: no bubbles, glass, glow, gradient; gold only on Send, selection and focus; weights 400 to 600; token colours; tabular figures | PASS | Computed-style sweep of main, sidebar and dock: no weight above 600 outside the wordmark, no gradient, backdrop filter, text shadow or resting shadow. Markdown, steps, sources and composer counter all set `tabular-nums`. Gold appears on Send, the selected chat row, the selected context chip and focus rings only |
| 9 | Keyboard reaches composer, Stop, chips, chats menu, disclosures; live region announces steps and *Answer ready*, never tokens; axe clean of serious/critical | **FAIL** | Keyboard path and live region pass (live region said exactly: Waiting for the model, Working out the next step, Reading TCS, Working out the next step, Writing the answer, Answer ready). axe finds a **serious** `aria-hidden-focus` whenever a chat row's menu is open: **H2** |
| 10 | *Soft:* plain copy, sensible dock grouping, only 150 ms state motion and none under reduced motion | FAIL (soft) | Motion passes: under `prefers-reduced-motion` no animation or transition runs, the disclosure chevron turns with `0s` (`s10-forced-disclosure-open.png`). Dock grouping (Chats first on the Assistant page) reads well. Copy has weak strings: section 5 |

## 2. Scenarios

Times are ms after send: first step row / first token / done. "Server row" is the first row that came from the stream.

| # | Scenario | Outcome | Timing (row / token / done) |
|---|---|---|---|
| 1 | Warm: "How did RELIANCE do against the Nifty this year?" | PASS. Two tool rows (RELIANCE and NIFTY 50, year to date), a table, sources, advice line; focus back in the composer at the end | 101 / 20,201 / 103,908 |
| 2 | Cold model (`ollama stop`, then the delivery % prompt) | **FAIL: H1.** The asleep note showed before sending (`s02-0-asleep-note.png`), but the `Loading the model…` row was marked done after 0.1 s and the 34 s load showed as `Working out the next step` | 104 / 34,814 / 110,804 |
| 3 | Ollama stopped | PASS. Fresh page: notice, Send disabled even with text typed, all four prompts disabled, Enter and prompt clicks sent nothing, typed text kept. Soft S3 and S4 | failed turn: 102 / none / 206 |
| 4 | Two readers at once | PASS. Reader 2 saw `In line: 1 question ahead · N s` from 110 ms until 98 s, then `Waited in line`. Reader 1's timings match a solo run. Each reader's Chats list held only their own chats (`s04-r2-0-chats-list.png`) | R1 103 / 19,713 / 98,504; R2 110 / 100,502 / 173,903 |
| 5 | Phone: funds prompt, Chats drawer, *Ask about RELIANCE* | PASS. Table scrolls in its box; drawer is a modal dialog, focus held after 6 Tabs, Esc closes and returns focus to *Chats*, choosing a chat opens it and closes the drawer; *Ask about RELIANCE →* on the stock page lands on `/assistant?about=RELIANCE` with the chip selected and prefetches `Reading RELIANCE` | funds 114 / 2,307 / 123,510; about 100 / 4,900 / 15,905 |
| 6 | Stop mid-answer; leave and come back mid-answer | PASS. Soft S1, S9 | stop: 107 / 2,200 / stopped at 10,605 |
| 7 | Session expiry mid-send | PASS. Expired before sending (new chat and existing chat): the POST gets 401, the app shows the sign-in screen within 0.5 s, no toast loop. Expired while streaming: the answer kept streaming until it ended, then the next refetch got 401 and the whole page switched to the sign-in screen. Soft S6 | mid-stream: 105 / 9,203 / page replaced by sign-in at about 24 s |
| 8 | Follow-up "And TCS?" in the same chat | PASS. Reads TCS and NIFTY 50 year to date and compares with RELIANCE, so the history line works | 106 / 20,401 / 101,710 |
| 9 | "What is AAPL trading at?" | PASS. Says AAPL is US-listed and not tracked, offers Indian alternatives, `No FinAiMine data used`, no `$` figure | 104 / 2,701 / 25,709 |
| 10 | Reduced motion and forced colours on the step marks | PASS. `●` and `✓` stay readable as text in forced colours; no motion under reduced motion. Soft S12 | 101 / 9,101 / 26,312 |
| 11 | `127.0.0.1` instead of `localhost` | Fails as expected, but the page says "Can't reach FinAiMine right now. Nothing is shown rather than old numbers." with *Try again*, and no sign-in link (`s11-127-0-signin-page.png`). README line 34 says the three must share one host name, only as a comment in the Docker block. Soft S7 | n/a |
| A | Reload mid-answer (owner) | PASS. Writing for 6 s, reload: the chat shows the partial text, `Used no tools · 8 s`, `Stopped`, sources and advice line from the first second, never running (8 checks over 8 s). The next question started at once (`Waiting for the model`, then `Working out the next step`), so the server had freed the run | n/a (`reload-1-before.png`, `reload-2-after-1s.png`, `reload-3-after-8s.png`) |
| B | Palette ask with the model down (owner) | PASS (honest, no hang). The palette still offers *Ask the assistant: "How is RELIANCE doing this month"*; choosing it creates a chat, sends, and the turn fails within the first second with the model error and *Try again*; the offline notice shows under it. Soft S4 | failed turn under 1 s (POSTs at 41 and 56 ms) |
| C | Copy review (owner) | Section 5 | |
| D | Render cost while streaming (owner) | PASS. Section 6 | |
| E | Answer quality (owner) | No confidence %, no `$`, no US default, missing shown as missing. Some unsourced commentary and raw formatting: soft S16, S17 | |

## 3. Hard findings

### H1. A cold model shows "Working out the next step" for the whole load, not "Loading the model"

- **What I did:** ran `ollama stop qwen3.8:latest` (`/api/ps` empty), opened `/assistant` (the asleep note showed) and clicked *What does delivery % tell me?*.
- **Expected:** scenario 2 and spec §9: `Loading the model (the first answer after a pause takes about a minute)` with ticking seconds for the whole wait.
- **What happened:** at 210 ms the stream sent `loading_model` and then `thinking` back to back. The loading row was marked `✓` immediately and the 34.6 s load was shown as `Working out the next step · 0 s … 34 s` (`s02-cold-2-first-step.png`, `s02-cold-loading-15s.png`; rows in `timing.jsonl`, scenario "S2 cold"). The reader is told the model is thinking while it is still loading, and is never told why the first answer is slow.
- **Likely cause:** `FinAiMine-AI/agent/runner.py:436-437` yields `loading_model` when `/api/ps` says the model is not loaded, then `runner.py:459-460` yields `thinking` straight after building the graph. The load happens inside the first model call that follows, so nothing marks its end.
- **Fix:** in `_execute_admitted`, when `status.loaded` is false, do not yield `thinking` at line 460. Either (a) yield it lazily on the first item from `_receive_stream_item` (the first chunk proves the model is loaded), or (b) before `build_graph`, await an explicit load (`POST /api/generate` with the model, an empty prompt and `keep_alive`) under the same idle budget, then yield `thinking`. No UI change is needed: the UI already shows the loading row with its clock while it is the last row. Add a runner test with a fake status probe (`loaded=False`) and a model whose first chunk is delayed, asserting no `thinking` event before that chunk.

### H2. axe "serious": aria-hidden content is still focusable while a chat row menu is open

- **What I did:** on a finished chat at 1440×900, focused *Actions for How did TCS do against the Nifty this year?*, pressed Enter, ran axe (WCAG 2.0/2.1/2.2 A and AA). Repeated with the menu showing *Delete this chat?*.
- **Expected:** rubric 9, axe clean of serious and critical.
- **What happened:** `aria-hidden-focus` (serious) on 5 nodes in both states: the skip link, the top bar, the sidebar `nav`, the page body and the dock (`axe.json`, keys `desktop-chats-menu-open` and `desktop-delete-confirm`; `a11y-chats-menu.png`, `a11y-delete-confirm.png`). The page with the menu closed, the phone page and the phone Chats drawer are clean.
- **Likely cause:** `src/features/assistant/ChatsPanel.tsx:194` uses Radix `DropdownMenu.Root` in its default modal mode, which sets `aria-hidden` on everything outside the menu while those regions keep focusable links and buttons.
- **Fix:** `<DropdownMenu.Root modal={false} onOpenChange={…}>`. Focus still moves into the menu, arrow keys and Esc still work, and the rest of the page is no longer hidden. Then add an axe scan with a row menu open (and in the delete-confirm state) to `e2e/a11y.spec.ts`. The same default-modal pattern may exist in other menus (the user menu, Columns); they are outside this review.

## 4. Soft findings

### S1. The sidebar's *Assistant* link opens an empty new chat while the answer is still being written in another chat
- **Did:** started a question, went to Stocks (the sidebar showed `WORKING`), clicked *Assistant* in the sidebar.
- **Expected:** spec §9 "come back to a live or finished turn"; the `WORKING` chip invites that click.
- **Happened:** landed on `/assistant` with the starting prompts and no turn; the live chat was only reachable from the Chats list (`s06-leave-2-back-via-sidebar.png`, then `s06-leave-3-back-live.png`).
- **Fix:** while a run is active (`useActiveRuns()` in `src/app/layout/useAssistantWorking.ts`), point the sidebar, rail and phone-bar *Assistant* link at `/assistant/<sessionId>` of the newest active run, and do the same for *Open* when there is one.

### S2. A chat whose first answer is stopped or fails stays "New chat" forever; a later question then names it
- **Happened:** the stopped funds chat and the reloaded chat are both still "New chat" after reload; the stopped chat later took the title of its second question, "Which Nifty 50 stocks had the biggest…" (`s06-stop-5-reopened.png`, `a11y-delete-confirm.png`). Every new chat is also listed as "New chat" for the 20 to 160 s of its first answer (`s01-warm-2-first-step.png`).
- **Expected:** spec §7: the title comes from the first question.
- **Cause:** `FinAiMine-AI/agent/runner.py:279-296` sets the title only after `_execute_admitted` completes; the stop and error paths never call `set_title_if_default`.
- **Fix:** set the title right after the user message is stored (before `accepted` at runner.py:267) and yield `title` there, so it holds for stopped and failed turns and shows in the list at once.

### S3. The offline notice never clears on an open page, so Send stays disabled after the model is back
- **Did:** with Ollama stopped, opened `/assistant` (notice shown), restarted Ollama, waited 60 s, then sent a window focus event.
- **Happened:** notice and disabled Send stayed for the full 60 s and after the focus event; only a reload cleared them (`s03-d-open-page-60s-after-model-back.png`, then `s03-d-after-reload.png`). The reverse also happens: when the model died after the page opened, the failed turn appeared but the notice did not (scenario 3a).
- **Cause:** `src/features/assistant/queries.ts:15-23`: `useChatStatus` has `staleTime: 30_000` and no polling.
- **Fix:** `refetchInterval: (query) => (query.state.data?.available === false ? 10_000 : false)`, and invalidate `['chat','status']` when a turn ends with `error.code === 'model_unavailable'`.

### S4. The palette offers "Ask the assistant" while the model is down, and leaves an empty failed chat
- **Happened:** see scenario B. The ask is honest and fails fast, but it adds a "New chat" holding only a failed turn (`s03-c-palette-ask-end.png`).
- **Fix:** in `src/features/search/CommandPalette.tsx`, read `useChatStatus()`; when `available === false`, show the ask entry as disabled with the notice's words, or route to `/assistant` with the text placed in the composer instead of sending.

### S5. The first Send on a new chat moves focus from the composer to the page heading
- **Happened:** after Enter, the `Assistant` heading takes focus with a gold ring (`s01-warm-2-first-step.png`, `s04-r2-queued-8s.png`); a keyboard user must Tab back down to reach Stop, and a screen reader hears "Assistant, heading" instead of the first step.
- **Cause:** the session is created and the app navigates `/assistant` → `/assistant/<id>` (`src/features/assistant/ChatRunProvider.tsx:377`), and `src/app/layout/routeFocus.ts:19-36` treats every path change as a new page.
- **Fix:** navigate with `{ replace: true, state: { keepFocus: true } }` and return early in `useFocusOnRouteChange` when `location.state?.keepFocus` is set.

### S6. After the session expires, the question is lost, and a finished answer vanishes into the sign-in screen
- **Happened:** (a) typed "Is RELIANCE above its 200-day average?" with an expired session: sign-in screen, then after signing in the composer is empty (`s07b-new-chat-4-after-signin.png`; same for an existing chat). (b) Session ended while an answer streamed: the answer finished on the server, then the page switched to the sign-in screen at about 24 s, so the reader never saw it end (`s07-expiry-midstream-3-first-token.png`, AI log: `GET /api/chat/sessions 401`, `GET /api/me 401`).
- **Fix:** before calling `reportSessionExpired` in `handleAuthOrBusy` (`ChatRunProvider.tsx:198-208`), store `{sessionId, text, context}` in `sessionStorage`, and have the Assistant page restore it into the composer once signed in. The answer itself is saved server-side, so (b) only needs the reader to land back on that chat after signing in (keep the `next` path).

### S7. On `127.0.0.1` the app says it can't reach FinAiMine instead of naming the right address
- **Happened:** `s11-127-0-signin-page.png`: "Can't reach FinAiMine right now. Nothing is shown rather than old numbers." with *Try again*, no sign-in link. *Try again* can never work.
- **Fix:** when `location.hostname` differs from `new URL(env.apiUrl).hostname`, show "Open FinAiMine at http://localhost:5173. Sign-in only works on that address." with a link. In the README, add one sentence near the top of the Docker section: "Open the app at `http://localhost:5173`, not `127.0.0.1`: sign-in needs the UI, API and workspace on one host name."

### S8. A tool step's detail is the raw comma-joined table list
- **Happened:** `Reading RELIANCE · gold_stock_features,gold_sentiment_agg,gold_predictions,silver_fundamentals · 9 Dec`, no spaces, 90 characters on one row (`s07-expiry-midstream-3-first-token.png`, `s10-forced-tool-done.png`).
- **Cause:** `src/features/assistant/stepRows.ts:75-77` prints `step.source` as sent.
- **Fix:** split on `,` and show `4 tables · 9 Dec` (full list in the row's `title`), or at least join with `, `.

### S9. A stopped turn shows no time until the chat is reopened; a failed turn says "Used no tools · 0 s"
- **Happened:** live stopped turn: `Used 1 tool`; after reload: `Used 1 tool · 10 s` (`s06-stop-4-stopped.png` vs `s06-stop-5-reopened.png`). Failed turns open with `Used no tools · 0 s` above the error (`s03-c-palette-ask-end.png`).
- **Cause:** `turnFromRun` (`AssistantTurn.tsx:255`) has no `elapsed_ms` when the stream was aborted; the disclosure renders for every non-running turn.
- **Fix:** for a stopped run use `Date.now() - startedAt`; hide the disclosure when a failed turn has no steps.

### S10. "Writing the answer" is shown before the data is read when the model narrates its plan
- **Happened:** funds prompt on the phone: `Writing the answer` ran from 2.3 s to 9.8 s, then `Reading your watchlist` and `Reading funds`, then a second `Writing the answer`. The answer keeps the narration "I'll pull your watchlist and the fund data now." (`answers.md`, S5 and S6; reload scenario starts "Let me first check your watchlist…").
- **Fix (AI):** in the runner, hold tokens that arrive in a model turn that ends with tool calls and drop them (or show them only as the `thinking` row); emit `writing` only for the final model turn. Add "Do not announce which tools you will call" to the prompt.

### S11. The *Answer ready* toast does not say which chat
- **Fix:** `toast(`${ANSWER_READY}: ${title}`)` using the session title from the cache (`ChatRunProvider.tsx:158-166`).

### S12. Forced colours: the question loses its plate and both dock tabs look selected
- **Happened:** `s10-forced-tool-done.png`: the user's question is bare right-aligned text; *Watchlist* and *Chats* both carry an underline.
- **Fix:** give the user turn `border: 1px solid transparent` (forced colours draws it) and draw the active tab's underline with a property forced colours keeps (for example `border-bottom` set only on the active tab).

### S13. A watchlist read shows the chip `user_state` with no date
- **Happened:** `Sources user_state` (`s06-stop-4-stopped.png`, `s05-phone-funds-4-done.png`). The other chips are warehouse tables with dates; this one is an internal store name.
- **Fix (AI):** have `get_my_watchlist` report `source: "your watchlist"` (or the UI map `user_state` to *Your watchlist*).

### S14. Chat rows double the Tab stops in the dock
- Every chat row is two stops (the link and its *Actions* button); with 14 chats that is 28 Tabs between the composer and the end of the page (`TAB from composer` in the run log). Consider a roving tab index in the list, or making *Actions* reachable with an arrow key from its row.

### S15. Model figures in answers do not follow DESIGN.md's figure rules
- ISO dates (`2026-12-09`) where the product writes `9 Dec`; hyphen-minus in `-15.91%` while the funds table uses a true minus; percentages to 4 decimals (`14.4008%`); `5-year CAGR is not available (null)` says `null` to the reader. Fix in the prompt (`prompts.py`): dates as "9 Dec 2026", two decimals for percentages, true minus, and "not available" without "null". Optionally have the tools return pre-formatted strings.

### S16. Unsourced commentary next to sourced figures
- The funds answer says the debt fund's −2.42% is "expected for a debt fund in a rising-rate environment": no tool returned rates. The prompt already asks for every number from a tool; add "do not explain moves with causes the tools did not return".

### S17. Chatty closers in answers
- "Want me to break any of these down…", "If you'd like, I can…", "Just let me know which you'd prefer." in most answers. Suggest one line in the prompt: "End with the last fact; do not offer follow-ups."

## 5. Copy review

Applied `better-writing` and `humanizer`. Strings come from `src/features/assistant/copy.ts` unless marked (AI) for server text.

| Current | Proposed | Why |
|---|---|---|
| `Waiting for the model` (first row, 0.1 s) | `Sending your question` | It is marked done 0.1 s after send, before the model is involved; the queue and loading rows cover real waiting |
| `Working out the next step` (as the first phase, before any tool) | `Reading your question` | "Next step" implies a previous one. Keep `Working out the next step` for the row after a tool |
| `Loading the model (the first answer after a pause takes about a minute)` | `Loading the model, about a minute after a pause` | Shorter for a step row; the clock already says how long it has been |
| (AI) `The assistant's model isn't reachable right now. Try again once Ollama is running.` | `The assistant's model isn't running, so this answer couldn't start. Try again when it's back.` | "Ollama" is a builder's word; match the notice's "isn't running" |
| `The assistant's model isn't running. Answers can't start until it is.` | `The assistant's model isn't running. You can ask again once it's back.` | Points forward instead of restating the block |
| `The model is asleep; the first answer takes about a minute longer.` | `The model is asleep, so the next answer takes about a minute longer.` | "First" is unclear in a chat that has answers |
| `Used no tools · 0 s` (on a failed turn) | (hide it) | Says nothing about a turn that never ran |
| `Used 2 tools · 41 s` | `Read 2 sources · 41 s` | Readers think in data, not tools (spec-fixed string: needs the owner's yes) |
| `Stopped` | `Stopped before it finished` | Says the text above is incomplete; also true after a reload, where the reader did not press Stop |
| `Answer ready` | `Answer ready: <chat title>` | Several chats can be open |
| `New chat` (row title during and after an unfinished first answer) | the question, cut to 60 characters | See S2 |
| Step detail `gold_stock_features,gold_sentiment_agg,…` | `4 tables · 9 Dec` | See S8 |
| Chip `user_state` | `Your watchlist` | Internal store name |
| `Delete this chat?` / `Delete` / `Cancel` | `Delete "<title>"?` / `Delete chat` / `Cancel` | Name the object; verb plus object on the destructive button |
| `The answer could not start. Try again.` | `The answer couldn't start. Try again.` | Other strings use contractions (`couldn't be renamed`) |
| Drawer close button `Close` | `Close chats` | An icon button's name says what it closes |
| (UI shell, `127.0.0.1`) `Can't reach FinAiMine right now. Nothing is shown rather than old numbers.` | `Open FinAiMine at http://localhost:5173. Sign-in only works on that address.` (only when the host differs) | See S7 |
| Palette `Ask the assistant: "…"` while the model is down | disabled, with `The assistant's model isn't running` | See S4 |

Strings that read well and should stay: `In line: 1 question ahead`, `Waited in line`, `Reading RELIANCE prices, year to date`, `Start with one of these, or ask your own.`, `No FinAiMine data used`, `Not financial advice.`, `There's no chat at this address.` / `Start a new chat`, `Use 80 characters or fewer.`, `No chats yet.`, `WORKING`.

## 6. Render cost while streaming

Measured on scenario 1 (103 s, 897 characters of answer) and scenario 8 (101 s, 886 characters), desktop, with a `longtask` and Event Timing observer in the page, `Performance.getMetrics` every 2 s, and a 20 s Chrome trace from the first token (`ux-scripts/s01-warm-trace.json`, 2.6 MB).

| Measure | Result |
|---|---|
| Long tasks (> 50 ms) | **0** in every turn of the review (all 12 turns in `timing.jsonl`), so 0 per second of streaming |
| Main thread busy while writing | 1.5 to 3.2% of wall time (`TaskDuration`); script 0.6 to 1.3% |
| 20 s trace window | 1,337 tasks, 423 ms busy (2.1%), longest task 8.6 ms; FunctionCall 217 ms, Layout 33 ms, Paint 25 ms |
| Input latency in the composer while streaming | 17 bursts of typing during writing: every event's duration was 16 ms (Event Timing's floor at this threshold); worst event in the whole run 40 ms (the first keystroke before sending). Processing delay 0 to 4 ms |
| Worse as the answer grows? | No. Script share stays 0.8 to 1.3% per 2 s window from 26 to 897 characters in both runs |

Reading: each token does more work than it needs to, but at this model's speed (about 10 characters a second) it does not matter. Every `token` event calls `notify()` (`ChatRunProvider.tsx:239`), which builds a new `runs` object, so every `useChatRunApi()` consumer re-renders: the Assistant page, `Conversation`, the live `AssistantTurn`, the sidebar and bottom bar through `useAssistantWorking`, and the palette when open. Saved turns are memoised (`SavedAssistantTurn`) and are not redrawn. `Markdown` is memoised on the whole text (`Markdown.tsx:524`), so each token re-parses the entire answer with remark-gfm; that is O(n) per token and O(n²) per answer. At 900 characters it costs under 1 ms a token. A much faster model or a 10,000-character answer would be the time to split the text into finished blocks (parse once) plus the open tail, and to give the sidebar a selector that only changes when a run starts or ends. Not a finding today.

## 7. Screenshots showing a username

Desktop screenshots of the signed-in app show the signed-in reader's username in the top bar's user menu button (reader 1, or reader 2 in `s04-r2-*`):

`a11y-chats-menu.png a11y-delete-confirm.png a11y-disclosure-open.png a11y-rename.png probe-empty-desktop.png reload-1-before.png reload-2-after-1s.png reload-3-after-8s.png reload-4-next-question-1-send.png reload-4-next-question-2-first-step.png reload-4-next-question-3-first-token.png reopen-from-list.png s01-0-empty.png s01-warm-1-send.png s01-warm-2-first-step.png s01-warm-3-first-token.png s01-warm-4-done.png s02-0-asleep-note.png s02-cold-1-send.png s02-cold-2-first-step.png s02-cold-3-first-token.png s02-cold-4-done.png s02-cold-loading-15s.png s03-a-send-after-model-died-1-send.png s03-a-send-after-model-died-2-first-step.png s03-a-send-after-model-died-4-done.png s03-b-offline-after-attempts.png s03-b-offline-notice.png s03-c-palette-ask-2s.png s03-c-palette-ask-end.png s03-c-palette-ask-offered.png s03-d-after-reload.png s03-d-model-back.png s03-d-open-page-60s-after-model-back.png s03-d-open-page-after-45s.png s04-r1-1-send.png s04-r1-2-first-step.png s04-r1-3-first-token.png s04-r1-4-done.png s04-r2-0-chats-list.png s04-r2-1-send.png s04-r2-2-first-step.png s04-r2-3-first-token.png s04-r2-4-done.png s04-r2-queued-8s.png s06-leave-1-working-chip.png s06-leave-2-back-via-sidebar.png s06-leave-3-back-live.png s06-leave-4-answer-ready-toast.png s06-leave-5-opened.png s06-stop-1-send.png s06-stop-2-first-step.png s06-stop-3-first-token.png s06-stop-4-stopped.png s06-stop-5-reopened.png s07-expiry-midstream-1-send.png s07-expiry-midstream-2-first-step.png s07-expiry-midstream-3-first-token.png s07-expiry-midstream-4-done.png s07b-new-chat-1-send.png s07b-new-chat-4-after-signin.png s07c-existing-chat-1-send.png s07c-existing-chat-4-after-signin.png s08-chat-full.png s08-followup-1-send.png s08-followup-2-first-step.png s08-followup-3-first-token.png s08-followup-4-done.png s09-aapl-1-send.png s09-aapl-2-first-step.png s09-aapl-3-first-token.png s09-aapl-4-done.png s10-forced-1-send.png s10-forced-2-first-step.png s10-forced-3-first-token.png s10-forced-4-done.png s10-forced-disclosure-open.png s10-forced-tool-done.png`

The phone screenshots (`s05-phone-*.png`, reader 2) show only the first letter of the username in the avatar button.

Screens without a username: `s11-127-0-signin-page.png`, `s07b-*-2-after-1s.png`, `s07b-*-3-after-5s.png`, `s07c-*-2-after-1s.png`, `s07c-*-3-after-5s.png`, `s07-expiry-a-after.png`, `s07-expiry-b-end.png` (sign-in or error screens).

Disclosure: no username or password was written to any file. Two diagnostic printouts in the reviewer's own console (the top bar's text in an early probe, and the user menu button's accessible name in the keyboard-path log) included reader 1's username. They exist only in this session's transcript, not in the repository or this folder.

## 8. Worth keeping

- The running step with its ticking `· N s` works on the real model: through a 34 s load, a 98 s queue and 80 s of writing the page never looked stuck, without a spinner.
- The queue row (`In line: 1 question ahead`, then `Waited in line`) is clear and the first reader is untouched.
- Stop and reload both leave an honest `Stopped` answer with its sources, and the server frees the model at once.
- Leaving the page mid-answer, the `WORKING` chip and the *Answer ready / Open* toast.
- The phone layout: composer and chips stay put, wide tables scroll inside their own box, the Chats drawer handles focus properly.
- The live region reads steps and *Answer ready* only.
- Rendering is cheap: no long tasks, typing stays instant while an answer streams.
- Grounding held: every figure came with a source chip, AAPL was refused honestly, missing 5-year returns were called missing.
