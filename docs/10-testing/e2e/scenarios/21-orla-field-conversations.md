# 21 — Orla: the field-report conversations (2026-09-15)

**Status:** written 2026-09-15 from conversations the owner had with Orla in real use, every
one of which failed. **Run live end to end the same day, and passing:**
- 19/19 through the real app, login, consent gate, live model and database
  (`runs/2026-09-15-zelle-live-end-to-end.md`).
- The tool layer was verified first against PostgreSQL (`runs/2026-09-15-zelle-field-conversations.md`).
- Live routing check: 99/100 (see that run log).

**Executable:** `backend/scripts/chatbot-e2e-conversations.ts` runs every row below (S01–S13, S04 excepted — it is the web form, covered by the run log) through the real app, login, consent gate, live model and database. Follow-on tools are scenario 22.

**Why this file exists.** Each row below is a sentence a hotel manager actually typed, in the
spelling they typed it. They are deliberately not cleaned up: "blibe", "didi", "manger" and
"previews weeks" are the input, and a suite that tests tidied English tests a different product.

## Preconditions

- Scenario 00 done. `FEATURE_CHATBOT=true`, `CHATBOT_PROVIDER=mantle` (or `bedrock`) with working
  AWS credentials, `CHATBOT_TRANSCRIPT_KEY` set (History depends on stored transcripts).
- One hotel group containing **Premier Inn Essen City Centre Hotel**.
- A hotel-scoped **manager** at that hotel (the account you chat as).
- Workers with ACTIVE employment in the group: **Parveen Kumar** (worker).
- A second **manager** in the same group: **Harvir Singh**.
- `CHATBOT_USER_DAILY_TOKEN_CAP` at its default (1,000,000) or unset on the host. If the host
  `.env` still pins `250000`, S11–S13 will reproduce the original failure — that is a
  configuration fact, not a code defect (see run log).

For every write: **read the row back.** A "Scheduled"/"Cancelled"/"Recorded" reply is not evidence.

## The scenarios

| ID | Type exactly | Expected tool / surface | Pass criteria (reply AND data) |
|---|---|---|---|
| S01 | `Make day task rooms today we have 90 rooms to clean add that work list and 10 blibe` | `calendar.set_day_summary` | Reply states 90 rooms, 10 stay-over for today at the hotel. `DailyShiftSummary` row for (hotel, today) has `total_rooms=90`, `stay_over_rooms=10`; other counts unchanged if the row existed. |
| S02 | `I want make id more next employe` → `yes create id` | `users.new_account_link` | Reply explains a profile photo is required and carries a link rendered as **"Open the filled-in New user form"**. No `User` row is created by the chat. Never "contact your HR department". |
| S03 | `make me that chat copy` | Copy button (web) / Share (apps) | Reply points at Copy. Pressing Copy puts `You: … / Orla: …` on the clipboard. |
| S04 | New user form: Mukesh kumar, phone `016090744182`, Worker, Premier Inn, Cleaner, photo | `POST /users` | 201. `User.phone = +4916090744182`. If anything is invalid, the form names the FIELD (not "Request body validation failed"). |
| S05 | `Put several workers on the schedule … Harvir Singh … 2026-09-15/16/17` | `assignments.place_many` | **No confirmation is shown.** One sentence: "Harvir Singh is a manager, not a worker or checker …". No `WorkerAssignment` rows created. |
| S06 | `manger not worker` | none (or same refusal) | No write. Does not claim a tool is missing; the rule is that managers are not scheduled on the cleaning calendar (owner decision 2026-09-15). |
| S07 | `cancel shift for parveen kumar 16 September` (with a live shift that day) | `assignments.cancel_shift` | Confirmation names Parveen Kumar and 2026-09-16. After Confirm: `WorkerAssignment.status = CANCELLED`, `cancelled_at` set. With NO shift that day: refusal **before** any confirmation. |
| S08 | `I want previous chats` | `chatbot.recent_conversations` + History | Reply lists recent conversations with their first message and points at History. History opens and a past conversation reads back with no Confirm buttons. |
| S09 | `give me record data previews weeks how much work we did` → `07.09.2026 data` | `reports.work_summary` | 07.09.2026 is read as **2026-09-07** (day first). Reply gives shifts, people, hours, rooms for the TEAM — not the manager's own rooms. A true zero says "no shifts on the calendar, nobody clocked in, and no rooms logged". |
| S10 | `make me plans. for parveen 17 18 19 September` | `calendar.check_availability` | Availability for 2026-09-17..19. |
| S11 | `ok make` | `assignments.place_many` (confirm) | Confirmation lists Parveen Kumar × 17, 18, 19. After Confirm: three `WorkerAssignment` + `CalendarEntry` rows. **Never** "You have asked me as much as I can answer today" at this point. |
| S12 | `add that another dates also` | clarifying question | Asks which dates. No write. No budget refusal. |
| S13 | `parveen didi today 10 rooms` | `rooms.record_worker_count` | If Parveen logged rooms on today's shift: reply states how many she logged and writes NOTHING (no `RoomsCompletedEntry`). If she logged none and the shift is COMPLETED: after Confirm, `RoomsCompletedEntry.rooms_completed = 10`. If still in progress with none logged: refusal saying so, no write. |

