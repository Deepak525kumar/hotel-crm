# Mobile root-cause review (2026-12-20 full traversal)

Read-only analysis. No source file was edited. Line numbers are from the working tree at `main` on 2026-12-20. Inputs: `findings-index.md`, `apple-reviewer-path.md`, `mobile/CLAUDE.md`, `.claude`/`docs` entry-point rules, and `docs/implementation/CHATBOT_HANDOFF.md` (read before the MA-23 chatbot-manifest proposal, as the chatbot entry point requires).

## Corrections to the audit before any fix is scheduled

1. **APPLE-W1 names the wrong sort.** The worker list endpoint `GET /assignments` orders by `confirmed_at desc` (`backend/src/modules/assignments/service.ts:483`), not `day desc`. `day desc` is `listCalendarEntries` (`service.ts:1585`), which is a different endpoint. The conclusion still holds, but the mechanism is "most recently confirmed first, with no date filter", and the Home client also drops non-active rows after the limit is applied.
2. **APPLE-L1 has the direction reversed.** The audit guessed the native splash hides before auth restore finishes. The code does the opposite: `SplashScreen.hideAsync()` waits for `isInitialized && themeHydrated` (`worker-app/src/app/_layout.tsx:80-84`, same shape in checker and manager). `isInitialized` is set only after `api.auth.me()` resolves (`shared/src/stores/auth-store.ts:75`, `worker-app/src/stores/auth-store.ts:75`, `checker-app/src/stores/auth-store.ts:95`), and the request layer has no timeout (`shared/src/lib/api.ts:312` is a bare `fetch`). The index spinner in `app/index.tsx` never shows during that wait because the splash is still held. The blank screen is the held native splash, and `app.json` has no `splash` block in any app (`"splash": null`), so the held splash is a default white screen.
3. **APPLE-16 is not reproducible from the code path as written.** The only caller of `registerForPushNotificationsAsync` is `PushRegistration`, mounted inside `(app)/_layout.tsx:36`. Cold launch shows a spinner until initialization, then redirects to login. A pre-sign-in prompt needs the `(app)` group mounted with no user. `ConsentGate` returns children when there is no user (`worker-app/src/components/consent/ConsentGate.tsx:58`), so that is possible if a route enters `(app)` while signed out. The most likely real path is a restored session (see APPLE-K1) that mounts `(app)` and is then cleared to login. This needs a device repro before it is called fixed.
4. **MA-1 / CK-4 refuted** (already in the index): the "◀ Hotel CRM" label is the iOS back-to-app link, not app chrome.

---

## APPLE-W1 · Worker Home and Schedule show future shifts newest-first, Home capped at 5

- **Root cause**
  - Client, Home: `mobile/worker-app/src/app/(app)/index.tsx:65` calls `api.assignments.list({ limit: 5 })` with no `from`/`to`, no order. `index.tsx:75-79` filters to `CONFIRMED | IN_PROGRESS` after the fetch, so completed or cancelled rows consume the 5 slots.
  - Client, Schedule: `mobile/worker-app/src/app/(app)/shifts.tsx:108-110` calls `list({ limit: 100 })`, no date filter.
  - Shared client: `mobile/shared/src/lib/api.ts:722-729` (worker copy `mobile/worker-app/src/lib/api.ts:549-556`) sends `page`/`limit` only.
  - Server: `backend/src/modules/assignments/controller.ts:23-29` maps `limit` to `per_page`. `service.ts:478-483` orders by `confirmed_at desc`. The `from`/`to` range (`service.ts:422-424`) is applied only when both are sent, and the schema refuses a lone bound (`backend/src/modules/assignments/types.ts`).
  - The checker app has the same pattern: `mobile/checker-app/src/app/(app)/index.tsx:72` (`limit: 5`) and `shifts.tsx:101`. Not in the audit; same fix applies.
