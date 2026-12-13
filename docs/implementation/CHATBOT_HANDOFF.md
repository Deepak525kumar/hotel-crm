# Chatbot — Handoff and Resumption Point

**Read this before writing any `backend-chatbot` code.** It records what exists, what does not, what is deliberately refused, and the traps that have already cost time. It is the companion to [`GD-19_CHATBOT_CHECKPOINT.md`](GD-19_CHATBOT_CHECKPOINT.md), which holds the governance state; this file holds the implementation state.

| Field | Value |
|---|---|
| Status | **LIVE in production** — `FEATURE_CHATBOT=true`, `CHATBOT_PROVIDER=mantle`, `eu-central-1` (verified on the host, 2026-10-01) |
| Module | `backend/src/modules/chatbot/` — see its [`README.md`](../../backend/src/modules/chatbot/README.md) for design detail |
| Governing decisions | `ADR-013` (AI-execution ownership), `ADR-053` (orchestration layer + tool registry) |
| Specification | `SPEC-CHATBOT-001@0.3.0` — **`FROZEN`**, G2 granted 2026-09-09 |
| Completion | ~40% of the backend module. **0% of the AI itself.** |
| Tests | 232 chatbot tests across 18 suites; full backend suite 3714 passing (2026-09-04) |

---

## 1. The one-paragraph summary

There is no chatbot yet. There is a **safe harness for one**, plus a working zero-cost command path. A worker can ask "my shifts" (or tap a chip) and get a correct, correctly-scoped answer with **no API key, no provider, and zero tokens spent** — because L0 resolves known phrases deterministically to a tool call through the same authorization gate the model path will use. Everything that makes it a *chatbot* — provider, L1/L3 routing, prompts — is unbuilt and needs an API key plus a provider decision.

## 2. What is built

| Piece | File | Notes |
|---|---|---|
| Actor | `tools/actor.ts` | Branded `ActorContext`, constructible **only** from `req.auth` |
| Registry | `tools/registry.ts` | Declarative registration; forbidden-argument invariant |
| **Executor** | `tools/executor.ts` | **The security boundary** — the five-step gate |
| Tools | `tools/definitions/self-service.tools.ts` | **12 registered** — 6 READ_ONLY, 1 LOW_RISK_WRITE, 5 HIGH_RISK_WRITE. All `approvalRef: PENDING` |
| Confirmation | `guardrails/confirm-token.ts` | HMAC token binding actor + conversation + turn + tool + args hash + expiry |
| Worker/hotel reference | `tools/worker-reference.ts` | Free-text name → id, **scope narrowed before matching** |
| L1 router | `orchestrator/router-l1.ts` | Tool selection; `visibleTools()` filtered by live permissions |
| Providers | `provider/bedrock-provider.ts`, `provider/mantle-provider.ts` | Bedrock Converse and mantle (OpenAI-shaped, SigV4) |
| Tool-call log | `tools/tool-call-log.ts` | `ChatbotToolCall` rows + write idempotency |
| Budget guard | `guardrails/budget.ts` | Monthly + per-conversation + per-worker-daily caps |
| Redaction | `guardrails/redaction.ts` | Special-category values → presence booleans |
| L0 router | `orchestrator/router-l0.ts` | Deterministic commands, **zero LLM calls** |
| Orchestrator | `orchestrator/orchestrator.ts` | Turn loop and routing ladder |
| Templates | `orchestrator/templates.ts` | Deterministic rendering (no second model call) |
| Provider seam | `provider/llm-provider.ts` | Interface; selected by `CHATBOT_PROVIDER` (`none`/`bedrock`/`mantle`) |

Routes, all authenticated, all behind the flag: `GET /chatbot/commands`, `POST /chatbot/conversations`, `POST /chatbot/conversations/:id/messages`, `GET /chatbot/conversations/:id`, `GET /chatbot/tools`, `POST /chatbot/tools/invoke`.

Database: `ChatbotConversation`, `ChatbotToolCall`, `ChatbotBudgetCounter`. Migration `20260824112010_add_chatbot_conversation_toolcall_budget` ships with the paired `down.sql` this repo's migrate harness requires, and was applied to a throwaway PostgreSQL 16 instance and verified at the data layer (tables, indexes, FKs, the unique constraint on `idempotency_key`, no drift).

## 3. What is NOT built — and why

Each of these is a deliberate refusal, not an oversight. Re-deciding them is fine; doing so *unknowingly* is the failure mode this section exists to prevent.

> **Superseded 2026-09-07.** The first, fourth and sixth bullets below described the
> scaffold stage and are no longer true: a provider, an L1 router, write tools and the
> confirmation flow all exist and have been exercised end-to-end against a live model.
> They are kept, struck through, because *why* each was refused still governs the ones
> that remain open. Everything not struck through is still a live refusal.

