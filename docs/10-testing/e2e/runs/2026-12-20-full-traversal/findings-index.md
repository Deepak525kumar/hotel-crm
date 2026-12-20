# Findings index (running, unreviewed), 2026-12-20 full traversal

One line per finding from every agent and probe, so nothing lives only in chat. Details and repro steps are in the source file. Severity is as reported; Phase 3 reviewers confirm, dedupe and re-rate.
Legend: ✔ confirmed live · ? to verify · ✖ refuted · ⚖ owner decision needed

## Cross-cutting themes (so far)
- **T1 Consent notice:** placeholder text in the DSGVO §2 contact (F-001, WSTAFF-1), not localised (WSTAFF-2), screen to be redesigned (owner request). One backend source: `backend/src/modules/consent/service.ts:63`.
- **T2 Hidden ≠ refused:** pages and APIs hidden from the sidebar still render or serve data (WSTAFF-3/4/14/15, WM-14, API-1).
- **T3 Orla answers:** wrong day and includes cancelled shifts (WM-1, WSTAFF-12).
- **T4 Numbers:** leaderboard/analytics show 0% or >100%, and averages disagree (WSTAFF-9, WM-16).
- **T5 i18n and formats:** untranslated strings in DE/AR, mixed date formats (WSTAFF-8/10, WM-4/5).
- **T7 App Review blockers:** privacy link, account deletion, consent placeholders and German-only text, demo-notes gaps (APPLE-1..4).
- **T6 Scope policy:** manager sees the whole group (WM-11), RM changes manager email (SEC-1), checker sees all hotels (API-1).

## Phase 3 reviews
- **review-security.md** (SR-1..17): SR-2, SR-3 high bugs, fix first. SR-1 lowered to medium. SR-11/12/13/14 lowered to low (SR-14 premise disagreed). **SR-16 new, confirmed live:** a checker reads another group's leaderboard via /quality/leaderboard/by-hotel. 7 owner decisions.
- **review-consistency.md** (CR-1..23): consent notice German-only contradicts ADR-068, and the ADR/register are stale (High, DPO decision). ~16 date formats, one formatter per platform proposed. F-003 raised to medium (two different exports, same label). 9 escalations.

## Security
| ID | Sev | Status | Summary | Source |
|---|---|---|---|---|
| SEC-1 | high | ✔⚖ | RM can change a manager's sign-in email in their group, enabling takeover via forgot-password | findings-raw.md |
| SEC-2 | high | ✔ | PATCH /employees returns konfession, disability_status, personal_data to managers/RMs | findings-raw.md |
| SEC-3 | high | ✔ | Checker reads any hotel's blocklist across groups (no names seen: lists empty) | agent-api-probe.md |
| SEC-4 | low | ✔ | Worker reaches /retention/eligibility (existence oracle) | agent-api-probe.md |
| SEC-5..7 | low | ? | created_by role-change escape never expires; others | agent-static-security.md |
| API-1 | medium | ✔⚖ | Checker /crm/hotels lists all 13 hotels across 6 groups, real customers included, with addresses | agent-api-probe.md |
| WM-11 | high | ✔⚖ | Manager sees and can deactivate staff of other hotels in their group | agent-web-manager.md |
| WM-10 | medium | ⚖ | Hotel group "Billing info" visible to managers | agent-web-manager.md |
| WSTAFF-3/4 | medium | ✔ | Worker can open /hotels and /requests; API serves full records | agent-web-staff.md |
| SR-16 | medium | ✔ | Checker reads another group's named worker leaderboard via /quality/leaderboard/by-hotel/:id (analytics variant refuses) | review-security.md |
| MASS-1 | — | ✖ | Worker self-profile mass assignment: extra fields stripped | findings-raw.md |
| IDOR | — | ✖ | Cross-hotel/group resource reads all refused (mgr, RM, worker), confirmed again by web-rm (rm2 vs rm3, UI and API) | agent-api-probe.md, agent-web-rm.md |