- **Other consumers of `GET /assignments`, and whether a server order change is safe**
  - `mobile/manager-app/src/app/(app)/index.tsx:130` uses `listFiltered` with `from`/`to` and pages through all results. Safe if the default order is unchanged.
  - Web `frontend/components/dashboard/WorkerUpcomingSchedule.tsx:18` uses `status: CONFIRMED, per_page: 1` and treats `[0]` as the "next" assignment. That is already wrong (it returns the most recently confirmed, not the next). An order change would fix it, but it is a behaviour change.
  - Chatbot tools call `assignmentService.list` directly: `backend/src/modules/chatbot/tools/definitions/self-service.tools.ts:224`, `:1147`, `:1254`, `:1515`. Two of these are per-day prechecks (`per_page: 10`, single day) and are order-insensitive. `:224` and `:1147` are limit-based reads that rely on the default order. Changing the default would change what "my shifts" returns.
  - Conclusion: **both**. The server gets an opt-in `order` parameter, default unchanged, so no other consumer changes. The client sends `from=today`, `to=today+N`, `order=asc`, `per_page=20`, then filters statuses and keeps 5. A client-only fix cannot work, because without a date bound and ascending order the server cannot return upcoming shifts first.
- **Fix approach (smallest)**
  1. Server: add `order: z.enum(['asc','desc']).optional()` to `ListAssignmentsQuerySchema` (`types.ts:22`). In `service.ts:483`, use `{ day: 'asc' }` when `asc`, else the current `{ confirmed_at: 'desc' }`.
  2. Client: Home and Schedule send `from`, `to`, `order: 'asc'`. Keep the `CONFIRMED | IN_PROGRESS` filter, and slice to 5 for Home. Add `order` to the `assignments.list` params in `mobile/shared/src/lib/api.ts:722` and the worker copy.
  3. Already-installed binaries keep sending `limit: 5` with no order, so they stay broken until a new build ships. A server default change would fix them but would alter the chatbot and web. This is an owner call; the recommendation is opt-in plus a new build.
- **Touches**: backend `assignments` (types, service), worker-app (Home, Schedule), checker-app (same two screens), shared api client. No locale change.
- **Rollback**: server change is additive and opt-in; revert the commit and redeploy the previous release (`docs/ops/ROLLBACK.md`). Client: ship the prior build. No data migration.
- **Regression tests**
  - `backend/src/__tests__/assignments-list-order.db.test.ts` (new, real DB): seed CONFIRMED assignments on today, tomorrow, and +30 days, plus one COMPLETED yesterday. Assert `list({ from: today, to: today+60, order: 'asc' })` returns today first, then tomorrow, then +30, and that the call with no `order` still returns `confirmed_at desc`. Without the fix the `order` key is stripped by zod and the assertion on order fails.
  - `mobile/worker-app/src/__tests__/home-upcoming-query.test.tsx` (new, component): mock `api.assignments.list` and assert it is called with `{ from, to, order: 'asc', per_page }`. Render Home with an API response where today's shift is last and assert it appears. Without the fix the call is `{ limit: 5 }` and today's shift is absent from the first 5.
- **Effort**: M (server param + tests, two worker screens, checker parity, new build).

---

## CAL-1 · Manager calendar reads only page 1 of 100

- **Root cause**
  - `mobile/shared/src/lib/api.ts:756-759`: `calendarEntries` hard-codes `per_page: '100'`, takes no `page`, and returns only the first page.
  - `mobile/manager-app/src/app/(app)/calendar.tsx:137-139`: the month-grid SWR calls it once. `placements.data` drives both the dots (`:162`) and the day list (`:216`, `groupByHotel(placements.data, day)`), so rows beyond page 1 are invisible everywhere on the screen.
  - Server: `backend/src/modules/assignments/types.ts:68-69` caps `per_page` at 100, and `listCalendarEntries` (`service.ts:1501`, orderBy `day desc` at `:1585`) returns `total`.
  - The manager Home already solves this with a loop (`mobile/manager-app/src/app/(app)/index.tsx:127-137`, `batch.length < PAGE`).