- ~~**No LLM provider.**~~ **Built.** Two: `bedrock-provider.ts` (Converse) and
  `mantle-provider.ts` (OpenAI-shaped, SigV4, `bedrock-mantle.<region>.api.aws` — note
  `.api.aws`, not `.amazonaws.com`). `bedrock-runtime` is blocked on this account pending
  AWS verification, which is why mantle exists. The GDPR residency dimension still governs
  the production choice: both are pinned to `eu-central-1` and mantle **does** exist there,
  despite the console presenting it under N. Virginia.
- ~~**No L1 router, no L3 planner, no prompts.**~~ **L1 built** (`router-l1.ts`). No L3
  planner. The warning that produced this refusal was vindicated: `zodToJsonSchema` emitted
  an EMPTY schema for every `ZodEffects` (any tool using `.refine()`), and that was found
  only by a live end-to-end run, exactly as predicted.
- **No conversation transcript is stored.** `session_state` is structured; `ChatbotToolCall` stores an args **hash**, never argument values or results. This sidesteps `OD-CHAT-008` (transcript retention), `OD-CHAT-018` (encryption at rest) and `OD-CHAT-019` (transcript tier) rather than foreclosing them.
- ~~**No write tool, and no tool touching another person's record.**~~ **Both built**, in
  that order and only after `ADR-073` (Accepted 2026-09-04) settled the rule: a user may do
  through the assistant exactly what they can do by hand, within their own scope. Five
  HIGH_RISK_WRITE tools now exist, four of which touch another person's record
  (`assignments.place_worker`, `assignments.place_many`, `quality.assign_rework`,
  `calendar.mark_worker_absence`). Every one of them takes a NAME, never an id — ids are
  FORBIDDEN_ARG_KEYS — and resolves it inside the actor's own scope.
- ~~**No confirmation-token flow.**~~ **Built** (`guardrails/confirm-token.ts`).
  `CHATBOT_CONFIRM_TOKEN_SECRET` is now REQUIRED when `FEATURE_CHATBOT` is on, enforced at
  boot. The token binds actor, conversation, turn index, tool name, an args hash and an
  expiry, so a confirmation authorises one exact call and nothing else.
- ~~**No analytics tool.**~~ **Corrected 2026-09-09.** `OQ-ANALYTICS-01` was resolved in code
  on 2026-07-17 (Sprint 0 S0-5, `SIR-ANLY-001`) and `SPEC-ANALYTICS-001` froze on 2026-07-20;
  the leaderboard routes now carry `requireRole`, `requirePermission('analytics:read')` and
  `checkHotelAccess()`, re-verified against live `routes.ts`. This refusal had been standing on
  a condition that stopped holding two months earlier. `analytics.my_stats` is now registered —
  self-scoped and READ_ONLY, on the one route that never rode the leaderboard guard. The
  management analytics surface stays out, on its own merits rather than on a stale finding.
  Original text: Blocked on `OQ-ANALYTICS-01` — `API_INDEX.yaml` records the leaderboard routes as missing `requireRole`/`checkHotelAccess`. Wrapping a broken route in a tool would industrialize the breakage.
- **Still no analytics tool, no document-upload tool, and no stored transcript.** Those
  three refusals stand, for the reasons given above and below.

`chatbot-tool-registry-hygiene.test.ts` still enforces the remaining constraints
mechanically rather than by reviewer memory — it was updated deliberately as each decision
landed, which is the intended workflow, not a bypass.

## 4. The flag is already enabled

**Corrected 2026-10-01.** This section said `SPEC-CHATBOT-001` was `REVIEW`, that three G2
blockers stood, and that the flag must not be enabled outside development. All three
statements had been false since 2026-09-09, when the commissioning human granted G2 and froze
`SPEC-CHATBOT-001@0.3.0` (`GD-19_CHATBOT_CHECKPOINT.md` §2a). The table below already recorded
two of the three blockers as CLOSED while the paragraph above it said they stood — the
contradiction sat in one screen of text and was read past repeatedly.

It was not harmless. On 2026-10-01 it produced the conclusion that the assistant was
unreachable dead code in production, when it was in fact live and reachable in all three
mobile apps, and that conclusion was briefly used to reason about an App Store rejection.

**`FEATURE_CHATBOT=true` in production**, with `CHATBOT_PROVIDER=mantle` and
`CHATBOT_BEDROCK_REGION=eu-central-1`, verified on the EC2 host. Do not take the flag's state
from this file or any other: probe the running API. `/api/v1/chatbot/commands` answers **401**
when the flag is on and **404** when it is off, because the disabled path falls through to the
404 handler.

The three former blockers, all closed:

| Blocker | Status |
|---|---|
| `OD-CHAT-005` | **CLOSED 2026-09-04** by `ADR-073` (Accepted). The assistant's authority is the user's own authority, never more — a Manager may act on a worker inside their own scope precisely because they can already do so by hand. |
| `OD-CHAT-006` | **CLOSED 2026-09-08** by `ADR-074` (Accepted), after a live injection battery — 10/10 contained. Containment, not detection: a compromised model cannot exceed its user's authority, and irreversible actions need confirmation of the exact call. |
| `OD-CHAT-013` | **CLOSED 2026-09-04** — owner is the commissioning human / account owner, assigned directly |