## Bugs and broken flows
| ID | Sev | Status | Summary | Source |
|---|---|---|---|---|
| WSTAFF-5 | high | ✔ | Checker History → Details goes to "not found" (API 403): dead end | agent-web-staff.md |
| WM-1 | high | ✔ | Orla "who is working today?" returns future shifts plus a cancelled one | agent-web-manager.md |
| WM-2 | medium | ✔ | Room board "Copy from previous day" copies Clean status to a new day | agent-web-manager.md |
| WM-13 | medium | ✔ | "Start shift" enabled on a shift dated 29 Dec | agent-web-manager.md |
| WSTAFF-9 | medium | ? | Leaderboard completion 0%, ratings above 100; dashboard averages disagree | agent-web-staff.md |
| WSTAFF-12 | medium | ? | Orla "upcoming shifts" answer wrong | agent-web-staff.md |
| WSTAFF-15 | medium | ✔ | Dashboard "View payslips" leads to a blank page for a worker | agent-web-staff.md |
| WSTAFF-6 | medium | ✔ | Onboarding status copy and upload controls confusing (edge-pending) | agent-web-staff.md |
| WSTAFF-13 | low | ? | Attendance "Today" filter | agent-web-staff.md |
| WSTAFF-16 | low | ✔ | Failing background calls on worker pages | agent-web-staff.md |
| W-006 | medium | ✔ | Worker app: Sign Out sits below the fold under the Orla button; the first two taps did nothing, the third worked after scrolling | agent-worker.md |
| W-003 | medium | ✔ | Worker app: Grant on consent lands on the "Data-protection consent" screen, not home; Back is needed | agent-worker.md |
| W-DOC | medium | ✔ | Worker app Documents: an ACTIVE employee sees "Missing required documents" listing 6 items, including both ID card and passport. Alarming to a reviewer, and are both really required? | shots/worker/60-documents.png |
| W-013 | — | ✖ | "Non-demo session" on the sim was worker@demo.com, the App Review demo account (test hotel), not a real person. Signed out; harmless | agent-worker.md |
| RM-LB-1 | — | ✖ seed | Leaderboard 0/0.00 for all seeded workers was a SEED ARTIFACT: the stored WorkerOverallRating aggregate was computed at placement, before history existed. Fixed in the seed (refreshDemoAggregates) and refreshed on prod for 88 people; the API now returns real values (e.g. 15 completed, 96.5, ELITE). Still open: WSTAFF-9's ratings >100, and the design risk that Leaderboard (stored aggregate) and Analytics (live) can disagree | agent-web-rm.md |
| RM-ORLA-1 | medium | ✔ | Orla: "how many people are working today across my hotels?" → "please specify which hotel", no count; the "Who's on today" chip lists future dates first (= T3) | agent-web-rm.md |
| RM-UI-1 | medium | ? | Deactivate shown on an ACTIVE user for RM (intended gate: PENDING only); server-side check not verified | agent-web-rm.md |
| RM-NAV-1 | low | ✔ | /inspections and /rooms render for RM by URL though not in the sidebar; data scoped (= T2) | agent-web-rm.md |
| WM-3 | low | ✔ | Copy-from-previous-day staging unclear | agent-web-manager.md |
| WM-16 | low | ? | Leaderboard/analytics zero rows | agent-web-manager.md |
| Q-1 | — | ✖ | Resolved: seeded OPEN requests are non-broadcast work requests (/requests); workers see broadcasts. Seed gap, not a product bug. Wave-3 manager agent to raise one broadcast to test the worker accept flow | agent-web-rm.md |

## Copy, i18n, consistency, a11y
| ID | Sev | Summary | Source |
|---|---|---|---|
| F-001 / WSTAFF-1 | high | DSGVO notice placeholders, on mobile and web | findings-raw.md |
| WSTAFF-2, W-002 | medium–high | Consent notice German-only under an English (or any) UI: web and app | agent-web-staff.md, agent-worker.md |
| WSTAFF-10 | medium | Settings in DE/AR leave English strings | agent-web-staff.md |
| WSTAFF-11 | low | In RTL the floating Orla button covers a settings control | agent-web-staff.md |
| WSTAFF-7 | low | Refusal pages inconsistent or blank for worker (/payslips, /inspections, /archive, /analytics) | agent-web-staff.md |
| WSTAFF-8, WM-4 | medium | Mixed date and time formats across screens | both |
| WSTAFF-14, WM-14 | low–med | /rooms and /inspections render for roles the sidebar hides them from | both |
| WM-5 | low | Work requests POSITION column not translated | agent-web-manager.md |
| WM-6 | low | Users status filter inconsistent | agent-web-manager.md |
| WM-7 | low | User detail shows a raw permissions block | agent-web-manager.md |
| WM-8, WM-9, WM-12, WM-15 | low | Attendance detail, hotel rooms-today copy, naming (requests vs broadcasts vs assignments), out-of-scope message | agent-web-manager.md |
| F-003 | low | Two different ExportMyDataCard components | findings-raw.md |
| UI-1 | low | Mobile login: white "Sign In" button on near-white looks disabled; header says "Hotel CRM / Worker Portal", not the store name | orchestrator (shots/worker/12-after-signout.png) |