- **Fix approach (smallest)**: add `page` to `calendarEntries` params (`api.ts:756`). In `calendar.tsx:137`, fetch pages sequentially until a page returns fewer than 100 rows, mirroring the Home loop. Put the loop in a small pure helper in `mobile/shared/src/lib/` so it can be tested without the screen. Do not raise the server cap; the cap is deliberate.
- **Touches**: shared (api client, helper), manager-app (calendar screen). Worker and checker do not call this endpoint. No locale change.
- **Rollback**: revert the commit and ship the previous manager build. No data change; the endpoint is read-only.
- **Regression tests**
  - `mobile/manager-app/src/__tests__/calendar-entries-paging.test.ts` (new, unit on the helper): fake `api.assignments.calendarEntries` returning 100, 100, 100, 100, 100, 21 rows (521 total). Assert six calls with `page` 1..6 and that the result has 521 rows, including one on page 6. Without the fix there is one call and 100 rows.
  - Extend `mobile/manager-app/src/__tests__/calendar-views.test.ts`: the day list for a date that exists only on page 6 renders at least one entry.
- **Effort**: S.

---

## APPLE-K1 · Session survives uninstall (Keychain)

- **Root cause**: the access and refresh tokens are written with `expo-secure-store` (`mobile/shared/src/lib/persistent-storage.ts:56`, used by `shared/src/stores/auth-store.ts:111` and `:144`; worker copy `worker-app/src/stores/auth-store.ts:111`, checker copy `checker-app/src/stores/auth-store.ts`). On iOS, Keychain items are not removed on uninstall. `initialize()` reads them at `auth-store.ts:68-69` (worker and shared) and `:88-89` (checker) and restores the session without any first-launch check. No "install marker" exists in any app.
- **Fix approach (smallest)**: in each app's `initialize()`, before reading the Keychain, check for a marker file in the app's document directory using `expo-file-system`, which all three apps already depend on (`worker-app/package.json:14`, `checker-app/package.json:14`, `manager-app/package.json:30`). If the marker is absent, call `deleteItem` on `ACCESS_TOKEN` and `REFRESH_TOKEN`, then create the marker. Rules:
  - `expo-file-system` is an optional native module, so `require()` it inside the function (mobile rule 4; `native-module-imports.test.ts` enforces this).
  - **Upgrade caveat, owner decision.** Existing installs also lack the marker on the first launch of this build, so every signed-in user is signed out once when they update. Either accept one forced sign-in per user at update time (state it in release notes), or first write the marker from a prior release. Recommendation: accept the one-time sign-out; it is the cost of closing the gap.
- **Touches**: shared auth-store (manager), worker-app and checker-app auth-stores. No locale change. Android keeps EncryptedSharedPreferences, which uninstall does clear, so the change is a no-op there.
- **Rollback**: revert and ship the previous build. Users signed out once by the marker are simply signed in again.
- **Regression tests**: extend `mobile/worker-app/src/__tests__/auth-store.test.ts`, with equivalent cases in checker and manager (manager imports the shared store, so one test there covers shared). Cases: (a) stored token and no marker: `deleteItemAsync` called for both keys, `api.auth.me` not called, `user` null. (b) marker present: restore proceeds and `me()` is called. Without the fix, (a) restores the previous user.
- **Effort**: S to M (the upgrade decision is the real cost).

---

## APPLE-L1 · Blank white launch for 6 to 12 s