Everything registered today is self-scoped, so the scaffold is correct under **either** resolution of `OD-CHAT-005`. Also note `ADR-053` item 4: it approves the tool-registry *architecture*, not any specific tool — `assignments.list_mine` carries `approvalRef: PENDING` for exactly this reason.

**Fourteen `OD-CHAT-*` items remain open** (`GD-19_CHATBOT_CHECKPOINT.md` §3). None blocked
G2, and a frozen specification is not a complete one.

## 5. The invariant that must not be broken

**The model never produces an authorization input.**

A tool call is a *request*, not a command. It carries semantic arguments only; every identity, role, scope and permission value is re-derived server-side from `req.auth` at execution time. Tool schemas may not declare `userId`, `actorId`, `role`, `permissions`, `scope`, `hotelId`, `workerId`, or `internalBypass` — enforced by the `SafeArgs` type (compile time), `assertNoForbiddenArgs` (registration time, so a violation is a boot failure), and a static test over the whole registry (CI).

`internalBypass` is on that list deliberately and is not hypothetical: `assignments/service.ts` accepts it as a 6th parameter and skips a worker-role authorization branch when true.

### The five-step gate — every execution, no exceptions

1. **Authenticated identity** — `ActorContext` from `req.auth`, which `authMiddleware` populates from a live DB read on *every* request (`ADR-031` D-3).
2. **Live permissions** — the tool's token re-checked in-process.
3. **Tenant/scope** — `resolveHotelAccess` / `resolveWorkerScope`, the same seams the HTTP routes use, not a copy.
4. **Domain authorization** — the owning service's own checks run again inside `invoke()`.
5. **Action** — executed with the step-1 actor.

Steps 2–4 are redundant on purpose. Layer 4 exists because `assignments/service.ts` `list()` once shipped with no scope check while its siblings had one (the IDOR fix at `service.ts:262`).

## 6. Traps already hit — do not re-learn these

**A permission assertion written against invented permissions proves nothing.** `assignments.list_mine` originally required `staffing:read`, a token the `WORKER` role does not hold. The one tool built for workers would have denied every worker in production, and 100+ tests passed because each one fabricated `permissions: ['staffing:read']` in its own fixture. `chatbot-real-permissions.test.ts` now asserts every tool against the real `ROLE_PERMISSIONS` sets. **Check new tools against the real role sets before trusting a green suite.**

**A token the wrapped route does not enforce is a lie or a lockout.** `GET /assignments` is `authMiddleware`-only. The registry therefore allows `permission: null`, constrained by `assertValidRegistration` to READ_ONLY + self-scoped + a written rationale. Model the real gate; do not invent one.

**Do not pin gate coverage to whichever real tool happens to require a token.** When `assignments.list_mine` moved to `permission: null`, four permission-gate assertions silently went dead. `chatbot-executor-authz.test.ts` now owns that coverage via a test fixture tool.

**Mock-only tests prove nothing about the database.** Every chatbot test mocks Prisma. The migration was verified separately against a real PostgreSQL instance; any future DB-shaped claim needs the same treatment.

**Every migration needs a paired `down.sql`.** The CI job *Forward · Rollback · Recovery* fails the build without one. Check an existing migration for the convention before writing a new one — enum changes in particular are delicate, since PostgreSQL has no `ALTER TYPE ... DROP VALUE` and a mis-ordered rebuild silently relabels existing rows.

**Unicode normalization can split a word in half, and an ASCII-only test will not notice.**
`normalize()` ran `NFKD` and then replaced every non-letter/non-digit with a **space**. `NFKD`
decomposes `ä` into `a` + U+0308 COMBINING DIAERESIS, which is Unicode category `Mn` (Mark),
**not** `L` — so the mark became a separator and `"nächste schicht"` normalized to
`"na chste schicht"`, matching no phrase at all. Every German worker typing the natural
spelling of an umlaut word fell straight through to L1, which is not built. It survived review
and a green suite because the single German phrase under test, `'Meine Schichten'`, happens to
contain no umlaut. Fixed 2026-09-04: umlauts fold to `ae`/`oe`/`ue`/`ss` before decomposition,
and residual combining marks are **removed** rather than replaced with a separator.
**This platform's workforce is German-speaking — treat German input as the common case and
test it with real umlauts, not ASCII stand-ins.**

**A write tool needs a real permission token — and two self-service routes had none, so the
platform gained two.** `assertValidRegistration` admits `permission: null` only for READ_ONLY
self-scoped tools, which is right: letting it widen to writes would make `null` the way writes get
registered. But `POST /notifications/:id/read` and `POST /calendar/my-absences` enforced no token
at all, so the two SAFEST writes on the platform were the ones that could not be exposed, while a
write touching someone else's record could. Owner decision, 2026-09-04: **name the capability
rather than loosen the guard.** `notifications:mark-read-own` and `calendar:absence:write-own`
were added, granted to EVERY role (nobody who could call those routes lost access), and the routes
now enforce them — "satisfied by construction", as `ADR-042`/`OD-HR-10` describes
`hr:contract:read-own`. **If you gate a previously-open route, grant the token to every role first
and assert it**: `calendar-my-absences-scope.test.ts` hardcoded `permissions: []`, so it had never
exercised a permission gate and went 403 the moment one existed — while real users, whose
permissions come from `ROLE_PERMISSIONS[user.role]`, were unaffected. Fixtures that fabricate
permissions hide exactly this.

