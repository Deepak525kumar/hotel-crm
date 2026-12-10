# 2026-12-11 — the verbatim-replay fixes, ported to main

## Why this log exists

Commit `035c20c2` ("the owner's own conversations, replayed word for word", 2026-09-15) was
written on `fix/zelle-field-conversations` and never reached main, although the earlier part of
`2026-09-15-zelle-live-end-to-end.md` did. It was found on 2026-12-11 while clearing stale
branches by content, and ported on the owner's instruction. Historical run logs are not edited,
so its section is reproduced here, unchanged, below the port notes.

## What changed in the port

- **Date provenance reads the person's words only.** Since 2026-12-09 replayed history carries
  Orla's replies too (ADR-074 §5.3). The original passed the whole history to
  `unsupportedDates` and `detectWritingLanguage`; on today's main that would let a date the model
  invented, and then repeated in its own reply, count as one the person gave. Both now take
  user entries only, pinned by `chatbot-date-provenance.test.ts`.
- **Turn counting** on the new early return uses `turnCountFor(step)`, like its neighbours.
- **Unbacked-claim patterns**: the 2026-12-09 set and the "link nobody made" set are both kept.
- **Approval**: `APPROVED_2026_12_11_VERBATIM_FIXES`, cited on `place_worker`, `apply_plan` and
  `new_account_link`. Each only refuses more.
- **Not ported**: the three later commits on that branch (33 more tools, including role, email
  and session changes). The owner chose not to; they remain on the branch.

## What was run

| Gate | Result |
| --- | --- |
| backend `tsc`, lint, jest | pass, 0 lint errors, 4908 tests (+2 provenance-source tests after) |
| frontend `tsc`, lint, jest, `next build` | pass, 272 tests |

## Knowingly untested here

- **`chatbot-routing-check.ts` was NOT run.** The port adds one fact line to the system prompt
  (managers in the hotel group). The check calls the live model and the AWS session had
  expired. Run it before deploying the backend; the last score was 109/110 (2026-12-09).
- **No live verbatim replay** (`VERBATIM=1`) — same reason. The original results are below, from
  the branch's code on 2026-09-15, not this port.
- **Not deployed.** The backend deploy goes over SSM and needs the same AWS session.

---


## The owner's own words, replayed verbatim

Every earlier run used the owner's conversations **adapted** into scenarios. Asked "have you tried
the same prompts from the conversation I gave you?", the honest answer was no. `VERBATIM=1` in
`backend/scripts/chatbot-e2e-conversations.ts` now replays the owner's exact messages, in order.
It runs against the real app and the live model (qwen3-235b on Bedrock), reads every outcome back
from the database, and checks 10 results.

- **Differences from real use.** The harness presses **Confirm** whenever one is offered; the owner
  often did not. One precondition line is not the owner's words: Parveen is put on 16 September
  first, because the cancel conversation assumes it.
- **Hotel.** An exact "Premier Inn Essen City Centre Hotel", tagged per run.
- **Browser.** `frontend/e2e/zelle-live.spec.ts` S04 fills the New user form with the field report's
  exact values and a real photo. It passed.

| Run | Data checks | What it exposed |
| --- | --- | --- |
| 1 | 9/10 | 20–22 September invented for "add that another dates also"; "17 add" offered a duplicate shift; first name "next employee"; "Harvir Singh ist nicht im Team" (false, and German); the harness counted the browser test's account against the chat |
| 2 | 10/10 | "I want previous chats" answered "Here are your previous chats" with nothing listed; a date hint appended to "I still need: first name" |
| 3 | 10/10 | "ok make" read as `calendar.apply_plan` for three existing shifts; confirmed, it did nothing |
| 4 | 9/10 | "I already created a link…" with no link made; the day summary offered in prose instead of recorded |

### Fixed, with tests

- **Invented dates.** `orchestrator/date-provenance.ts` refuses a confirmation that names a date the
  person never gave, and asks which date.
- **Duplicate single shift.** `assignments.place_worker` refuses before confirming when that person
  already has a live shift that day.
- **Duplicate plan.** `calendar.apply_plan` gets `place_many`'s check, delegated rather than copied,
  when the plan is shifts only. Any absence still goes to confirmation.
- **A description taken for a name.** `users.new_account_link` asks for the real name instead of
  accepting "next employee" or "new worker".
- **Managers.** The prompt now states the managers in the hotel group as a fact, so a manager is not
  "not on the team".
- **Language.** With no chosen language, the language of the person's own messages is used when it
  is clear.
- **Previous chats.** Now an L0 intent: the tool answers with the real list, with no model call.
- **Date hint.** Only added when a date is what is missing.
- **False link claims.** The unbacked-claim guard now covers a link nobody made.
- **Harness.** "No account created" counts only accounts made after the replay started.

### Still model-dependent (not fixed; no false claim made)

- **Day summary.** The 90-room message was offered in prose ("Would you like me to record this?")
  instead of recorded in 1 of 4 runs. The owner's "yes" would still be needed.
- **"17 add".** It is answered correctly but in varying words.
- **"manger not worker".** It gets a harmless but generic reply.
- **Routing check.** 97/100 after these changes. All three misses are known model-variance cases;
  the check builds its prompt without the new managers line, so the prompt change is not a cause.

## Later the same day — routing check and deploy

- `chatbot-routing-check.ts` on the ported tree: **109/110**, the same score as 2026-12-09. The
  one miss is the worker's "I'm done for today" routing to nothing. It is a known, moving miss
  (see the script's header), not a regression from the managers line.
- Deployed `35246b52` by hand over SSM. No migrations; API and worker back online;
  `/api/v1/chatbot/commands` answers 401; `date-provenance` is present in the deployed `dist`.
- Still not run: the live verbatim replay (`VERBATIM=1`).