- **Root cause** (see correction 2 above)
  - `initialize()` awaits `api.auth.me()` with no timeout (`shared/src/stores/auth-store.ts:75`; `shared/src/lib/api.ts:312` is a bare `fetch`). A stored token that has expired triggers a refresh first, adding a round trip.
  - `_layout.tsx` holds the splash until `isInitialized && themeHydrated` (`worker-app/src/app/_layout.tsx:80-84`, same in checker `:84-87` and manager `:82-85`).
  - No `splash` config in `app.json` for any app, so the held native splash is the plugin default.
  - The three apps share the identical gate. The checker and manager timings are not explained by code. They are most likely network or token-state latency on the reviewer's device, and need a device measurement.
- **Fix approach (smallest)**
  1. Set `isInitialized` as soon as the stored tokens are read, and run `me()` as a background restore that sets `user` on success. Add an `isRestoring` flag so `AuthGuard` (`worker-app/src/components/AuthGuard.tsx:20`) does not redirect to login while restoring. On `me()` failure with a 401, clear as today.
  2. Bound `me()` with a timeout (around 4 s, a judgement call). On timeout, keep the tokens and show a "reconnecting" state, not login. This prevents a slow network from signing people out.
  3. Native (needs a new build, so owner approval): give `expo-splash-screen` a `backgroundColor` and `image` in `app.json` so the held splash is branded rather than blank.
  4. Measure on a device first (`w01`/`c01`/`m01` timings were simulator-only).
- **Touches**: shared auth-store and api (timeout), all three `_layout.tsx`, `AuthGuard` in worker and checker (and manager, if it has an equivalent). Step 3 touches `app.json` in all three apps. No locale change.
- **Rollback**: revert the JavaScript commit (no native change); step 3 needs the previous build.
- **Regression tests**
  - Extend `mobile/worker-app/src/__tests__/auth-store.test.ts` with fake timers: with stored tokens and a `me()` that never resolves, `initialize()` resolves within the timeout and `isInitialized` is true with tokens kept (not cleared). Without the fix it never resolves.
  - A layout-level test that `SplashScreen.hideAsync` is called before `me()` resolves. Without the fix it is not called.
- **Effort**: M (state change touches guards in three apps; the native splash is a separate build).

---

## APPLE-16 · Notification permission asked before sign-in (worker)

- **Root cause**: `registerForPushNotificationsAsync` (`mobile/worker-app/src/lib/push-notifications.ts:48-52`) calls `requestPermissionsAsync()` with no context. Its only caller is `PushRegistration` (`worker-app/src/components/PushRegistration.tsx:34-36`), mounted inside `(app)/_layout.tsx:36`. `PushRegistration` does not check `user`, so it fires on any `(app)` mount. `ConsentGate` renders children when there is no user (`worker-app/src/components/consent/ConsentGate.tsx:58`), which is the path that allows an `(app)` mount while signed out. The real trigger still needs a device repro (correction 3).
- **Fix approach (smallest)**
  1. Make `PushRegistration` a no-op when `useAuthStore(s => s.user)` is null, and re-run when a user appears. This is the guard that matters even if the mount path is later found.
  2. Move the OS prompt behind an in-app explanation shown after sign-in. The copy is a product decision and needs a locale key (see Locales below).
- **Touches**: worker-app (`PushRegistration.tsx`, `push-notifications.ts`). Checker and manager have the same component (`manager-app/src/components/PushRegistration.tsx:34-36`); apply the guard there too. Locales only if the explanation screen is added.
- **Rollback**: revert and ship the previous build.
- **Regression tests**: `mobile/worker-app/src/__tests__/push-consent-order.test.ts` (extend) or a new `push-registration-auth-gate.test.tsx`. Render `PushRegistration` with `user` null and assert `registerForPushNotificationsAsync` is not called; with a user set, assert it is called once. Without the fix, the first assertion fails.
- **Effort**: S for the guard; M if the pre-prompt screen is built.

---

## MA-2 · Manager login strings hard-coded English