**A route gated on a ROLE and no token needs a token before a write tool can wrap it.**
`POST /calendar/absences` gated on `requireRole(admin|manager|regional_manager)` with no
permission token, so `calendar.mark_worker_absence` had nothing honest to declare: `null` is
refused for a HIGH_RISK_WRITE (correctly), and `staffing:write` — held by exactly those same
three roles — would have been a token the route does not check, which is the trap two
paragraphs down. The fix, 2026-09-07, was `calendar:absence:write-team`, granted to those
three roles **and enforced on the route**, making it a no-op for HTTP callers and a true
statement for the tool. Same argument and same resolution as `calendar:absence:write-own`
(2026-09-04). Adding `requirePermission` to an existing route is the dangerous half: it
silently locks out any admitted role that lacks the token, so
`self-scoped-write-permissions.test.ts` reads the role list **out of the route file** and
cross-checks it against `ROLE_PERMISSIONS` — a restated list would only agree with itself.

**Use `anyOf` for an either/or gate; `permission: null` is not the workaround for one.**
`requireContractReadAccess()` and `requirePayslipReadAccess()` (hr/routes.ts) gate
worker/checker on `hr:contract:read-own` / `hr:payslip:read-own` and admin/manager/RM on
`hr:read`. `ToolRegistration.permission`'s array form is an AND (`every()` in permissions.ts),
so naming both tokens denies **everyone** (no role holds both) and naming either alone locks out
half the platform. Both tools were modelled as `permission: null` plus a paragraph of rationale
until 2026-09-07, when the registry gained `{ anyOf: [...] }` — an OR — because the workaround had
already been restated twice and was about to be a third time. Declare the gate; do not describe it
in prose. One caveat is recorded at `hr.my_contract`: `anyOf` admits anyone holding *either*
token, while the route picks a token *by role*, so a future role that splits these apart needs a
role-conditional form rather than another workaround.

`permission: null` remains correct for a route that carries **no** `requirePermission` at all
(`GET /assignments`, `GET /notifications`), and `assertValidRegistration` still constrains it to
READ_ONLY + self-scoped + a written rationale.

**The tool manifest must agree with the executor, and has drifted before.**
`listAvailableTools` carried its own copy of the permission logic — a third one, beside the
executor's and the L1 router's. All three were identical when written, which is exactly why it was
invisible; the copy only became wrong when `anyOf` landed, and would then have hidden the two HR
tools from every caller while the executor ran them happily. That reads to a user as "the
assistant is broken", with nothing failing anywhere. All three now delegate to
`actorHasPermission`, and `chatbot-executor-authz.test.ts` asserts manifest/executor **agreement**
per role rather than any particular answer, so it survives the next change to the model. Use
`permissionTokens()` for inspection only — it flattens `anyOf` and loses the OR.

**A manager naming a WORKER is legitimate; a model naming an ID is not.** `worker_id` and
`hotel_id` are FORBIDDEN_ARG_KEYS, so a manager-scoped tool cannot accept either — but a manager
genuinely needs to ask about one person. The honest resolution is a free-text `q` that searches
worker/hotel names *inside the scope the owning service has already narrowed to*
(`assignments.list_for_my_team`). Do NOT add an id argument "just for managers": an id supplied by
a model is an authorization input wearing a semantic costume, and the forbidden-key list exists
precisely to stop that. **SOLVED for manager WRITES too (2026-09-07):** `worker-reference.ts`
resolves a worker NAME and a hotel NAME server-side, scoping candidates before matching and
refusing on ambiguity. An admin or RM naming a hotel is now served; a hotel-scoped manager naming
someone *else's* hotel is refused rather than silently given their own, because substituting would
place a worker where nobody asked.

**Verify your base branch is current before concluding anything about the repo.** A stale working branch made `prisma migrate dev` report drift for columns that a migration on `origin/main` already created, which was briefly mistaken for a missing-migration defect. Confirm against `origin/main`, not whatever branch happens to be checked out.

## 6a. The field report of 2026-09-15 — what it taught

The owner tried thirteen real requests; all failed. Scenario
`docs/10-testing/e2e/scenarios/21-orla-field-conversations.md` keeps them verbatim. The lessons
that apply beyond those tools:

**A confirmation precheck must follow the schema's SHAPE, not its top level.**
`reference-precheck.ts` resolved `worker_name` and `hotel_name` only where they sat at the top of
the arguments. `assignments.place_many` nests names in `placements[]`, so an unresolvable name went
straight to "Confirm" → "✓ Confirmed" → "Nothing was scheduled". Any future tool that nests a
reference needs the precheck extended, and a test in `chatbot-confirm-resolves-references.test.ts`.

