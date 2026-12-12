# 2026-12-13: Room board step 2 hardening

This pass covers commits c998d58a (web /housekeeping) and 6e8a357a (manager-app screen). Two reviewers worked independently: one on security, one on correctness and UX.

## Security
No Critical, High or Medium findings.
- Server-side gates confirmed: requireRole includes regional_manager; tokens checked against the real ROLE_PERMISSIONS; scope re-derived on the server.
- No XSS path: everything renders as React or RN text.
- Path parameters are encoded.
- F-1 (Low): the paste parser had no total cap, so a huge paste could freeze the client's own tab. **Fixed**: 2000 rooms (the server zod cap) and 200,000 characters.

## Correctness: every finding fixed
| ID | Finding | Fix | Pinned by |
|---|---|---|---|
| H1 | Web: an unsaved edit at hotel A survived a switch to cached hotel B, and Save wrote it to B's room of the same number | BoardTab keyed by hotel+day; the board renders only when the response matches the selection (keepPreviousData guard) | HousekeepingBoard.test.tsx (fails on the old page, passes now) |
| M1 | "Copy previous day" reply landed on a newly selected day or hotel | Same key: the reply goes to an unmounted component | as H1 |
| M2 | Copy replaced manual edits, counted unchanged rooms, and did not say it copies literally | Merges with manual edits winning; skips equal values; copyHint states "exactly" | — |
| M3–M6 | Parser: spaced ranges became junk rooms; "1a-3a" became one literal room; multi-word names were split; "floor: x: y" was misread; one room on two floors went silently to the last floor | Parser rewrite (see header comment in lib/room-list.ts) | room-list.test.ts (10 tests) |
| M7 | Mobile: the screen reader read "Day" without the date, and "‹"/"›" as punctuation | dayValue/prevDay/nextDay labels; optional `accessibilityLabel` on the shared Button | — |
| M8 | No day bounds: a refusal surfaced only on Save; past +60 the board was replaced by an error | Date input min/max and arrow limits (−400/+60); days outside −7/+60 are view-only with readOnlyDay | HousekeepingBoard.test.tsx |
| L1 | Skeleton flash on every day step | keepPreviousData, guarded as in H1 | — |
| L2 | Setup kept the paste and result across hotels | SetupTab keyed by hotel | — |
| L3 | Readiness was stale after import or toggle | readiness mutate | — |
| L4/L5 | No room cap; English parse reasons inside translated text | Codes plus housekeeping.parse.* in 6 languages × 4 catalogues | room-list.test.ts |
| L6 | Duplicate React keys on mobile | line+index keys | — |
| L7 | Two selects could overflow 375px | grid-cols-2 min-w-0 | — |
| L8 | Room toggles had no accessible state | aria-pressed and aria-label | — |
| L9 | Status colours differed between web and app | One mapping: amber = to do, blue = in flow, red = unusable | — |
| L10 | "1 rooms"; "now need cleaning" overstated | Wording that does not need plurals: "Rooms saved: N. Newly marked to clean: M." | — |
| L11 | A save finishing after a day change wiped the new day's edits | Web: key; mobile: selection ref | — |
| L12 | Tab said "Today" on any day | "Board" | — |

## Open product question (not a bug)
Copying the previous day takes values as they are. Mapping yesterday's ARRIVAL to today's STAYOVER, and DEPARTURE to VACANT, would match real turnover, but it is a rule the owner has to decide.

## Gates
- frontend: tsc clean; lint 0 errors; jest 292/292; next build OK.
- manager-app: typecheck and lint clean; jest 255/255.
- worker and checker: typecheck and lint clean; jest 424 and 395.
- Integrity check: baselined warnings only.

## Knowingly untested here
- **The 375px check in a real browser and a signed-in manager walkthrough on production** are still not done. No manager session was available to this run. The grid fix follows the documented pattern, but nobody has measured it yet.
- **Mobile screen:** checked only by typecheck and lint; no render test. The H1 guard there mirrors the web logic.

## Rollback
- Web: promote the previous Vercel deployment.
- Manager app: the screen ships only in the next binary.
- No backend change.