- **Root cause**: `mobile/manager-app/src/app/(auth)/login.tsx:57` ("Sign in with your work email."), `:62` (`label="Email"`), `:75` (`label="Password"`), `:86` (`label="Sign in"`). The screen imports `useTranslation` but does not use it for these strings.
- **Fix approach (smallest, no catalogue change)**: reuse existing keys. Verified in `mobile/shared/src/lib/i18n/locales/en.json` and `frontend/lib/i18n/locales/en.json`: `auth.email` ("Email"), `auth.password` ("Password"), `auth.signIn` ("Sign In"), `auth.emailPlaceholder`, `auth.passwordPlaceholder`. For the subtitle, either drop it or reuse `auth.signInTo` ("Sign in to {{app}}", passing `APP_NAME`). Do not add a manager-only key: the lockstep rule would force a dead key into frontend, worker and checker, and the repo forbids that.
- **Touches**: manager-app only. Shared and frontend catalogues unchanged.
- **Rollback**: revert and ship the previous manager build.
- **Regression test**: new `mobile/manager-app/src/__tests__/login-screen.test.tsx`. With `react-i18next` mocked to return keys, assert the labels are `auth.email`, `auth.password`, `auth.signIn`, and that the literal "Sign in with your work email." is absent. Without the fix the literals render.
- **Effort**: S.

---

## MA-3 · Raw "Request body validation failed" on empty submit; stale error after typing

- **Root cause**
  - No client check: `login.tsx:31` calls `login(email, password)` with empty strings. The worker login guards this (`worker-app/src/app/(auth)/login.tsx:32-34`, `auth.credentialsRequired`).
  - Server text passes through: the backend validator emits `'Request body validation failed'` (`backend/src/middleware/validation.ts:17`). `translateApiError` (`mobile/shared/src/lib/api-error-i18n.ts:46-47`) returns `error.message` verbatim unless the error is a fallback, so the English server string reaches the screen (`login.tsx:40`).
  - Stale error: `setError` is cleared only inside `submit` (`login.tsx:29`). The inputs (`:61-82`) have no `onChangeText` clear.
- **Fix approach (smallest)**: in `submit`, if `!email.trim() || !password` set `t('auth.credentialsRequired')` (key already exists in all catalogues) and return before calling `login`. Clear `error` in both `onChangeText` handlers. Optionally, map `ValidationError` on the login route to `auth.loginFailed` in `translateApiError`. That is a shared change and needs a check of other callers, so keep it separate.
- **Touches**: manager-app login (client). Optional server or shared change for the validation mapping. No locale change.
- **Rollback**: revert and ship the previous build.
- **Regression test**: in the same `login-screen.test.tsx`. Press Sign in with empty fields and assert `login` is not called and `auth.credentialsRequired` is shown. Type into email and assert the error clears. Without the fix `login('', '')` is called and the server string is shown.
- **Effort**: S.

---

## MA-11 · Payslip rows show raw worker ids and enums

- **Root cause**
  - `mobile/manager-app/src/app/payslips.tsx:80` `subtitle={row.worker_id}` (raw cuid). `:83` `label={row.status}` (raw `REQUESTED`/`FULFILLED`). `:78-79` shows raw ISO period dates with an en-dash, not the app's date formatter.
  - The DTO has no worker name: `mobile/shared/src/types/api.ts:907-918` (`PayslipRequestDto` carries only `worker_id`).
  - No mobile status keys exist. The web labels live in component code (`frontend/components/hr/PayslipRequestsCard.tsx:32-35`), not in a catalogue.
  - The mobile screen does not paginate (`payslips.tsx:41`, `api.hr.listPayroll()` with no page), so only the first page is shown. Verify `HR_DEFAULT_PAGE_SIZE` before relying on it.
