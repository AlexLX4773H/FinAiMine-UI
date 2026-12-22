# Assistant focused check after the second fix wave (22 Dec 2026)

**Verdict: PASS (0 hard, 5 soft)**

Builds: AI `5e9f099`, UI `00f5ed5`, Ollama 0.40.3 with `qwen3.8:latest`. Same accounts, method, viewports and console username filter as `report-rerun.md`. New evidence in this folder:

- `timing-rerun2.jsonl`: 11 turns. Each row now also records every step row's state the first time it is seen, plus any live duplicated paragraph or `<think>` tag.
- `answers-rerun2.md`: the answers as the reader saw them.
- `rerun2-*.png`: screenshots.

I unloaded the model twice with `ollama stop`. The server was not stopped. Ollama is running at the end (`{"version":"0.40.3"}`).

## 1. Items checked

| Item | Result | Evidence |
|---|---|---|
| **S19** zero-length `✓` row on a cold start | **PARTLY** | **No context:** clean. Rows went `Sending` (102 ms), then `Loading the model…` running from 210 ms, then at 28,801 ms `Loading` done and `Writing the answer` running. No `Working out the next step` row at all (`rerun2-cold-plain-*`). **About: TCS:** still there. At 33,901 ms `✓ Done: Working out the next step` appears, never having been seen running, in the same 100 ms sample as `● Reading TCS prices, 1 month` starts (`timing-rerun2.jsonl`, row "R2 cold stock"). See S19 below |
| **S20** asleep note after the answer | **FIXED** | Note present before Send in both cold runs; 0 occurrences at done, +3 s, +8 s and +15 s (`rerun2-cold-plain-5-note-15s-after-done.png`, `rerun2-cold-stock-5-note-15s-after-done.png`) |
| **S18** Funds starter, empty watchlist (reader 1, desktop) | **FIXED** | "Compare the tracked funds' 3-year returns." gives a table of all 8 tracked funds ranked by 3-year CAGR, dated 8 Dec 2026, with one source (`rerun2-funds-starter-4-done.png`, `rerun2-funds-starter-full.png`). First token 12.6 s, done 62.7 s |
| **H3** reasoning leak | **FIXED** in 11 of 11 turns | See section 2. The stored text never had `</think>` or a repeated paragraph; neither did the screen, live or at done. This includes the phone *Ask about RELIANCE → What was its last close?* path that leaked last time (`rerun2-phone-about-reliance-4-done.png`) |
| Anything the fixes broke | Nothing found from these fixes | One new soft finding (S21) whose code predates both fix waves |

## 2. H3: stored-message check per turn

For every turn the script fetched `GET /api/chat/sessions/<id>` and checked the last assistant message for `<think>` or `</think>`, and for any paragraph over 40 characters that appears twice. During streaming the page monitor checked the live answer every 100 ms for the same two things.

| # | Turn | Reader, view | Stored `</think>` | Stored repeat | Live leak | Status |
|---|---|---|---|---|---|---|
| 1 | Cold, no context: "What does delivery % tell me?" | 1, desktop | no | no | no | complete |
| 2 | Cold, About TCS: "How has it done this month?" | 1, desktop | no | no | no | complete |
| 3 | Funds starter | 1, desktop | no | no | no | complete |
| 4 | About INFY: "What was its last close?" | 1, desktop | no | no | no | complete |
| 5 | About TCS: "Is it above its 200-day average?" | 1, desktop | no | no | no | complete |
| 6 | Stocks starter (RELIANCE vs Nifty) | 1, desktop | no | no | no | complete |
| 7 | Follow-up: "And INFY?" | 1, desktop | no | no | no | complete |
| 8 | Stock page → *Ask about RELIANCE* → "What was its last close?" | 2, phone | no | no | no | complete |
| 9 | Follow-up: "And its 52-week high?" | 2, phone | no | no | no | complete (see S21) |
| 10 | About HDFCBANK: "What was its last close?" | 2, phone | no | no | no | complete |
| 11 | "What are the risks of buying after a big delivery spike?" | 2, phone | no | no | no | complete |

**11 turns checked: 0 stored leaks, 0 repeated paragraphs, 0 live leaks.** H3 hit 1 of 13 answers last time, so a clean 11 doesn't prove the cause is gone. The code path is in place, though: `runner.py:640-642` drops the round's stored tokens on an orphan close. In these turns the reasoning never came out as plain text, so the UI's swap to `done.message.text` was never needed and could not be seen.

Answers 4 and 10 say the last close "is not available". The stock pages agree: INFY and HDFCBANK show "Not available: No close in the warehouse for this session" (`rerun2-stock-infy.png`, `rerun2-stock-hdfcbank.png`; RELIANCE has a close, `rerun2-stock-reliance.png`). That is a warehouse data gap, outside this review. The assistant handled it correctly, with no zero and no guess.

## 3. Findings still open or new