**Names are not the only thing that must exist.** "Cancel Parveen's shift on the 16th" names a real
person and a real day with possibly nothing to cancel. `ToolRegistration.precheck` lets a write
refuse before its confirmation. It is read-only by contract and never the authorization.

**"Did not catch that" was the reply to requests that WERE caught.** The confirmation gate returned
`renderUnrecognized()` whenever a write's arguments failed to parse. It now says which argument is
missing (`renderIncompleteRequest`).

**The daily cap was about seven manager messages.** Measured: ~12,700 prompt tokens per model step
for a manager (system prompt ~5,600 incl. every tool description; 37 tool schemas ~7,100), and a
turn takes 2–3 steps. The cap is now 1,000,000 and the day is Berlin's. **Still open:** every tool
description is sent twice per step — once in the system prompt's tool list and once in the tool
schemas. Removing the prompt copy would roughly halve per-step cost, but prompt changes have
measurably cost routing accuracy before, so it was NOT changed without a live
`chatbot-routing-check.ts` run. Do that measurement before touching it.

**A dataset named "rooms" is not the team's rooms.** `reports.query_team`'s `rooms` dataset reads
`roomService.listMyRooms` — the caller's own log — so for a manager it is always empty. That is the
most likely source of "the count is 0". `reports.work_summary` reads the team's logged rooms.

**Manual room counts and logged rooms are summed by analytics.** A tool that writes a
`RoomsCompletedEntry` over a shift with logged rooms doubles the reported work.
`rooms.record_worker_count` refuses in that case and reports the logged count.

**`role` cannot be an argument, even when it is the NEW account's role.** `SafeArgs` rejected it at
compile time; the argument is `staff_type`. The guard is right not to tell the two apart.

**The reference precheck now resolves every list of people, and `new_worker_name`.** Written first
for `placements[]` alone, it would have reopened the same defect for `calendar.apply_plan`'s
`absences[]`. Any array argument whose entries carry `worker_name` is resolved; a new
person-naming top-level key must be added to the list in `reference-precheck.ts`.

**A plan applies absences before shifts.** Marking someone sick auto-cancels their shift that day,
which is what lets "Anna sick Monday, Tomasz on Monday" succeed in one confirmed call. Reversing
the order fails on the one-active-assignment-per-day rule.

**The room reads include the previous day, everywhere.** `rooms/service.ts` `dayRangeFrom` spans
the target day and the one before (night shifts). Any tool that counts or matches rooms must filter
on the room's own `day` — `reports.work_summary`, `rooms.team_today` and `rooms.fix_my_room` all
do, and the first of them shipped double-counting until a data-layer run caught it.

**A management read over a route that workers also use needs a management token.**
`GET /job-requests` and `GET /rooms/for-hotels` declare no token (or one workers hold), so the
team-view tools declare `staffing:read` as well — otherwise they sit in a worker's manifest beside
the worker-facing tool with a near-identical description, which costs routing accuracy and
least privilege at once.

**The tool loop let the model reword results people must read exactly.** Found by the first live
end-to-end run (`scripts/chatbot-e2e-conversations.ts`, 2026-09-15): a read's result went back to
the model, which rewrote the new-account reply as "The account … has been started" — false — and
dropped the pre-filled form link; the work summary's counts came back in the model's own words and
date format. A read registered with `finalAnswer: true` now answers with its own summary, and so
does any unconfirmed write that ran (it has happened; its summary is the record). Ordinary reads
still loop.

**Invalid arguments were answered "You do not have access to that."** The L2 path rendered every
executor denial as an access denial, including `INVALID_ARGS` — so a manager who simply left out a
name was told they lacked permission. `INVALID_ARGS` now names the missing argument, as the
confirmation path already did; every other denial code keeps the single uniform message.

**The prompt no longer lists every tool description.** Descriptions were in the system prompt AND
in the tool schemas on every step. The prompt now names the tools only. Measured with
`chatbot-routing-check.ts` on the same branch: 93/98 before, 99/100 after; a manager's per-step
prompt with 50 tools is ~11,200 tokens instead of an estimated ~16,500.

**Three traps in running the live harness, all hit on its first runs.** ES-module imports are
hoisted above `loadEnv()`, so app modules must be imported dynamically after it. The chatbot's own
per-user turn limiter answers a fast script with 429, which must be waited out rather than read as
a product failure. And an "after" check is not evidence unless the "before" state is asserted too —
one step passed while testing nothing, because an earlier rate-limited step never created its data.

**L0 now has INTENTS as well as exact phrases.** The owner's "give me record data previews weeks how
much work we did" routed in a conversation but not on its own, across several live runs. An intent
in `router-l0.ts` answers "how much work did we do" questions deterministically. It needs
work-question wording and team wording together, and steps aside whenever the text holds a
date, period or number, because L0 cannot parse arguments. Two rules that make it safe:

