# 2026-12-11 -- Manager app: attendance search, filter tags, check-in/out times

Owner asked where a manager sees who checked in and out. The screen existed
but had been hidden from navigation on 2026-09-23 (reachable only from two
dashboard cards that appear when something needs verifying). Now in More.

## Defect found while building it

The list sent no `per_page`, so the server returned its default of **20 rows**
for the whole week, and "unverified only" filtered just those 20 on the
client. A busy week silently showed a fraction of check-ins. Now 100 per
request, and search, status and unverified are filtered server-side.

## Data-layer check (real local Postgres, fictional tenant)

Two hotels in one group, two people, three attendance rows, read back via
`attendanceService.list`:

| Case | Expected | Got |
|---|---|---|
| admin "annika" | 2 | 2 |
| admin "annika lindq" (first + part of last) | 2 | 2 |
| admin hotel name | 1 | 1 |
| admin "%" (LIKE wildcard) | 0 | 0 |
| East-hotel manager "annika" | 1 (not West's) | 1 |
| East-hotel manager, West hotel's name | 0 | 0 |

Fixtures removed (0 left).

## Gates

backend tsc / lint 0 errors / jest 4955 (one auth suite failed while Docker
had stopped mid-run; 65/65 on rerun with the database back). manager-app,
worker-app, checker-app, frontend (incl. `next build`) all green.

## Knowingly untested

- Not run on a device: it needs the 1.0.1 manager-app binary.
- "Still checked in" is client-side over the 100 rows returned.