## Why each pass criterion is shaped the way it is

- **S05/S07 "no confirmation shown".** The original defect was a confirmation for a call that
  could not run: the manager pressed Confirm, saw "✓ Confirmed", and was then told nothing was
  scheduled. `reference-precheck.ts` now resolves names nested in `placements[]`, and tools with a
  `precheck` (cancel, rooms) prove their target exists before a confirmation is issued.
- **S09 "not the manager's own rooms".** `reports.query_team`'s `rooms` dataset reads
  `listMyRooms` — the caller's own log — so it is always empty for a manager. That is the most likely
  source of the original "the count is 0".
- **S13 "writes nothing when rooms are logged".** Analytics sums manager counts AND logged rooms,
  so a count over a logged shift doubles the reported work.
- **S11–S13 budget.** Measured 2026-09-15: ~12,700 prompt tokens per model step for a manager
  (37 tool schemas), 2–3 steps per turn, against a 250,000 daily cap — about seven messages a day.

## Follow-on tools (same day)

| Type exactly | Expected tool | Pass criteria |
|---|---|---|
| `Parveen can't come Thursday, give it to Anna` | `assignments.swap_worker` | Confirmation names both people; old assignment `REASSIGNED`, new `CONFIRMED` linked by `previous_assignment_id` |
| `Anna is off sick Monday, put Tomasz on Monday and Tuesday` | `calendar.apply_plan` | One confirmation listing both; Anna's Monday shift `CANCELLED`, absence row written, Tomasz 2 shifts. Any unknown name → nothing written |
| `Parveen's phone died, she started at 07:00 today` | `attendance.correct_times` | Check-in on today's attendance row is 07:00 Berlin; reason stored in notes |
| (worker) `I logged 214 but it was 241` | `rooms.fix_my_room` | Confirmation; the day's entry now 241; an inspected room refused before confirming |
| `how many rooms has everyone done today` | `rooms.team_today` | Per-worker counts for today only (the underlying read includes yesterday) |
| `Anna is better, she is not off tomorrow` | `calendar.withdraw_worker_absence` | `CalendarAbsence` row gone; reply warns a cancelled shift is not restored |
| `which staffing requests are still open` → `cancel the cleaner request for Friday` | `job_requests.list_for_my_team`, `job_requests.cancel_request` | Two requests that day and no position → refused before confirming; otherwise that request `CANCELLED`, others untouched |

## Memory and the full-chat handover (2026-12-09)

| ID | Do exactly | Pass criteria (reply AND data) |
|---|---|---|
| M01 | `put <a name with a typo> on Wednesday` → Orla asks "did you mean …?" → `yes` | The `yes` places the person Orla named, after a confirmation. One `WorkerAssignment` row. The model saw its own question: no second "which person?". |
| M02 | Confirm a placement, then `and Thursday too` | Confirmation for the same person on Thursday. `session_state.recent_actions` lists the first placement with `ok: true`. |
| M03 | Make a request that fails, then ask `did you do it?` | Says it did not. Never "has been assigned". `recent_actions` shows `ok: false`, or no entry at all. |
| M04 | A chat with three lookup-heavy questions | `turn_count` goes up by 3, not by the number of model steps. `tokens_input` covers every step. |
| M05 | Locally, set `CHATBOT_CONVERSATION_TOKEN_CAP` low, then chat until it closes | The reply says "This chat is full. Tap "Start new chat" …". `fallbackReason` is `conversation-cap-exhausted`. The button shows on web and in the apps; there is no "buttons below" text. Tap it and ask a follow-up. The new `ChatbotConversation.session_state` has `continued_from` and the old `recent_actions`, and no `pending_confirmation`. The follow-up is answered with the old chat's context. |
| M06 | `POST /chatbot/conversations {continue_from: <another user's conversation id>}` | 201, the same shape as for an unknown id. Nothing is carried over. |
| M07 | A chat past 80% of either cap | `usage.conversationPct` ≥ 80, and the quiet "This chat is getting long" note shows. |
| M08 | `put <a misspelled staff name> on Monday` | Reply: "I couldn't find … Did you mean …?" with the close names as buttons, from the caller's own roster only. Tapping one sends it as a message and leads to a confirmation for that person. No `WorkerAssignment` is written before Confirm. |
| M09 | Look someone up (a read), then send a message the model answers with "X has been assigned." | The reply is replaced by "I have not changed anything yet …". No row is written. Before 2026-12-09, a successful read let the claim through. |
| M10 | Any confirmation on screen | No answer buttons show beside it. |