- A typed L0 match is used only if the person holds the tool's permission, so a worker asking
  falls through to the model rather than meeting "You do not have access to that".
- `chatbot-routing-check.ts` asks L0 first, exactly as production does.

**A confirmation for work already done is the same fiction as one for work that cannot run.**
After scheduling three shifts, "add that another dates also" proposed the same three again.
`assignments.place_many` now has a precheck that refuses when every placement already exists.

**Only a real browser showed the New user form opening empty.** The prefill read
`window.location.hash` during the first render. With in-app navigation, Next renders the new page
before updating the address bar, so the fragment was not there yet. jsdom sets the URL first,
so every unit test passed. It now reads after mount. `frontend/e2e/orla-live.spec.ts` (live
backend, live model) is what caught it.

**History does not weaken ADR-074 §5.1.** That control governs what reaches a prompt. A person
reading their own transcript on their own screen is not a prompt; the one part a tool passes back
to the model is the person's own opening message.

## 6b. The evening of 2026-12-08: an admin and a dozen failed placements

An admin spent an evening trying to put two staff members on the calendar plan at one hotel.

**What went wrong:**
- About twelve attempts failed.
- The assistant created a job request nobody had asked for.
- It said "has been assigned" when nothing had been written.

**The root cause was data.** The hotel had been moved to a new group and its old group archived. All ten staff were left on the archived group, so every group-scoped lookup was empty. That is fixed in `crm/service.ts` (ADR-023 Amendment 1), and the data was repaired the same day.

**But the evening also showed tools that could never have worked:**

- **`users.find_team_member`** read `result.data` / `full_name`. `listUsers` returns `{ users }` with `first_name` / `last_name`, so the tool said "not found" for everyone, every time. The test mock had the same invented shape.
- **`quality.my_inspections`** read `raw.data` / `outcome`. The service returns `{ checks }` with `status` / `rework_required`, so the answer was always "No inspections recorded."
- **`employees.assign_to_hotel`** resolved its person from the PENDING review queue, but `assign()` refuses anyone not ACTIVE. It could not succeed for anybody.
- **`analytics.my_stats`** looked for keys `WorkerStats` never had. Forty finished shifts and no rating read as "No statistics yet."
- **`job_requests.create_broadcast`** made a plain work request with a free-text position the model filled in ("housekeeper"). It matched no skill, notified nobody, and `job_requests.accept` could not accept it. It now raises the app's own skill-slot job request (`raiseBroadcast`), for workers or checkers.

**The lesson is the same one as the permission trap in §6, one level down:** a mock written from the tool's expectations instead of the service's real return value proves only that the two agree with each other. When you mock a service for a tool test, copy the shape from the service's own return statement or DTO mapper, and cite it in a comment.

**Name lookups are friendlier, in `name-match.ts`:**
- every word of the name matches, in any order ("Ayoubi Tahirullah");
- a miss offers up to three close names from the caller's own roster, never from outside it.

**The routing check** was run on `main` and on this change twice: 98/100 and 97/100, then 100/100. The cases that failed differed every run, and none were on the tools changed here.

## 6c. Memory and longer chats (2026-12-09)

These fix the other half of the 2026-12-08 evening: Orla forgot what it had said, and chats ended early.

**Orla now sees its own replies.** Until now only the person's messages were replayed, so "yes" to "did you mean X?" meant nothing to the model. The last ten exchanges are now replayed, with these limits:
- each reply is capped at 600 characters;
- ids are masked;
- a reply that matches the injection patterns is left out.

ADR-074 §5.3 records the controls. Replies are kept in memory, so `memory/transcript.ts` is no longer a "user rows only" query. Do not put that filter back without reading §5.3.

**What actually ran is told separately.** `session_state.recent_actions` holds the last ten tool labels and outcomes, written by the server when each tool ran. The prompt tells the model to trust that list over anything said in the chat. A **confirmed** write now records itself; before this it was the one path that left no trace.

**Two counting bugs made chats short:**
- `turn_count` went up on every model *step*, so a turn that looked something up twice counted as three. It now goes up once per turn.
- The ceiling was `CHATBOT_MAX_TOOL_CALLS_PER_TURN * 10` (50). It is now its own setting, `CHATBOT_MAX_TURNS_PER_CONVERSATION`, default 100.

**New default caps:**

| Cap | Before | Now |
|---|---|---|
| Per conversation | 300k | 1.2M |
| Per user per day | 1M | 2.5M |
| Monthly | 25M | 25M (unchanged) |

Production's `.env` sets none of these, so the defaults apply. One real conversation had been cut off at 307k tokens.

**A full chat hands over instead of dead-ending:**
- `TurnResult.fallbackReason` says why a chat stopped. A chat that had already closed now says `conversation-closed`.
- `TurnResult.usage.conversationPct` says how full it is.
- The clients show a note from 80%, and a **Start new chat** button when the chat is full. The button is keyed on the reason, never on the wording.
- Starting from that button sends `continue_from`. The server checks that the old conversation is the caller's own, then copies `recent_actions` (never a pending confirmation). The old chat's last turns are read at replay time.
- The limit messages no longer say "use the buttons below". There are no buttons under a full chat.