- **Fix approach (smallest)**
  1. Server (additive, preferred): include the worker's first and last name in the `GET /hr/payroll` response (`backend/src/modules/hr/routes.ts:191`, service via Prisma include). Add `worker_name` to `PayslipRequestDto`. Additive, so web is unaffected.
  2. Client: render `worker_name` and a translated status via new keys `hr.payslipStatus.REQUESTED` and `hr.payslipStatus.FULFILLED`. Format the period with the app's `longDate` helper.
  3. Alternative without a server change: join against the people directory the manager Home already loads (`manager-app/src/app/(app)/index.tsx` `directory`). Larger client change, and it breaks if the directory is paged.
- **Touches**: backend hr (step 1), shared DTO type, manager-app payslips, and the status keys. **Locales**: the new keys must go in all four catalogues (frontend, worker, checker, shared). Check whether the worker app's `hr.tsx` renders the same raw status; if so the key is live there too, otherwise it must be used somewhere or it is dead.
- **Rollback**: step 1 is additive; revert the backend commit and the client build. No data change.
- **Regression test**: extend `mobile/manager-app/src/__tests__/raw-values.test.tsx` (it already exists for this class of bug). Render `payslips` with a row whose `worker_id` is `cmx...` and `worker_name` is set, and assert the name and the translated status appear and neither the cuid nor `REQUESTED` does. Without the fix both raw values render.
- **Effort**: M (backend field, DTO, catalogue keys across four packages).

---

## MA-23 · Orla quick chips are worker chips on the manager account

- **Root cause**
  - The chips are server-supplied: `mobile/manager-app/src/app/assistant.tsx:277-287` renders `commands` from `chatbot-store` (`mobile/shared/src/stores/chatbot-store.ts:165-167`), which comes from `GET /chatbot/commands` (`backend/src/modules/chatbot/controller.ts:212-226`).
  - `commandManifest(actor)` (`backend/src/modules/chatbot/orchestrator/router-l0.ts:466-491`) filters by `offeredTo(tool, role)` and `permission`. `offeredTo` (`backend/src/modules/chatbot/tools/registry.ts:87-93`) returns true when the tool has no `audience`.
  - The `my_*` commands are `my_payslips`, `my_inspections`, `my_contract`, `my_documents`, `my_hours`, `my_rooms`, `my_notifications`, `my_shifts`, `my_upcoming_shifts` (`router-l0.ts:106-276`). Their tools (`hr.my_contract`, `documents.my_status`, `attendance.my_hours`, `hr.my_payslips`, `quality.my_inspections`, `assignments.list_mine`) declare no `audience` (only `SHIFT_STAFF` at `self-service.tools.ts:211`, `:976`, `daily-operations.tools.ts:433`). So every role is offered them. The manager sees the worker's labels.
  - Labels are English from the server and rendered without `t()`, so they stay English in a German UI. This is a related gap and is not fixed by the change below.
- **Fix approach (smallest, manifest only)**: add an optional `audience?: readonly ChatRole[]` to `L0Command` and filter in `commandManifest` alongside `offeredTo`. Set it on the `my_*` commands to the employee roles that actually hold those records (worker, checker, plus any manager who is also an employee). Do not change the tools' `audience`, which would also remove them from the L1 router and change what the model may call. Keep `permission` checks untouched: `chatbot-executor-authz.test.ts` requires manifest and executor to agree. Which chips a manager should have is an **owner decision**.
- **Touches**: backend chatbot orchestrator only. No mobile change. No locale change (labels still server-English; separate item).
- **Rollback**: revert the backend commit; chips return. No data change.
- **Regression test**: extend `backend/src/__tests__/chatbot-l0-manager-commands.test.ts`. Assert `commandManifest(as('MANAGER'))` excludes `my_contract`, `my_hours`, `my_documents`, `my_payslips`, and that the team chips remain. Keep the existing worker assertions. Without the fix all of the `my_*` ids are present for MANAGER. Per the chatbot handoff, also run `backend/scripts/chatbot-routing-check.ts` if any description text changes (none is proposed here).
- **Effort**: S for the filter; the chip list itself is an owner decision.

---