## Checker app (agent-checker.md)
| ID | Sev | Status | Summary |
|---|---|---|---|
| CK-3 | high | ✔ | Orla says "Demo Alsterhof has no room list yet" while the board shows 6 workers in progress (= T3 Orla) |
| CK-2 | high | ? | Select a worker: tapping a worker card does nothing (2 tries; may be a Maestro tap issue: verify by hand) |
| CK-1 | medium | ✔ | Board link "Use the room picker" opens "Select a worker": copy and screen disagree |
| CK-4 | medium | ✔ | Every checker screen's back label reads "Hotel CRM Worker": wrong app name (= CR-10) |
| CK-5 | medium | ✔ | Consent gate: English title and buttons over German legal text (= CR-3) |
| CK-GAP | — | seed | No room ready for inspection: fixed. The seed's 07:00 check-ins lay in the future at 01:00, so Finish was refused ('shift has not started yet'). Seed fixed (check-ins never in the future, with a test); 49 prod check-ins backdated; rooms 101 and 103 at Alsterhof finished via the worker API and ready for inspection |
| HK-1 | low | ✔ | Start room doesn't apply the 'shift has started' check that Finish applies (rooms/service.ts:229), so a room can be started and then can't be finished. Only reachable with a future check-in time; align the guards |
| CK-NOTE | — | ✖ | "Non-demo account" checker@demo.com is the App Review demo checker (test hotel); harmless |

## Worker app: screenshot review (worker-review, 36 items; details in agent-worker.md §Screenshot review)
| ID | Sev | Summary |
|---|---|---|
| W-R1 | high | Documents: ACTIVE employee told 6 documents missing, ID card and passport both (= W-DOC) |
| W-R2 | high | HR: "No Active Contract" shown to the same active employee (seed has no contract; check real behaviour and copy) |
| W-R3 | high | Five date/time formats across screens, including US month-first on Notifications (= T5) |
| W-R18 | medium | Schedule and Home list upcoming shifts latest-first |
| W-R20 | medium | Orla floating button covers content on most screens (= WSTAFF-11, W-006) |
| W-R29 | medium | Marketplace offers a job overlapping the worker's own confirmed shift (Wed 23 Dec) |
| W-R24 | medium ⚖ | Workers see colleagues' names and ratings on the leaderboard |
| W-R9 | medium | Notifications, Leaderboard, Marketplace: no Back link and no active tab: user is stranded |
| W-R8, W-R33, W-R34 | medium–low | Back link position, heading case and Orla header differ between screens |
| W-R4/5/6/7 | medium–low | Documents upload: one filled button among plain ones; label, flow and contrast |
| W-R10, W-R32 | medium | Settings footer under Orla; locked room tiles not accessible |
| W-R14, W-R15 | medium–low | Consent Withdraw flow; decided-timestamp suspicious |
| W-R19, W-R21–23, W-R25–28, W-R30, W-R31, W-R35, W-R36, W-R11–13 | medium–low | Rating tile copy, attendance summary layout, "Late 1", rank copy, marketplace role label untranslated and card affordance, notification timestamps, room colours, Orla chips/mic, reset-password placement, language list, My-details values |
| W-R16, W-R17 | — | Capture issue: workerapp://onboarding showed Home (active user redirected, probably correct); workerapp://calendar showed the Attendance screen. Re-capture when the simulator is free, since calendar may be unreachable by link |

