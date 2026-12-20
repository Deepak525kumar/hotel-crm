# API probe: read-only authorization and IDOR (2026-12-20, agent api-probe)

Target: `https://deepcleaninghub.de/api/v1`. Demo tenant only (`*@demo-20261220.invalid`). Admin not used. No email paths touched. Rate limit kept at 1 request per second. Only GET requests, plus the login POSTs and one daily-consent POST that the brief allows.

Accounts: w1201 (worker, Demo Alsterhof, Nord), chk211 (checker, Demo Isartor, Süd), mgr12 (manager, Alsterhof, Nord), mgr21 (manager, Isartor, Süd), rm1 (RM, Nord), rm2 (RM, Süd).

Ids used (demo data): Isartor hotel `cmxv12ukc007q13n8vkt7kp7p`; Isartor worker w2101 user `cmxv12un3008o13n86khefquv`, employee code `DEMO-20261220-0091`; Alsterhof hotel `cmxv12u4v002j13n8k345rhfv`; Englischer Garten hotel `cmxv12uqs009z13n8lyyvhnq8`.

Control: mgr21 GET of its own Isartor attendance record returns 200, so the Isartor ids are valid and the 403s below are authorization refusals, not missing records.

## Probe log

| # | Method | Path | Account | Status | Note |
|---|---|---|---|---|---|
| 1 | POST | /auth/login | w1201, chk211, mgr21, mgr12, rm1, rm2 | 200 | Cookie jar per account. No consent required at login. |
| 2 | POST | /consent/request, /consent/decisions | w1201 | 200 | Needed for worker before any call succeeded (403 CONSENT_REQUIRED). Notice v1, GRANTED. See Writes. |
| 3 | GET | /employees/hotels/{Alsterhof}/blocklist | w1201 | 200 | In-group. Empty list. |
| 4 | GET | /employees/hotels/{Süd hotel}/blocklist | w1201 | 403 | FORBIDDEN "Cannot access hotel". |
| 5 | GET | /employees/hotels/{Alsterhof}/blocklist | chk211 | 200 | Cross-group (Süd checker, Nord hotel). Empty list. |
| 6 | GET | /employees/hotels/{Englischer Garten}/blocklist | chk211 | 200 | Cross-group. Empty list. |
| 7 | GET | /employees/hotels/{Isartor}/blocklist | mgr21 | 200 | In-group. Empty list. |
| 8 | GET | /users?page=1 and page=2 | mgr21 | 200 | 32 users, all Süd group (w21xx, w22xx, w23xx, chk221, chk231). Scoped. |
| 9 | GET | /employees/by-user/{w2101 user} | mgr21 | 200 | Returns employment record id and employee code. |
| 10 | GET | /employees/{employment record id} | mgr21 | 404 | Route takes employee code, not record id. |
| 11 | GET | /employees/DEMO-20261220-0091/profile | mgr21 | 200 | General profile. No `konfession` or `disability_status` keys anywhere in the body. |
| 12 | GET | /crm/hotels/{Isartor} | mgr12 | 403 | Cross-tenant refused. |
| 13 | GET | /users/{w2101} | mgr12 | 403 | "User not in your scope". |
| 14 | GET | /attendance/{Isartor record} | mgr12 | 403 | Refused. |
| 15 | GET | /assignments/{Isartor assignment} | mgr12 | 403 | Refused. |
| 16 | GET | /housekeeping/board?hotel_id={Isartor} | mgr12 | 403 | "not in your scope". |
| 17 | GET | /work-requests/{Isartor work request} | mgr12 | 403 | Refused. |
| 18 | GET | /employees/DEMO-20261220-0091/profile | mgr12 | 403 | "Record is outside your scope". |
| 19 | GET | /attendance, /assignments, /hr/payroll, /users, /crm/hotels, /work-requests | mgr12 | 200 | Lists scoped. Zero Isartor ids or names found in any body. |
| 20 | GET | /crm/hotels/{Isartor}, /users/{w2101}, /attendance/{Isartor}, /assignments/{Isartor}, /housekeeping/board, /work-requests/{Isartor}, /employees/…/profile | rm1 | 403 | All refused. |
| 21 | GET | /hr/payroll, /users | rm1 | 200 | Lists scoped. Zero Isartor ids in bodies. |
| 22 | GET | /hr/payroll | mgr12 | 200 | Zero Isartor payroll request ids in body. |
| 23 | GET | /attendance/{Isartor record}, /assignments/{Isartor assignment}, /users/{w2101}, /work-requests/{Isartor}, /employees/…/profile | w1201 | 403 | Refused. |
| 24 | GET | /attendance/{Alsterhof colleague record}, /assignments/{Alsterhof colleague assignment} | w1201 | 403 | Same-hotel colleague records refused. |
| 25 | GET | /attendance, /assignments | w1201 | 200 | Lists contain only w1201's own rows (1 distinct worker). |
| 26 | GET | /crm/hotels | w1201 | 200 | 2 hotels (Alsterhof, Förde Kiel), both in Nord. Fields: address, manager_user_id, timestamps. No email, phone or secrets. |
| 27 | GET | /work-requests | w1201 | 200 | 10 rows across 3 Nord hotels. Scoped. |
| 28 | GET | /users | w1201 | 403 | Insufficient permissions. |
| 29 | GET | /analytics/leaderboard, /analytics/stats | w1201 | 403 | Manager and RM only. |
| 30 | GET | /analytics/my-stats | w1201 | 200 | Own stats only. |
| 31 | GET | /crm/hotels | chk211 | 200 | **13 hotels across 6 groups**, not only Süd. Fields include street address and `manager_user_id`. See API-1. |
| 32 | GET | /crm/hotels/{Alsterhof} | chk211 | 200 | Cross-group hotel detail returned. See API-1. |
| 33 | GET | /housekeeping/board?hotel_id={Alsterhof} | chk211 | 403 | Refused. |
| 34 | GET | /attendance/{Alsterhof record}, /assignments/{Alsterhof assignment} | chk211 | 403 | Refused. |
| 35 | GET | /employees/…/profile | chk211 | 403 | Refused. |
| 36 | GET | /users, /users/{w2101} | chk211 | 403 | Refused. |
| 37 | GET | /work-requests | chk211 | 200 | 3 rows, all one Süd hotel group. Scoped. |
| 38 | GET | /analytics/leaderboard, /analytics/hotel-summary/{Isartor} | chk211 | 403 | Manager and RM only. |
| 39 | GET | /retention/eligibility (no params) | w1201 | 422 | Requires module_id and category_id. |
| 40 | GET | /retention/eligibility?module_id=attendance&category_id=shift_coordinate | w1201 | 200 | Returns `{"status":"not_found"}`. No role gate reached. |
| 41 | GET | /retention/eligibility?module_id=hr&category_id=payroll_iban&record_ref={Isartor payroll id} | w1201 | 200 | Returns `not_found`. The oracle was not exercised with a record_ref known to exist. |