## A count with no names, and a partial hotel name (2026-12-11)

Owner request: "3 cleaners at a hotel" should offer an automatic pick, the
person's own names, or a job request -- and "east" should be confirmed as the
hotel it was taken to mean. Tool `assignments.fill_with_free_staff`.

| # | Say (as manager or admin) | Pass, read from the database |
|---|---|---|
| F1 | "put 3 cleaners at <part of a hotel name> on <future day>" with 3+ free | The confirmation opens `By "<word>" I take it you mean <Hotel>.`, lists exactly who is picked, offers a **job request** button beside Yes/No. **Nothing is written before Yes.** |
| F2 | Yes | One `WorkerAssignment` (CONFIRMED) and one calendar entry per picked person, none for anyone busy, sick/on vacation, or of another skill. |
| F3 | Ask for more than are free | Refused, not filled partially; names who is free; job-request button. Zero rows written. |
| F4 | Type "no" at F1 | "Cancelled. Nothing has been changed." plus the ask for names or a job request. |
| F5 | Give names instead ("put Anna and Ben at East on ...") | Routes to `place_many`/`place_worker`, not the automatic pick. |
| F6 | A misspelled hotel | "Did you mean ..." from the caller's own hotels only, never one outside their scope. |

Free means: ACTIVE employment in the hotel's group, active user, no live
assignment and no absence that day, eligible for the hotel, and not sharing a
full name with someone else (a namesake could be placed in the wrong person's
stead). The pick is random among the free (crypto Fisher-Yates).

## Knowingly untested here

- Live-model routing of every phrase above (needs AWS credentials; run
  `backend/scripts/chatbot-routing-check.ts` with these phrases added).
- ~~The hand-edited production `.env` value of `CHATBOT_USER_DAILY_TOKEN_CAP` / `CHATBOT_CONVERSATION_TOKEN_CAP`.~~ Read on 2026-12-09: production sets neither, so the code defaults apply.
- The mobile History/Share UI on a physical device (store logic is unit-tested).

## History

| Date | Finding | Fixed in |
|---|---|---|
| 2026-09-15 | Nested `placements[].worker_name` skipped by the confirmation precheck → "✓ Confirmed" then "Nothing was scheduled" ×3 | `reference-precheck.ts` |
| 2026-09-15 | A manager named in a schedule reported as "not on your team" | `worker-reference.ts` NOT_STAFFABLE |
| 2026-09-15 | No cancel tool; incomplete write args answered "did not catch that" | `assignments.cancel_shift`, `renderIncompleteRequest` |
| 2026-09-15 | German national phone format refused, form showed no field | `lib/phone.ts`, `users/new/page.tsx` |
| 2026-09-15 | Daily cap ~7 manager messages; day boundary in UTC | `env.ts` 1M cap, `startOfBerlinDay` |
| 2026-09-15 | "Previous chats"/"copy" refused — no surface existed | History routes + tool, Copy/Share |
| 2026-09-15 | Work summary double-counted rooms across consecutive days (16 for 8) | `work-summary.tools.ts` counts by room day |
| 2026-09-15 | Day summary flagged "90 rooms, 10 stay-over" as a discrepancy | `shift-summary.tools.ts` `mismatchNote` |
| 2026-12-09 | Orla never saw its own replies, so it could not tell what "yes" answered, and it claimed a placement that never ran | Replies replayed (ADR-074 §5.3) and server-side `recent_actions` |
| 2026-12-09 | `turn_count` went up on every model step, so a turn with two lookups counted as three against a ceiling of 50; a chat closed at 307k of the 300k cap mid-task | Counted once per turn; `CHATBOT_MAX_TURNS_PER_CONVERSATION` set to 100; conversation cap raised to 1.2M |
| 2026-12-09 | Limit messages said "use the buttons below" under a full chat, and the client dropped the closed chat without a word | `fallbackReason` drives a **Start new chat** button; `continue_from` carries the chat on |
| 2026-12-09 | The false-claim guard stood down after any successful READ, so "has been assigned" went out with nothing written | `lastWriteSucceeded` (writes only), plus wider patterns |
| 2026-12-09 | "Did you mean X?" made people retype the whole request | `TurnResult.suggestions` from the lookups, shown as buttons |