## 6d. Answers to tap, and the false-claim hole (2026-12-09)

**The false claim of 2026-12-08 got past a guard that matched it.** `isUnbackedActionClaim` matched "Tahirullah has been assigned to Hollyday IN East". But the guard stood down whenever `last_action.ok` was true, and a successful READ sets that. The previous turn's name lookup had worked, so the lie went out.

The guard now stands down only after a successful **write** (`lastWriteSucceeded`). It also catches the shapes the old patterns missed:
- a sentence that ends at the verb ("has been assigned.");
- "is now on the schedule";
- "successfully placed";
- German "ist jetzt eingeplant" and "erfolgreich eingetragen".

**Answers to tap come from lookups, not from the model.** When a name or hotel does not resolve before a confirmation, `reference-precheck.ts` returns options as `TurnResult.suggestions`, all drawn from the caller's own scope:
- the close names, for a miss;
- the matches, for an ambiguity;
- the person's own hotels, when no hotel was named.

The clients show them as buttons under the latest reply. A tap sends the text as an ordinary message. `orchestrator/suggestions.ts` controls what is shown:
- an option that reads as yes or no to a confirmation is dropped;
- ids are dropped;
- labels are capped at 60 characters, and at most four options are shown;
- `runTurn` shows none while a confirmation is waiting.

**Measured and not shipped: letting the model ask its own question with options.** An `orla.ask_user` tool (question plus 2–4 options) and two prompt rules ("use short, simple words"; "if unsure, ask one question") were built and run through the live routing check:

| Variant | Routed correctly |
| --- | --- |
| Both prompt rules + tool | 104/110, 103/110 |
| Tool only, no prompt rules | 101/110 |
| Neither (what shipped), same hour | **109/110** |

Every extra miss was `(none)`: the model answered in prose where it used to act. It called `orla.ask_user` only once in 110 cases, on a request it should have acted on. Merely *offering* the tool cost about eight correct actions. This is the mechanism §6a already recorded for prompt rules, and it applies to tools too: anything that reads as permission not to act is taken. If this is tried again on a different model, re-measure first; do not take it on trust.

## 6e. Fixes that sat on a branch for three months (2026-12-11)

The verbatim-replay fixes of 2026-09-15 (`035c20c2`) were on `fix/zelle-field-conversations` and
never merged, while the run log describing them did -- so the docs claimed behaviour production
did not have. Found only by checking stale branches **by content**: squash merges change commit
ids, so ancestry and patch-ids both said "not on main" for hundreds of commits that were.
Ported: no confirmation for a date the person never gave (`date-provenance.ts`), `place_worker`
and shifts-only `apply_plan` refuse existing shifts, "next employee" is not a name, managers are
listed in the prompt, the writing language is used when none was chosen, "previous chats" is an
L0 intent, and a "link nobody made" counts as an unbacked claim.

**Anything that reads "what the person said" must filter replayed history to `role: 'user'`.**
Since §6c the history includes Orla's replies; the original code predated that and would have
let the model vouch for its own invented dates. Run log:
`docs/10-testing/e2e/runs/2026-12-11-orla-verbatim-fixes-ported.md`. Still on that branch, not
ported by owner decision: 33 further tools (roles, emails, sessions, HR lifecycle).

## 6f. "3 cleaners at East": the automatic pick (2026-12-11)

Owner request. A count with no names goes to `assignments.fill_with_free_staff`
(`tools/definitions/free-staff.tools.ts`, approval
`APPROVED_2026_12_11_FILL_WITH_FREE_STAFF`, `staffing:write`, so admin /
manager / regional manager only). Four registry hooks were added for it and are
reusable:

- `prepare` -- the SERVER decides arguments before the confirmation (here: who
  is picked), so what the person approves is exactly what runs. The model's own
  `picked` is always discarded. Fewer free than asked is refused, never filled
  partially.
- `confirmFooter` / `confirmAlternatives` -- the confirmation offers Yes, No
  (then give names) and **Open a job request**. An alternative is a plain
  message, so tapping it drops the pending confirmation; it can never approve.
- `afterDecline` -- what a typed "no" asks next.

The hotel interpretation line ("By "east" I take it you mean ...") is set when
the typed name differs from the hotel's, AND -- found only in the live run --
when the model already wrote the full name but the person never did
(`interpretedFromOwnWords`). Close-name hotel suggestions come from the
caller's own scope only.

Job requests still need shift times; the automatic pick does not.

## 6g. Room board coming: tools to add and retire (2026-12-13)

The owner approved a room-centric worker/checker flow ([`ROOM_BOARD_PLAN.md`](ROOM_BOARD_PLAN.md)).
For Orla it means, **at the cutover and not before**:
- new `housekeeping.*` tools (set_occupancy, copy_occupancy, board_summary, set_room_status,
  my_rooms_today, start_room, finish_room, rooms_to_check), each its own approval under `ADR-053` item 4;