## Verdicts

- **SEC-2 (read side): REFUTED.** The general profile read for an Isartor worker (probe 11) carries neither `konfession` nor `disability_status`. The write path (`PATCH /employees/:id` returning the raw record) was not run because this probe is read-only. Needs write probe.
- **SEC-3: CONFIRMED.** A checker in one group gets 200 from the blocklist of hotels in other groups (probes 5 and 6). A worker is refused for hotels outside their group (probe 4) and allowed for their own (probe 3). The blocklists were empty in every case, so the leak of colleague names and removal reasons was not observed in data. The gate failure is confirmed; the data exposure is not.
- **SEC-4: CONFIRMED.** A worker reaches `/retention/eligibility` and gets a status answer (probe 40). Whether it discloses record existence depends on having a real `record_ref`; none was known, so the oracle is not demonstrated.
- **SEC-1, SEC-5, SEC-6, SEC-7: needs write probe: not run (read-only).**

## Findings

### API-1 · medium · checker hotel directory is not group-scoped
- **Account:** chk211 (checker, Süd).
- **Repro:**
  ```
  curl -s -b cj-chk211 https://deepcleaninghub.de/api/v1/crm/hotels
  curl -s -b cj-chk211 https://deepcleaninghub.de/api/v1/crm/hotels/cmxv12u4v002j13n8k345rhfv
  ```
  (cookie jar holds the access_token from `POST /auth/login`)
- **Actual:** the first returns 13 hotels across 6 hotel groups. The second returns the Nord hotel Alsterhof with street address, timezone, `manager_user_id` and `hotel_group_id`.
- **Expected:** a checker scoped to Demo Süd sees its own group's hotels, as the other roles do (RM sees only Süd; the worker sees only Nord).
- **Impact:** a checker in one group can enumerate every hotel in the platform, its address and its manager's user id. Those manager ids feed the SEC-1 takeover chain. Attendance, assignments, housekeeping and users are refused, so the exposure is directory-level, not operational. This matches the checker rule `resolveHotelAccess` returns allowed for every hotel. Worth deciding whether checkers should see hotels outside their group at all.

### Note (not a finding)
A worker's `/crm/hotels` returns sibling hotels in their own group, including `manager_user_id`. This is in-group and not treated as a defect.

## Writes

- Login POSTs for six accounts (session creation only).
- `POST /consent/request` and `POST /consent/decisions` for w1201: decision GRANTED, consent instance `daily-access-gate`, notice v1, `decided_at` 2026-12-19T23:33:43Z, decision id `cmxv1zojf00jof4xq8jo4ftez`. This is a consent record in the demo tenant, as the brief permits. It is the only database change from this probe.

## Not exercised

- Every write, PATCH, PUT, DELETE and POST other than the two above. This covers SEC-1, SEC-2 write side, SEC-5, SEC-6, SEC-7.
- Data-level checks of blocklist contents (empty for all demo hotels).
- A retention record_ref known to exist.
- Email paths (none touched).