## MA-BC-2 · Broadcast toast says "Updated", not "Published"

- **Root cause**: `mobile/manager-app/src/app/requests/new-broadcast.tsx:89` `toast.show(t('fields.updated'), 'success')`. The key `requests.published` ("Published") already exists in shared, worker, checker and frontend English catalogues (verified).
- **Fix approach (smallest)**: change the key to `t('requests.published')`.
- **Touches**: manager-app only. **No catalogue change** (key exists in all four).
- **Rollback**: revert and ship the previous manager build.
- **Regression test**: new `mobile/manager-app/src/__tests__/new-broadcast-toast.test.tsx`. Mock `api.workRequests.createBroadcast` to resolve `{ id }`, submit the form, and assert `toast.show` is called with `t('requests.published')` (with `t` mocked to return keys). Without the fix the call uses `fields.updated`.
- **Effort**: S.

---

## APPLE-1 / APPLE-2 · Account deletion and privacy-policy entry points

- **Entry points (where the rows would go)**
  - Worker: `mobile/worker-app/src/app/(app)/profile.tsx`, the list-row block at roughly `:138-170` (documents, HR, leaderboard, marketplace, consent). Sign-out is at `:169-170`. Insert "Privacy policy" and "Delete account" before sign-out. Settings (`worker-app/src/app/settings.tsx`) holds only theme, language and reset-password, so it is the wrong place for these.
  - Manager: `mobile/manager-app/src/app/(app)/profile.tsx`. The export block is at `:113-130` (`ExportRow` at `:130`), sign-out at `:137`. `settings.tsx` is a redirect to profile.
  - Checker: `mobile/checker-app/src/app/(app)/profile.tsx`, `ListRow` block from `:113` (sign-out near the end). `checker-app/src/app/settings.tsx` holds reset-password and preferences only.
- **Privacy-policy URL**: none is defined in any app's constants or in the repo. `docs/09-mobile/APP_REVIEW_SUBMISSION.md:328` requires one to load without login. The URL must come from the owner; it must not be invented.
- **Backend endpoints that exist**
  - `POST /compliance/subject-rights-export` (`backend/src/modules/compliance/routes.ts:27`): self-scoped, returns an export bundle. Export only, not erasure.
  - `GET /retention/eligibility` (`backend/src/modules/retention/routes.ts:19`): self, read-only.
  - `DELETE /users/:user_id` (`backend/src/modules/users/routes.ts:114`, `users/service.ts:1457`): admin, manager, regional manager. Soft delete. It refuses self-deletion (`users/service.ts:1474`). It is not a self-service erasure path.
  - **No self-service account-deletion or erasure endpoint exists.** Apple 5.1.1(v) needs an in-app initiation path. Options, for the owner to choose: (a) a new self-scoped deletion-request endpoint (backend, needs approval, and the retention rules decide what is erased), or (b) an in-app row that opens a support request. Neither is designed here.
- **Touches**: profile screens in all three apps; the privacy URL constant; for option (a) a new backend endpoint. **Locales**: new row labels must be added to all four catalogues.
- **Rollback**: remove the rows and ship the previous build. A new endpoint is rolled back by reverting its commit.
- **Regression test**: once the URL and option are decided, a profile test asserting both rows render and the privacy row opens the configured URL, and the delete row routes to the chosen path. Without the entry points, the test fails on the missing text.
- **Effort**: S for the rows (given a URL); L for a self-service deletion endpoint with retention handling.

---

## Consent notice screen: what a redesign would touch (mapping only)

