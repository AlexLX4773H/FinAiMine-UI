# Assistant look-and-feel re-run after the fix wave (22 Dec 2026)

**Verdict: FAIL (1 hard, 6 soft)**

Builds: AI `18239c9`, UI `eb7b058`, Ollama 0.40.3 with `qwen3.8:latest`. Same method, scripts and viewports as the first review (`report.md`). New evidence in this folder:

- `timing-rerun.jsonl`: one timing row per turn.
- `answers-rerun.md`: the answers as the reader saw them.
- `axe-rerun.json`: axe results for 11 states.
- `rerun-*.png`: screenshots.

The first report and its screenshots are untouched. Ollama was stopped and restarted once for scenario 3; it is running at the end (`{"version":"0.40.3"}`).

The scripts now pass all console output through a filter that replaces both readers' usernames with `<reader 1>` and `<reader 2>`. No username or password was printed in this run.

## 1. Findings from the first review

| Finding | Result | Evidence |
|---|---|---|
| H1 cold model shows "Working out the next step" | **FIXED** | Cold, no context: `Loading the model, about a minute after a pause` ran from 203 ms to 31.3 s with its clock ticking every second, then writing began (`rerun-s02-cold-loading-15s.png`). Cold with *About: TCS*: `Reading TCS · 4 tables · 9 Dec` first, then the loading row from 204 ms to 56.8 s (`rerun-s02b-cold-stock-2-first-step.png`). New nit: S19 |
| H2 axe serious with a row menu open | **FIXED** | 0 violations in all 11 states: desktop empty, finished chat, row menu open, delete confirm, rename, user menu open, phone empty, phone drawer, phone drawer with a row menu open, phone delete confirm (`axe-rerun.json`). Esc from the menu returns focus to its *Actions* button |
| S1 sidebar link opened an empty chat | **FIXED** | Mid-answer on Stocks (`WORKING` shown), the sidebar *Assistant* link landed on the running chat (`/assistant/<id>`, 2 turns, phase `writing`). `rerun-s06-leave-2-back-via-sidebar.png` |
| S2 title only after a finished answer | **FIXED** | Title in the Chats list at first step (`rerun-s01-warm-2-first-step.png`); the stopped funds chat keeps "Compare my funds' 3-year returns." (toast in `rerun-s06-leave-4-answer-ready-toast.png`) |
| S3 offline notice never cleared | **FIXED** | Model stopped after the page opened: the failed turn appears and the notice and disabled Send follow within 3 s (`rerun-s03-a-after-3s.png`). Model restarted: the open page cleared the notice by itself after 7.1 s |
| S4 palette ask offered while down | **FIXED** | Entry shows `Ask the assistant: "How is RELIANCE doing this month"` with `The assistant's model isn't running`, `aria-disabled="true"`; click and Enter send nothing (0 POSTs). `rerun-s03-c-palette-ask-offered.png` |
| S5 focus jumped to the heading | **FIXED** | After the first Send the composer keeps focus and the heading has no ring (`rerun-s01-warm-2-first-step.png`) |
| S6 question lost after sign-in | **FIXED** | Expired session, new chat and existing chat: after signing in, the composer holds "Is RELIANCE above its 200-day average?" / "And INFY?" on the same page (`rerun-s07b-new-chat-4-after-signin.png`, `rerun-s07c-existing-chat-4-after-signin.png`). Mid-stream expiry: sign-in returns to the chat with the finished answer (`rerun-s07-expiry-a-after-signin.png`) |
| S7 127.0.0.1 message | **FIXED** | "Open FinAiMine at http://localhost:5173/assistant. Sign-in only works on that address." with the address as a link (`rerun-s11-127-0-signin-page.png`); README line 33 says it |
| S8 raw comma-joined tables | **FIXED** | `Reading RELIANCE · 4 tables · 9 Dec`, `Looking up "AAPL" · 2 tables · 9 Dec` |
| S9 stopped turn without time; "Used no tools · 0 s" on failures | **FIXED** | Live stopped turn: `Used 1 tool · 14 s`, same after reopening; failed turns open straight with the error (`rerun-s03-a-send-after-model-died-4-done.png`) |
| S10 "Writing the answer" before tools; narrated plans | **FIXED** | No run showed a writing row before a tool row (12 timed runs). No answer announced its tools (13 of 13) |
| S11 toast did not name the chat | **FIXED** | `Answer ready: Compare my funds' 3-year returns.`; the live region still says `Answer ready` |
| S12 forced colours | **FIXED** | The question keeps its plate; only *Chats* is underlined (`rerun-s10-forced-disclosure-open.png`). Dock tab label box is identical in both states (x 1141 / 1219.38, y 58, height 19; tab height 40), so the 2 px underline does not shift the label (`rerun-a11y-tabs-*.png`) |
| S13 `user_state` chip | **FIXED** | `Sources Your watchlist` |
| S14 Tab stops in the Chats list | NOT FIXED (deferred by decision) | Unchanged |
| S15 figure formatting | PARTLY | Dates: all 8 answers that gave a date used "9 Dec 2026"; no ISO date anywhere; no "null" in 13 answers. Kept by decision: 4-decimal percentages (`-0.1658%`, `14.4008%`) and hyphen-minus |
| S16 unsourced causes | **FIXED** (13 of 13 held) | The funds answer now stops at the figures; no "because" or "expected for" claims |
| S17 follow-up offers | PARTLY (10 of 13 held) | Offers remain where the model could not answer: AAPL ("If you'd like, I can look up an Indian stock or fund instead.") and twice on the funds prompt with an empty watchlist ("share the AMFI scheme codes … and I can pull their 3-year returns") |
| Copy (section 5) | **FIXED** | Seen live: `Sending your question`, `Reading your question`, `Loading the model, about a minute after a pause`, `The assistant's model isn't running, so this answer couldn't start. Try again when it's back.`, `… You can ask again once it's back.`, `The model is asleep, so the next answer takes about a minute longer.`, `Delete "What does delivery % tell me?"?` / `Delete chat` / `Cancel`. `Used N tools` and `Stopped` kept as agreed |

