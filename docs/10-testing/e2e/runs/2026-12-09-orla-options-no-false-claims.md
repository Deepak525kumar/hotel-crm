# 2026-12-09: answers to tap, and the false-claim hole

**Scope:** scenario 21, M08–M10.
**Build:** branch `feat/orla-options-no-false-claims`, off `main` 7d502361.

## The defect behind "has been assigned"

`isUnbackedActionClaim` already matched the sentence Orla sent on 2026-12-08: "Tahirullah has been assigned to Hollyday IN East". The guard did not fire because it stood down whenever `last_action.ok` was true, and a successful name lookup on the previous turn set it. The guard now stands down only after a successful write (`lastWriteSucceeded`).

## Fix verified

- **Backend unit tests:** `chatbot-options-and-claims` (19 cases). The incident's exact sequence, a successful read followed by the claim, now returns "I have not changed anything yet …". After a real write, the true claim passes.
- **Web:** `ChatAnswerChips` (4 cases).
  - A tap sends the option as a message.
  - There are no buttons under an older reply.
  - There are none beside a confirmation.
- **Apps:** `chatbot-store` in the worker and checker apps keeps `suggestions` on the reply.

## The model-asked question was measured and dropped

The run used live Qwen3-235B on mantle, `backend/scripts/chatbot-routing-check.ts` with 110 cases, all on the same day.

| Variant | Result |
| --- | --- |
| `orla.ask_user` tool + two prompt rules | 104/110, then 103/110 |
| `orla.ask_user` tool, no rules | 101/110 |
| Neither | 109/110 |
| As shipped (final run) | **109/110** |

Every extra miss was a prose answer where the model used to act. Neither the tool nor the rules shipped. The details are in CHATBOT_HANDOFF §6d.

**Gates:**
- backend: tsc, lint with 0 errors, 4,867 tests;
- frontend: tsc, lint, 265 tests, `next build`;
- worker-app: 420 tests; checker-app: 391 tests; manager-app: 209 tests. Each with tsc and lint, 0 errors.

## Knowingly untested

- **The buttons on a phone.** The store is unit-tested and the screen is type-checked and linted; the apps get it with the next OTA.
- **Options from a read tool's own "not found".** For example, `users.find_team_member`. Only the pre-confirmation lookup (`reference-precheck.ts`) sends options today; a read tool's refusal is still text only.
