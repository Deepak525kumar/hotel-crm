# hotel-crm

A workforce CRM for hotel cleaning companies: who is scheduled where, who
actually turned up, what they cleaned, and what they get paid for it. Real
users are housekeepers on phones mid-shift, hotel managers at a front desk,
regional managers across a group, and admins.

It is in **production** at `deepcleaninghub.de`. Changes here reach people
doing a shift tomorrow morning.

## The engineering operating system comes first

`.claude/CLAUDE.md` is the bootloader — the constitution, workflows, review
gates and agent contracts. **Read it before any engineering activity.** This
file does not replace it; it carries the repository-level facts that the
bootloader keeps out of `.claude/` on purpose (see its Knowledge Separation
section).

Two mandatory entry points are declared there and are easy to miss:

- **Testing / QA anything** → read `docs/10-testing/e2e/README.md` first and
  run the numbered scenarios. Do not invent a test plan.
- **Any chatbot work at all** → read `docs/implementation/CHATBOT_HANDOFF.md`
  first, then `GD-19_CHATBOT_CHECKPOINT.md`.

## Layout

| Path | What it is |
| --- | --- |
| `backend/` | Express + TypeScript modular monolith, Prisma/Postgres. The only thing that touches the database. |
| `frontend/` | Next.js web app — admin, manager and regional-manager surfaces. |
| `mobile/` | Three Expo apps + `shared/`. See `mobile/CLAUDE.md` for what is true across all four. |
| `mobile/worker-app/` | Expo app for housekeepers. |
| `mobile/checker-app/` | Expo app for quality checkers. |
| `mobile/manager-app/` | Expo app for manager, regional manager and admin. |
| `mobile/shared/` | Design system, API client and stores; consumed by `manager-app` only. |
| `daiwi/` | App-distribution portal on :3002. Uploading never publishes. |
| `chatbot-prototype/` | **Not integrated.** A standalone runnable prototype outside the workspaces. The real module is `backend/src/modules/chatbot/` — check which one you are in before editing. |
| `docs/` | Specifications, ADRs, E2E scenarios, implementation handoffs. |
| `.claude/` | Reusable engineering framework. `knowledge/` inside it holds repo facts. |

Each of those directories has its own `CLAUDE.md` with the things that have
actually cost time there. Read the one for the code you are touching.

## Gates — all four, before pushing

CI fails on any of these, and a push costs Actions minutes either way:

```bash
cd backend   && npx tsc --noEmit && npm run lint && npx jest --runInBand --forceExit --ci
cd frontend  && npx tsc --noEmit && npm run lint && npx jest --ci && npx next build
cd mobile/worker-app  && npm run typecheck && npx expo lint && npx jest --forceExit
cd mobile/checker-app && npm run typecheck && npx expo lint && npx jest --forceExit
cd mobile/manager-app && npm run typecheck && npx expo lint && npx jest --forceExit
```

**Lint is the one that gets skipped and the one that fails CI.** `tsc` and
`jest` passing is not evidence the build is green; that mistake has been made
here more than once.

**Four packages are kept in lockstep by a test.** `locales.test.ts` asserts
each mobile catalogue deep-equals the frontend's, so a string added to one
alone fails CI in a branch that never touched it. Add a key to all four
(frontend, worker, checker, shared), or to none — and never a dead key to
satisfy the test.

## Working agreements

These are standing instructions from the repository owner, not preferences:

- **Every change must be reversible, and name its rollback** (owner,
  2026-12-13) — code, database, EC2, `.env`, AWS, Vercel, mobile. How:
  [`docs/ops/ROLLBACK.md`](docs/ops/ROLLBACK.md). Backend deploys keep the
  last 5 releases (`rollback.sh`); migrations are expand-only with a
  `down.sql` (enforced by `migration-reversibility.test.ts`); edit the host
  `.env` only through `env-edit.sh`; new mobile flows ship behind a server
  switch; record the before-state and undo command of any AWS/GitHub change.

- **Work directly on `main`. Do not create branches** (owner instruction,
  2026-12-11). No feature branches, no PRs, and no extra worktrees or clones
  under `~/projects` for work. Commit on `main` in this checkout and push
  `main`. It replaces the old one-PR-per-branch rule. That rule had left
  seven worktrees and four unpushed branches lying around, each needing to be
  found and merged by hand.
- **Nothing reviews a push before it lands, so the gates above are the
  review.** Run all of them for every package touched before `git push`. A
  push to `main` deploys the web app (Vercel) straight away. The backend
  deploys through `deploy.yml`; while GitHub Actions is billing-locked, it
  deploys by hand over SSM.
- **Batch commits.** Commit locally as work completes and push once; every
  push is a full CI run.
- **Never send a real email to verify something in production.** It costs
  money per send.