### S19 (still open, partly fixed). A zero-length "Working out the next step" row when a cold model starts with a tool call
- **What I did:** `ollama stop qwen3.8:latest`, then from *About: TCS* asked "How has it done this month?".
- **What happened:** after `Loading the model` ends at 33,901 ms, `✓ Working out the next step` appears already done in the same sample as `● Reading TCS prices, 1 month` starts. It reads as a step that took no time. The no-context cold start is now clean, because its first output is a token.
- **Cause:** `FinAiMine-AI/agent/runner.py:513-518`. While `awaiting_first_item`, a batch with a token skips the held `thinking`. A batch with any other event (here the tool start) still emits `thinking` first, in the same batch.
- **Fix:** also skip the held `thinking` when the batch holds a tool start, that is when `events` contains anything that opens a new row. Emit it only for a bare tool-call chunk with no events yet, where it then gets a real duration. A cheaper fallback in the UI (`stepRows.ts`): drop a phase row that is done in the same update that the next row starts.

### S21 (new, soft). The model copied a "Steps:" line into a follow-up answer
- **What I did:** on the phone (reader 2), *Ask about RELIANCE*, "What was its last close?", then "And its 52-week high?".
- **What happened:** the answer ends "…sits at 38.43% of the 52-week range. Steps: Reading RELIANCE" on screen (`rerun2-phone-reliance-followup-4-done.png`). The text is also in the stored message, so it is the model's output, not a UI fault. It happened in 1 of the 2 follow-up turns in this run.
- **Cause:** `FinAiMine-AI/agent/runner.py:218-221` adds `Steps: <labels>` to each earlier answer when it builds the history sent to the model. `prompts.py:14` and `FOLLOW_UP_REMINDER` (`runner.py:35-38`) tell the model never to write such a line, but the model sometimes still does. This code predates both fix waves; it was not triggered in the earlier runs.
- **Fix:** strip any line matching `^\s*Steps:\s.*$` from the answer deterministically, from both the streamed tokens and the stored text. Hold back a line that starts with `Steps:` until its newline or the end of the stream. Or move the step record out of the assistant message, for example into a separate system note per turn, so there is no pattern in the model's own past replies to copy. Add a runner test.

### Carried, unchanged by this wave
- **S14** Tab stops in the Chats list: deferred by decision.
- **S15** figure formatting: PARTLY, by decision. Dates held in every answer with a date (9 of 9 data answers); 4-decimal percentages remain (`14.4008%`, `−0.1658%`).
- **S17** follow-up offers: PARTLY. 10 of 11 held. The miss is the cold no-context answer: "If you'd like, I can pull the current delivery % for a specific Nifty 50 stock…". This time the model could answer, unlike the three misses last time.

Other rules in these 11 answers: no tool narration (11 of 11), no unsourced causes (11 of 11), "not available" used for missing closes (2 of 2), no ISO dates and no "null".

Soft count for the verdict: S14, S15, S17, S19, S21 = 5.

## 4. Timing (ms after send)

| Turn | First row | First token | Done |
|---|---|---|---|
| Cold, no context | 102 | 28,801 | 104,904 |
| Cold, About TCS | 101 | 36,801 | 98,011 |
| Funds starter | n/r | 12,611 | 62,701 |
| About INFY | n/r | 6,701 | 17,609 |
| About TCS 200-day | n/r | 3,108 | 18,702 |
| Stocks starter | n/r | 18,101 | 79,405 |
| And INFY? | n/r | 24,807 | 56,503 |
| Phone About RELIANCE | n/r | 3,702 | 16,108 |
| Phone 52-week high | n/r | 3,311 | 17,400 |
| Phone About HDFCBANK | n/r | 3,403 | 12,904 |
| Phone risks | n/r | 1,600 | 103,308 |

"n/r" means not repeated here; the full rows, including first row, are in `timing-rerun2.jsonl`. The largest gap between visible changes in the two cold runs was 1,108 and 1,015 ms. All 11 turns ended `done`.

## 5. Screenshots showing a username

Desktop screenshots of the signed-in app show reader 1's username in the top bar's user menu button:

`rerun2-cold-plain-1-send.png rerun2-cold-plain-2-first-step.png rerun2-cold-plain-3-first-token.png rerun2-cold-plain-4-done.png rerun2-cold-plain-5-note-15s-after-done.png rerun2-cold-stock-1-send.png rerun2-cold-stock-2-first-step.png rerun2-cold-stock-3-first-token.png rerun2-cold-stock-4-done.png rerun2-cold-stock-5-note-15s-after-done.png rerun2-funds-starter-1-send.png rerun2-funds-starter-2-first-step.png rerun2-funds-starter-3-first-token.png rerun2-funds-starter-4-done.png rerun2-funds-starter-full.png rerun2-about-infy-1-send.png rerun2-about-infy-2-first-step.png rerun2-about-infy-3-first-token.png rerun2-about-infy-4-done.png rerun2-about-tcs-200d-1-send.png rerun2-about-tcs-200d-2-first-step.png rerun2-about-tcs-200d-3-first-token.png rerun2-about-tcs-200d-4-done.png rerun2-stocks-starter-1-send.png rerun2-stocks-starter-2-first-step.png rerun2-stocks-starter-3-first-token.png rerun2-stocks-starter-4-done.png rerun2-stocks-followup-1-send.png rerun2-stocks-followup-2-first-step.png rerun2-stocks-followup-3-first-token.png rerun2-stocks-followup-4-done.png`

The phone screenshots (`rerun2-phone-*.png`, `rerun2-stock-infy.png`, `rerun2-stock-hdfcbank.png`, `rerun2-stock-reliance.png`) show only the first letter of reader 2's username.