## App Store review risks (apple-static, code and config; confirm on the built IPA and in App Store Connect)
| ID | Sev | Summary |
|---|---|---|
| APPLE-2 | high | No in-app privacy policy link in any app (5.1.1(i)) |
| APPLE-3 | high | Consent notice: placeholders (F-001), German-only for all 13 languages, shown to every role at sign-in (2.1) |
| APPLE-1 | high (mgr) / med | No in-app account deletion; the manager app creates staff accounts (5.1.1(v)) |
| APPLE-4 | medium | Daily consent gate and worker onboarding gate not explained in the App Review notes |
| APPLE-6 | medium | Worker location prompt names a "Verify Location" button that doesn't exist |
| APPLE-8 | medium | Manager app declares location keys it doesn't use |
| APPLE-13 | medium | App shows "Hotel CRM"; review doc and store say "FHM": name inconsistency |
| APPLE-5 | medium (unverified) | Orla must be described in the store listing (2.3.1); check ASC |
| APPLE-7/9/10/11/12 | low | Narrow camera/photo strings; generic unused plist keys; empty privacy manifest data types; network hygiene; speech disclosure |
| APPLE-14/15 | pass | Versions 1.0.5 (6) consistent; ATS strict; no private APIs; no background location |

## Test-suite hygiene
| ID | Sev | Summary |
|---|---|---|
| TEST-1 | medium | `chatbot-exchange-schema-compat` fails locally because it reads `backend/.env` (secret present), and on failure dumps the whole env config, real keys included, to the log |

## Pending sources
checker-app (sim): running. web-rm, security and consistency reviews: done. worker-app traversal: partial (7/24 by hand; remaining routes captured by deep link, under review). apple-static: done. checker-app, manager-app ×2, apple-reviewer pass: queued.

## Wave 3: manager app as manager (mgr12), 2026-12-20 12:20–13:00 Berlin
Method: one Maestro sign-in, then deep link plus screenshot for 25 routes (shots/manager/20–44). Flows ran through the same API the screens call, read back at the data layer. Screenshot review: agent-manager-shots.md (MA-5..MA-27).

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| MA-2 | low | Login screen hard-coded English ("Sign in with your work email.", "Email", "Password", "Sign in"); manager app only | login.tsx:57,62,75,86; shots/manager/12-login.png |
| MA-3 | medium | Empty sign-in shows raw server text "Request body validation failed"; no client check; error stays after typing | shots/manager/13-empty-signin-raw-error.png, 14-after-login.png |
| MA-6 | medium | Home hotel card (collapsed) has no hotel name; phone numbers unformatted | 11-now.png, 20-home.png |
| MA-11 | high | Payslip requests list shows raw cuid ids as subtitles, no employee name, raw REQUESTED/FULFILLED enums | 35-payslips.png |
| MA-9 | medium | "Open requests": Analytics 6, Work requests 2 open, Home 0 | 36, 27, 20 |
| MA-20 | low | Hotel groups screen has no role gate in the route file. Live check: GET /crm/hotel-groups as mgr12 returns only its own group (scoped correctly), but includes `billing_info` and the RM vacancy fields; that exposure is SR-9 | 33-hotel-groups.png; API read 12:59Z |
| MA-23 | medium | Orla quick chips are worker chips (My contract / My hours / My documents) on the manager account | 41-assistant.png |
| MA-27 | high | seen again W-DOC: ACTIVE manager told six documents missing | 38-documents.png |
| MA-BC-1 | medium | A broadcast can be raised that reaches nobody (eligible_count 0) with no warning; neither app request detail nor web shows the eligible count. Seen with skill CLEANER when no roster worker holds the tag | broadcast cmxvupriv010nf4xq26o4cvh5; eligibility API slots[0].eligible_count=0 |
| MA-BC-2 | low | After raising a broadcast the toast says `fields.updated` ("Updated"), not "Request published" | requests/new-broadcast.tsx:89 |
| MA-ORLA-1 | high | seen again WM-1 on the manager path: "who is working today?" (EN and DE) lists shifts from 20–29 Dec, newest first, "+8 more"; answer in English to a German question | conversation cmxvup77z0106f4xqjhq5j6pu |
| HK-2 | low | A room started and finished 2 s apart is accepted and credited full ideal time ("2 finished, 1h 10m earned"); no too-fast flag | board 101/103 actual_minutes 1 vs ideal 35; Orla board summary |
| SEED-1 | n/a (seed) | Seeded workers have no skill tags, so skill-specific broadcasts have 0 eligible. Fix the seed only if re-seeding | lib/prod-demo.ts |

Passed (data layer): room board 101/103 INSPECTION, 105 assigned UNCLEAN; Orla room-board answer correct (2 waiting for check: 101, 103); broadcast raise → worker eligibility → accept → FILLED 1/1 with an assignment; second accept refused 409. Worker marketplace is group-wide by design (lib/roster-scope.ts:68), not a leak.