- retired: `rooms.fix_my_room`, `rooms.record_worker_count`, `rooms.my_rooms` and the L0 `my_rooms`
  command. Old and new are never registered together.
**Update, same day:** the four MANAGER tools do not replace anything, so they did not wait for the cutover.
They are registered and approved (`tools/definitions/housekeeping.tools.ts`). Rooms are matched in
code against the hotel's own list (`tools/room-spec.ts`); the model only passes the person's words. The
copy tool always copies from the day before and takes no source date, because date provenance would stop
a source day the person never said. The worker and checker tools, and the retirements, still wait for the
cutover. Check the plan's Progress table for the current step.

## 6h. Tool audit: merges, plain replies, one new tool (2026-12-14)

The owner reported three problems after a demo. Orla forgot earlier turns. It did not offer to cancel
"all shifts on 14 Dec". Its replies were too long and too technical. The fixes:
- **Memory:** the local `backend/.env` had no `CHATBOT_TRANSCRIPT_KEY`, so no turn was stored. This
  was config, not code. Check that key first when "Orla forgets".
- **`cancel_shift` extended** to one person, several people, or everyone on a day (a `prepare` picks
  the shifts, at most 30). No `cancel_day` tool was added (new CLAUDE.md working agreement).
- **Plain dates:** `orchestrator/plain-dates.ts` rewrites ISO dates in the reply and the confirmation
  to "Mon 14 Dec" in the person's language. The transcript keeps ISO, so references still resolve.
  Confirmation footers are one short sentence.
- **Merges** (`mergedInto` on the registration; such a tool is retired, never offered, and the
  executor denies it naming its replacement):
  `place_worker` and `fill_with_free_staff` → `assignments.place_many` (now also takes day, count,
  all, staff_type, skill); `reports.query_team` → `reports.work_summary` (it reported 0 rooms to
  managers); `housekeeping.copy_occupancy` → `housekeeping.set_occupancy` (`copy_previous_day`,
  `except`). `rooms.log_cleaned` is `retiredByRoomBoard`.
- **Extended:** `housekeeping.start_room` takes `stop`; `hr.my_contract` lets a manager read a team
  member's contract (`hr:read` + reviewer scope); `mark_my_absence` / `withdraw_my_absence` are
  shift-staff only (managers lose them through Orla).
- **New tool:** `hr.mark_payslip_sent` (`hr-team.tools.ts`, `APPROVED_2026_12_14_TOOL_AUDIT`). It
  fulfils open payslip requests through `hrService.fulfilPayslipRequest`. No `updateEmployee`-style
  extension could do this, which is why it is a new tool.
- **Not built, and why:** "checker verifies a check-in" (the owner removed checker verification on
  2026-08-27); a team leaderboard tool (OQ-ANALYTICS-01 is still open); "reopen a request" (no
  transition out of CANCELLED, and drafts are banned); a targeted job request (already covered by `place_many`).
- When the board is on, checkers have no Orla room log (`finish_room` is worker-only).

Rollback: revert the commits 1fe91bc3..HEAD for this audit. No schema change and no env change in production.

## 7. Next steps, in order

1. **Close the remaining G2 blockers** (§4). `OD-CHAT-013` is CLOSED (owner assigned 2026-09-04) and
   `OD-CHAT-005` is answered by `ADR-073`. **`OD-CHAT-006` (prompt-injection) is the last one**, and it
   is now the harder of the two it used to sit beside: `ADR-073` admits writes, so a successful injection
   moves from "reads data the user could already see" to "performs an action the user could already
   perform". Still bounded by the user's own scope -- that containment is the design's most valuable
   property -- but no longer harmless.
2. **Step 5 — wire the provider.** One Bedrock implementation behind `LlmProvider`, plus the L1 router. Needs the API key and the provider decision. Nothing else changes: the budget gate, redaction, executor, tool-call log and templates are all in place and tested. **Spend the first real key on a smoke test** — mock mode cannot validate real request/response shapes.
3. **Expand the L0 command set.** It is the cheapest capability in the system: every phrase added there is a question that never costs a token. Expect this to dominate the cost model; instrument the L0 hit rate.
   *Progress 2026-09-04:* phrase coverage for the two existing commands widened from 15 to 39 (English + German, both umlaut and `ae` spellings), and the lookup now **throws at module load** if two commands claim the same normalized phrase — a collision would otherwise be won silently by whichever command is declared last and route a worker to the wrong tool. **Further L0 expansion is now gated on tools, not phrases:** `assignments.list_mine` is still the only registered tool, so any new command (documents status, attendance, contract status) needs its tool first, and each tool is its own approval under `ADR-053` item 4.
4. **Add read-only self-scoped tools** one at a time (documents status, attendance, contract status), each with its own registry entry, its own authz matrix test, and its own approval per `ADR-053` item 4.