- **Never enable enhancement rating.** Same reason.
- **Ask before changing anything in Hostinger or Resend.**
- `.env` on EC2 is an untracked production copy, edited by hand on the host. A
  config bug there cannot be fixed by a PR.
- EC2 deploy and restart are pre-authorised; do not pause to confirm them.
- **Improve an existing Orla tool before proposing a new one** (owner,
  2026-12-14). When Orla gets something wrong, first check whether an
  existing tool already covers the action and only needs a wider input, a
  clearer description or better examples. Propose a new tool only when no
  existing tool can be extended to give the expected result, and say why in
  the proposal. Two tools that do the same action, such as "cancel one shift"
  and "cancel a day", make the model pick the wrong one or neither. In the
  2026-12-14 demo, "delete all shifts on 14 dec" got no confirmation because
  `cancel_shift` took one name only. The fix was to extend it, not to add a
  `cancel_day` beside it.
- **Every Orla tool description says when to use it, and gives examples**
  (owner, 2026-12-14). Write it so the model can choose correctly among all
  the tools:
  - what the tool does, in the words a manager or worker would use;
  - "Use when…" with the verbs people actually say (cancel, delete, remove,
    take off);
  - real example sentences, each mapped to its arguments
    (`"delete all shifts on 14 Dec" -> day only`), with at least one in
    German;
  - which nearby tool to use instead, and when.

  `assignments.cancel_shift` in
  `backend/src/modules/chatbot/tools/definitions/shift-changes.tools.ts` is
  the model to copy. After any description change, run
  `backend/scripts/chatbot-routing-check.ts` twice and add the phrasing that
  failed as a case.

- **Every change ships with tests for what it fixes or adds** (owner,
  2026-12-14). Each bug found gets a test that fails without the fix: the
  symptom as reported, at the layer where it happened (a DB test for a
  server rule, a component test for a screen). Each new feature gets tests
  for its rules and its refusals, not only the happy path. When a feature is
  retired, delete the tests that cover **only** that feature in the same
  commit, and keep any test that also guards something still in use. A test
  kept alive for a removed feature is noise. A test removed with the feature
  but still guarding something live is a hole. Example: "rework could be
  finished without checking in" got a real-DB refusal test in
  `housekeeping-inspection.db.test.ts` alongside the server guard.

## Things that are true and non-obvious

- **Authorization is re-derived server-side, never accepted as input.** This
  is enforced at compile time, at registration, and by static tests in the
  chatbot's tool layer. Do not weaken any of the three.
- **Check permissions against the real `ROLE_PERMISSIONS`** in
  `backend/src/config/constants.ts`. A tool once required a token `WORKER` does
  not hold and would have denied every worker in production, while 100+ tests
  passed because they fabricated the permission.
- **`regional_manager` breaks silently.** Role gates are exact-match strings,
  so a check written for `manager` alone omits RM at roughly forty sites with
  no error anywhere. Grep for both together.
- **A 200 means nothing.** Verify writes at the data layer. This suite has
  repeatedly returned success having written nothing, or the wrong thing.
- **Never substitute a direct DB write for the path under test.** If the real
  path cannot run, that is a gap to report, never a pass.
- The live stack is `deepcleaninghub.de` + Vercel + RDS. The `hotelcrm.app`
  nginx config in this repo was never deployed.
- Times are `Europe/Berlin` (`CALENDAR_TIMEZONE`). A UTC "today" gives a
  night-shift manager yesterday.
- **The assistant is called Orla, and the name is load-bearing.** It was
  "Zelle" until 2026-10-01, when Apple rejected FHM Checker under guideline
  2.3.1(a) — Zelle is the US bank-owned P2P payments network, so a hotel app
  carrying that name reads as undisclosed financial functionality. App Review
  never logged in: the name was also in `NSMicrophoneUsageDescription`, which
  is read straight off the binary. Any rename of a user-facing feature needs a
  live-trademark check in **every** sector, not just software. German
  `de.json` contains "Ziel**zelle**" (target cell), so a case-insensitive
  rename corrupts it.
- **Any shipped AI feature must appear in the App Store description.** 2.3.1
  is about *undescribed* features, not just about the name — shipping a
  working assistant the listing does not mention repeats the violation under
  a different noun.
- **`FEATURE_CHATBOT` is ON in production** (`CHATBOT_PROVIDER=mantle`,
  `eu-central-1`). Verify the flag by probing, never from prose — the
  in-repo docs claimed the opposite for three weeks:
  `/api/v1/chatbot/commands` answers 401 when it is on and 404 when it is
  off.

## Comments

This codebase explains *why*, at length, at the point where someone would
otherwise repeat a mistake — including dates, the symptom as reported, and
what was ruled out. Match that. A comment restating what the line does is
noise; a comment recording what it cost to learn is the point.