### Checker follow-up (chk121, API path of the board inspection), 13:01 Berlin
Passed (data layer): photo required, enforced server-side ("A photo is required to submit an inspection"); rework needs notes, enforced server-side; 101 complete → PASSED 100 → CLEAN; 103 rework → NEEDS_REWORK, UNCLEAN, and the worker's board links 103 to rework assignment cmxvuu3z9013tf4xqofmrliux. The manager's board shows `rework_assignment_id: null` by design (actor-scoped, housekeeping/service.ts:478).
| ID | Sev | Finding | Evidence |
|---|---|---|---|
| CK-6 | low | Score and outcome are independent. A rework with score 75 is stored NEEDS_REWORK, while the app's own `scoreVerdict` labels 75 as PASSED (board-inspection.ts scoreVerdict ≥70). The checker sees "Passed" beside a rework decision unless the screen hides it. Needs a UI check | verification cmxvuu3y7013nf4xqq6rv1f86 |
| TD-1 | n/a (teardown) | DB teardown does not delete S3 objects. Inspection photos (and any agent uploads) under seeded assignment ids need a prefix delete | write-ledger 13:01Z |

## Wave 4a: manager app as regional manager (rm2), 13:05–13:20 Berlin
Screens shots/manager-rm/, review agent-manager-rm-shots.md (RM-A1..A17). Scope correct: only the three Süd hotels anywhere. No RM role-gate failure found on these screens.
| ID | Sev | Finding | Evidence |
|---|---|---|---|
| RM-A1 → CAL-1 | **high** | Manager-app Calendar shows "Nothing scheduled" today while Home shows 31. Cause confirmed: the screen loads a whole month grid with `per_page: '100'` and never pages (`mobile/shared/src/lib/api.ts:756-759`, `calendar.tsx:137`). rm2's grid has 521 entries (6 pages); page 1 covers 22–26 Dec only, today 0 rows. Hits any manager whose hotels hold more than 100 placements in the six-week grid (Alsterhof alone is about 380) | API 13:19Z: pagination total 521, has_next true |
| RM-A2 | medium | seen again MA-9 at group level: Open requests Home 0, Analytics 6, list ≥6 | 10-home, 23-analytics, 16-requests |
| RM-A10 | high | seen again MA-11: payslip rows show raw ids and enums | 22-payslips |
| RM-A3 | low | Home "Hotel groups" chip and "Scope: All" unexplained | 10-home |
| RM-A4 | low (verify) | Room board shows two "Choose a hotel" controls | 21-housekeeping |
| RM-A13 | medium | seen again W-R20: Orla button covers content on 9 RM screens | several |

## Wave 4b: Apple-reviewer pass, cold installs: see apple-reviewer-path.md
| ID | Sev | Finding |
|---|---|---|
| APPLE-W1 | **high** | Worker Home/Schedule list future shifts newest first; Home `limit: 5` against `confirmed_at desc` (service.ts:483) shows the 5 furthest shifts, "Upcoming" capped at 5, today's shift absent from Home and last of about 53 on Schedule |
| APPLE-K1 | medium (security) | Session survives uninstall (Keychain); a reinstalled app opens signed in as the previous user |
| APPLE-L1 | medium | 6–12 s blank white launch screen (checker, manager) |
| APPLE-R1 | medium | Reset/forgot password on demo accounts emails a third-party domain (demo.com); no suppression |
| APPLE-16 | low | Notification permission asked on the login screen, before sign-in |
| MA-1, CK-4 | **refuted** | "◀ Hotel CRM …" is the iOS back-to-previous-app link, not an app header |

### Worker capture gaps closed (13:20, App Review worker)
- `workerapp://calendar`: a hidden tab (`href: null`, `(app)/_layout.tsx:122`). Calendar is a view mode inside Schedule (layout comment line 18), and nothing in the app links to the route. The deep link leaves the previous screen showing, so the old "identical to Attendance" capture was this. By design, not a defect.
- `workerapp://onboarding`: an onboarded worker is sent to Home. By design (shots/worker/80-onboarding-appreview.png).
- Seen again: consent "Decided" time is shown in the **device** timezone (4:45 AM on an IST simulator for a 00:15 Berlin decision). Same issue as the display-timezone escalation in review-consistency.md.