- **Data source**
  - Text: `backend/src/modules/consent/service.ts:47` `GERMAN_NOTICE_TEXT` (one plain string). `:127-128` maps all 13 supported languages to that German text. `:37` `CURRENT_NOTICE_VERSION = 'v1'`. `:186-202` `requestConsent` returns `{ consent_instance, notice_version, notice_content, language, rtl }`. `rtl` is true for `ar` and `ur` (`backend/src/modules/consent/types.ts:45`), so Arabic and Urdu users get German text laid out right-to-left.
  - Placeholders (`[Name / Funktion]`, `[datenschutz@…]`) are in section 2 of that text, per F-001.
  - Client type: `mobile/shared/src/types/api.ts:861-867` (`ConsentNotice`). Client call: `api.consent.requestNotice(instance, language?)` at `mobile/shared/src/lib/api.ts:1566-1568`. The gate calls it without a language (`worker-app/src/components/consent/ConsentGate.tsx:87`, same in checker `:87` and manager `:79`).
- **Components**
  - Worker: `worker-app/src/components/consent/ConsentGate.tsx` (258 lines; load at `:40-100`; render at `:207-255`, which holds the header, body, error card and `ConsentNoticeCard`). `ConsentNoticeCard.tsx` (89 lines; text rendered at `:28-35`, with a hard-coded English "Notice version:" at `:31`; Grant and Decline buttons; RTL style). `ConsentStatusCard.tsx` (103 lines; "Review notice" entry). `app/consent.tsx` (171 lines; the Profile-linked screen, which also handles withdrawal). `lib/consent-gate-decision.ts` (bypass logic, fail-open on unknown status), `lib/consent-status.ts`, `stores/consent-store.ts`.
  - Checker: the same set under `checker-app/src/components/consent/` (`ConsentGate.tsx` 268, `ConsentNoticeCard.tsx` 87, `ConsentStatusCard.tsx` 103), `app/consent.tsx` (166), `lib/consent-gate-decision.ts`, `lib/consent-status.ts`, `stores/consent-store.ts`.
  - Manager: `manager-app/src/components/consent/ConsentGate.tsx` (250), `ConsentNoticeCard.tsx` (86; "Notice version:" hard-coded at `:28`), `lib/consent-gate-decision.ts`. No `app/consent.tsx` route.
  - Shared: `mobile/shared/src/stores/consent-store.ts`, `mobile/shared/src/lib/api.ts` (consent client), `mobile/shared/src/types/api.ts` (types).
- **What a redesign touches**
  - A contract change, not only UI. The notice is one plain string rendered verbatim, so headings, collapsible sections and a sticky accept bar need structured sections from the server (or a documented parser, which would be fragile). That is an API change and needs approval (mobile authority rules).
  - The German-only text is contradicted by ADR-068 (per the review-consistency item). Translation needs a DPO-approved text first.
  - Locales: every new UI string ("Notice version", section labels, accept-bar copy) goes into all four catalogues.
  - Blocked on the DPO placeholder decision (F-001) before any copy is locked.
  - Effort: L.

---

## Summary of locale impact

| Item | New keys? | Action |
|---|---|---|
| APPLE-W1, CAL-1, APPLE-K1, APPLE-L1, MA-3, MA-BC-2 | none | catalogue unchanged |
| MA-2 | none | reuse `auth.*` keys |
| MA-11 | `hr.payslipStatus.REQUESTED/FULFILLED` | all four catalogues; check worker `hr.tsx` usage |
| APPLE-16 | only if the pre-prompt screen is built | all four |
| APPLE-1/2 | row labels, privacy copy | all four; URL needed from owner |
| Consent redesign | section and accept-bar strings | all four, after DPO text |

## Owner decisions needed

1. APPLE-W1: opt-in server `order` (recommended) versus changing the default (fixes old binaries, changes chatbot and web).
2. APPLE-K1: accept one forced sign-in per user at the update that ships the marker (recommended).
3. APPLE-L1: approve the native `app.json` splash change (needs a new build) and the `me()` timeout value.
4. MA-23: which `my_*` chips a manager should see.
5. APPLE-1: self-service deletion endpoint versus support-request row, and the privacy-policy URL.
6. Consent: DPO text decision before the redesign; approval for a structured notice contract.