### Scenarios re-run

Timing is ms after send: first step row / first token / done.

| # | Outcome | Timing |
|---|---|---|
| 1 warm | PASS | 101 / 20,401 / 86,314 |
| 2 cold | PASS (H1 fixed); with stock context also PASS | 107 / 31,315 / 78,704; with *About: TCS* 104 / 61,309 / 132,312 |
| 3 Ollama stopped | PASS | failed turn 106 / none / 201 |
| 5 phone | PASS. Drawer: modal, focus held, Esc back to *Chats*, choosing a chat closes it; *Ask about RELIANCE* lands with the chip. The funds prompt no longer makes a table (S18), so I checked tables with a direct question: the table scrolls in its box (631 vs 358 px), page 390 = 390 | funds 102 / 6,603 / 18,201; about RELIANCE 101 / 5,101 / 47,212; table 104 / 14,001 / 65,807 |
| 6 stop, leave and return | PASS (Stop settles in 48 ms) | 105 / 5,412 / stopped at 14,210 |
| 7 session expiry | PASS | mid-stream 104 / 9,301 / sign-in screen at end |
| 8 follow-up | PASS | 107 / 20,303 / 85,309 |
| 11 127.0.0.1 | PASS (fails as expected, says what to do) | n/a |
| A reload mid-answer | PASS. Partial text with `Stopped` from the first second after reload, 8 of 8 checks; next question did not queue | n/a (`rerun-reload-*.png`) |
| B palette ask, model down | PASS (entry disabled with reason) | n/a |
| 10 reduced motion and forced colours (for S12) | PASS. No animation or transition; live region said only row labels and `Answer ready` | 112 / 17,500 / 30,906 |

Across all 12 timed turns: first row within 101 to 112 ms, largest gap between visible changes 1,010 to 1,114 ms (100 ms sampling), composer fixed, no sideways scroll, 0 long tasks.

## 2. New findings

