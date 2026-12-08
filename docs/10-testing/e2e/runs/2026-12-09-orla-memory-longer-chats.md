# 2026-12-09: Orla remembers its replies, and a full chat hands over

**Scope:** scenario 21, Orla field conversations (memory, chat length, the limit handover).
**Build:** branch `feat/orla-memory-longer-chats`, off `main` 5f802c5f.

## What was wrong (from the 2026-12-08 incident and production data)

- **Orla could not see its own replies.** Only the person's messages were replayed. An admin who answered "yes" to "did you mean X?" was answering a question the model had never seen.
- **Nothing told Orla what had really run.** It told the admin someone "has been assigned" when nothing had been written. A confirmed write recorded nothing for the next turn.
- **Chats ended early, for two reasons:**
  - `turn_count` went up on every model step, so a turn with two lookups counted as three against a ceiling of 50;
  - the 300k-token cap per conversation was too low. Production, last 30 days: two of six conversations hit a limit, one at 307k tokens after 26 counted steps. Production `.env` sets none of the caps, so the code defaults apply.
- **The limit message pointed at buttons that are not there.** It said "You can still use the buttons below", but buttons exist only on an empty chat. The clients also dropped the closed conversation without a word, so the next chat started with no context.

## Fix verified

**Unit:**
- backend: `chatbot-memory`, `chatbot-injection-containment`, `chatbot-l0-orchestrator` (carry-over, ownership, usage) and the new `chatbot-long-chats`;
- web: the new `ChatFullCarriesOn`;
- worker and checker apps: `chatbot-store`.

**Real database:** local Postgres with migrations applied. It used the real `recordTurn`, `replayableHistory` and `chatbotService.startConversation`, with no mocks.

| Check | Result |
| --- | --- |
| A confirmation's reply shares its index with the next turn. Is it replayed? | Yes: "Place Anna on Tuesday?\nDone: Anna is on Tuesday." |
| Does a new chat from a full one carry `recent_actions`? | Yes, plus `continued_from`. |
| Does it carry the pending confirmation? | No. |
| Does replay read across the two chats, oldest first? | Yes, 4 entries in order. |
| `continue_from` with another user's conversation id | Nothing carried. Same response as an unknown id. |

**Gates:**

| Package | tsc | lint | Tests | Build |
| --- | --- | --- | --- | --- |
| backend | pass | 0 errors | 4,848 / 4,848 | — |
| frontend | pass | 0 errors | 261 / 261 | `next build` passes |
| worker-app | pass | 0 errors | 419 / 419 | — |
| checker-app | pass | 0 errors | 390 / 390 | — |
| manager-app | pass | 0 errors | 209 / 209 | — |

**Routing check (live Qwen3-235B on mantle): 105/107.** This change does not alter the prompt the check exercises: the recent-actions block appears only when actions exist, and the check replays no history. The misses ("I'm done for today" and "how many rooms do we have today?") are the kind that changed between runs on `main` as well.

## Knowingly untested

- **The 80% note and the Start new chat button on a device.** The store behaviour is unit-tested. The rendering was type-checked and linted but not seen on a phone, and the mobile apps get it only with the next OTA.
- **A real conversation reaching 1.2M tokens.** The cap logic is unchanged apart from its default value.
- **Whether the model actually uses its replayed replies well.** That needs live conversations after deploy. Check the next real conversations' audit rows and replies.
