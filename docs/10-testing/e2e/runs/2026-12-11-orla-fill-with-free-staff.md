# 2026-12-11 -- Orla: automatic pick of free staff, hotel interpretation

Scope: scenario 21, section "A count with no names" (F1-F3), plus gates.

## Live run -- real model (mantle), real local Postgres, fictional tenant

Fixture: one group, "Quillon East Hotel <tag>", an admin, six workers --
three free cleaners, one already on a shift, one sick, one waiter. Driven
through `runTurn` exactly as the API does; rows read back from the database.

| Check | Result |
|---|---|
| "put 4 cleaners at quillon on 30 December" (3 free): refused, not partial | PASS |
| ... job-request button offered | PASS |
| "put 3 cleaners ...": routed to the automatic pick | PASS |
| "quillon" stated as an interpretation | FAIL, then PASS after fix |
| Picked exactly the 3 free; busy, sick and waiter not picked | PASS |
| Job-request alternative beside Yes/No | PASS |
| Nothing written before Yes | PASS |
| Yes: 3 CONFIRMED assignments + calendar entries; others untouched | PASS |

Final: 15/15. Fixtures removed (0 users left).

**Defect found and fixed in the same pass.** The model resolved "quillon" to the
full hotel name itself, so the typed-vs-canonical comparison saw no difference
and the confirmation never said which hotel it took. Unit tests with a scripted
model could not show this. Fix: `interpretedFromOwnWords` compares the canonical
name with the person's own words. Tests added.

## Gates

backend tsc / lint (0 errors) / jest 4948 passed; frontend and manager-app
gates green for the client buttons. Routing check 111/114. The misses differed
between runs and none failed twice, so per the check's rule there are no
findings. All new cases passed.

## Knowingly untested

- The manager-app button needs the 1.0.1 binary, so it was not run on a device.
- No run in production: it would place real staff.