### H3. The model's reasoning leaked into an answer, so the reader saw it twice
- **What I did:** on the phone, from *Ask about RELIANCE →* on the stock page, asked "What was its last close?" (reader 2).
- **Expected:** spec §7.2 "No reasoning leak": with `OLLAMA_THINK=false`, any `<think>…</think>` text is dropped from tokens and from the stored answer.
- **What happened:** the answer showed the same two paragraphs twice (`rerun-s05-phone-about-4-done.png`). The stored message (fetched from `GET /api/chat/sessions/<id>`) shows why: the model's reasoning text, then a bare `</think>`, then the answer. The markdown renderer drops the `</think>` tag, so the reader sees reasoning plus answer as one answer. This happened in 1 of the 13 answers in this run and in none of the first review's answers. This time the reasoning matched the answer word for word; another time it could be the model's working notes.
- **Likely cause:** `FinAiMine-AI/agent/runner.py:84-136`, `_ThinkFilter`, only strips a span that starts with `<think>`. Qwen3's chat template can open the think block in the prompt, so the model's output starts inside it and only the closing tag appears. The filter passes everything before an orphan `</think>`.
- **Fix:** in `_ThinkFilter`, treat an orphan `</think>` (seen while not in a think span) as the end of a reasoning span that began at the start of the current model round: drop the text before it. Because that text may already have been streamed, either hold a round's first tokens until it is clear no `</think>` follows (for example the first 400 characters, or until a newline after 200), or send a `reset` event that clears the live text. Strip the same prefix from the stored answer. Add a runner test feeding `"reasoning…</think>\n\nAnswer"` in chunks and asserting only `"Answer"` is emitted and stored.

### S18. The *Funds* starter prompt dead-ends for a reader with no funds in the watchlist
- "Compare my funds' 3-year returns." now reads the watchlist and stops: "Your watchlist has no mutual funds saved yet, so there are no funds to compare. If you'd like, share the AMFI scheme codes…" (`rerun-s05-phone-funds-4-done.png`; same on desktop in scenario 6). In the first review the model compared all eight tracked funds in a table. Both readers' watchlists are empty, as a new user's would be. A starter prompt should always produce a useful answer.
- **Fix:** either word the starter as "Compare the tracked funds' 3-year returns." (`copy.ts`, `STARTING_PROMPTS`), or add a prompt rule: "When the user says 'my funds' or 'my stocks' and the watchlist has none, use all tracked funds or stocks and say so in one line."

### S19. A zero-length "done" row appears on a cold start
- When the model's first chunk arrives, `thinking` and the next phase arrive together, so a `✓ Reading your question` (no context) or `✓ Working out the next step` (after the prefetch) row appears already done at the same instant as `Writing the answer` or the next tool row (`timing-rerun.jsonl`: S2 cold, both at 31,315 ms; S2b both at 56,807 ms). It reads as a step that took no time.
- **Fix:** in `runner.py`, when `awaiting_first_item` is set and the first item is a token, skip the held `thinking` and let `writing` follow `loading_model` directly. Alternatively, in `stepRows.ts`, drop a phase row whose start equals the next row's start.

### S20. The "model is asleep" note stays after the model has loaded (missed in the first review)
- After a cold answer finishes, the note "The model is asleep, so the next answer takes about a minute longer." is still above the composer, although the model is now loaded (`rerun-s02-cold-4-done.png`; the first run's `s02-cold-4-done.png` shows the same).
- **Fix:** invalidate `['chat','status']` when any turn ends (`done` or `error`), in `ChatRunProvider.tsx` next to `writeFinalMessages`.

The 6 soft findings counted in the verdict: S14 (deferred), S15 (partly), S17 (partly), S18, S19, S20.

## 3. Prompt-rule adherence (13 answers)

| Rule | Held |
|---|---|
| S10: no announcing tools, no writing row before tools | 13 of 13 |
| S15: dates as "9 Dec 2026" | 8 of 8 answers with a date (0 ISO dates) |
| S15: "not available", never "null" | 13 of 13 |
| S16: no causes the tools didn't return | 13 of 13 |
| S17: no follow-up offers | 10 of 13 (the 3 misses are all "can't answer" cases) |
| Reasoning kept out of the answer | 12 of 13 (H3) |

## 4. Screenshots showing a username

Desktop screenshots of the signed-in app show reader 1's username in the top bar's user menu button:

`rerun-a11y-chats-menu.png rerun-a11y-delete-confirm.png rerun-a11y-rename.png rerun-a11y-tabs-chats-selected.png rerun-a11y-tabs-watchlist-selected.png rerun-reload-1-before.png rerun-reload-2-after-1s.png rerun-reload-3-after-8s.png rerun-reload-4-next-question-1-send.png rerun-reload-4-next-question-2-first-step.png rerun-reload-4-next-question-3-first-token.png rerun-s01-0-empty.png rerun-s01-warm-1-send.png rerun-s01-warm-2-first-step.png rerun-s01-warm-3-first-token.png rerun-s01-warm-4-done.png rerun-s02-0-asleep-note.png rerun-s02-cold-1-send.png rerun-s02-cold-2-first-step.png rerun-s02-cold-3-first-token.png rerun-s02-cold-4-done.png rerun-s02-cold-loading-15s.png rerun-s02b-cold-stock-1-send.png rerun-s02b-cold-stock-2-first-step.png rerun-s02b-cold-stock-3-first-token.png rerun-s02b-cold-stock-4-done.png rerun-s03-a-after-3s.png rerun-s03-a-send-after-model-died-1-send.png rerun-s03-a-send-after-model-died-2-first-step.png rerun-s03-a-send-after-model-died-4-done.png rerun-s03-b-offline-after-attempts.png rerun-s03-b-offline-notice.png rerun-s03-c-palette-ask-2s.png rerun-s03-c-palette-ask-end.png rerun-s03-c-palette-ask-offered.png rerun-s03-d-model-back.png rerun-s03-d-open-page-after-45s.png rerun-s06-leave-1-working-chip.png rerun-s06-leave-2-back-via-sidebar.png rerun-s06-leave-3-back-live.png rerun-s06-leave-4-answer-ready-toast.png rerun-s06-leave-5-opened.png rerun-s06-stop-1-send.png rerun-s06-stop-2-first-step.png rerun-s06-stop-3-first-token.png rerun-s06-stop-4-stopped.png rerun-s06-stop-5-reopened.png rerun-s07-expiry-a-after-signin.png rerun-s07-expiry-midstream-1-send.png rerun-s07-expiry-midstream-2-first-step.png rerun-s07-expiry-midstream-3-first-token.png rerun-s07b-new-chat-1-send.png rerun-s07b-new-chat-4-after-signin.png rerun-s07c-existing-chat-1-send.png rerun-s07c-existing-chat-4-after-signin.png rerun-s08-chat-full.png rerun-s08-followup-1-send.png rerun-s08-followup-2-first-step.png rerun-s08-followup-3-first-token.png rerun-s08-followup-4-done.png rerun-s09-aapl-1-send.png rerun-s09-aapl-2-first-step.png rerun-s09-aapl-3-first-token.png rerun-s09-aapl-4-done.png rerun-s10-forced-1-send.png rerun-s10-forced-2-first-step.png rerun-s10-forced-3-first-token.png rerun-s10-forced-4-done.png rerun-s10-forced-disclosure-open.png rerun-s10-forced-tool-done.png`

The phone screenshots (`rerun-s05-phone-*.png`, `rerun-phone-drawer-row-menu.png`) show only the first letter of the username. The sign-in and 127.0.0.1 screens (`rerun-s11-127-0-signin-page.png`, `rerun-s07b-*-2-after-1s.png`, `rerun-s07b-*-3-after-5s.png`, `rerun-s07c-*-2-after-1s.png`, `rerun-s07c-*-3-after-5s.png`, `rerun-s07-expiry-a-after.png`, `rerun-s07-expiry-b-end.png`, `rerun-s07-expiry-midstream-4-done.png`) show none.
