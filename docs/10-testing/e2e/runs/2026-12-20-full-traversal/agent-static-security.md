# Static authorization and IDOR review of backend routes (2026-12-20)

Read-only review. No code changed. Scope: every mounted route in `backend/src/modules/*/routes.ts` (mounted from `backend/src/routes/v1/index.ts`), with the handler services traced for the cases listed below. Role and token facts come from `backend/src/config/constants.ts` (`ROLE_PERMISSIONS`). Not every route was traced to the data layer; coverage gaps are listed at the end.

Method note: `requirePermission` returns early for any caller holding `admin:*` (`middleware/permissions.ts:42-52`), so ADMIN passes every token check.

## Findings

### SEC-1 · high · `backend/src/modules/users/service.ts:674-735` (`updateUserEmail`), route `backend/src/modules/users/routes.ts:108`
**What is wrong.** `PUT /users/:user_id/email` admits `admin` and `regional_manager`. For an RM, the only target check is `isWorkerInGroupScope(actorScope, userId)` (service.ts:717). That helper (`lib/scope.ts:122-139`) only asks whether the target's `EmploymentRecord.hotel_group_id` is in the RM's group. It does not look at the target's role. The only role guard in `updateUserEmail` is `actorRole !== 'admin' && user.role === 'ADMIN'`. By contrast, `updateUser` (service.ts:601-606) refuses non-admin edits to any account that is not WORKER or CHECKER, and the route comment (routes.ts:105-107) says email is "never a hotel-scoped manager". The two paths disagree, and the email path is the weaker one.
**Exploit (RM account).** RM R calls `PUT /api/v1/users/<hotel-manager-M-id>/email` with an attacker-controlled address. Then R or anyone calls `POST /auth/password-reset` for that address and sets a new password. The attacker is now logged in as hotel manager M, who can then read and change that hotel's workers, attendance and assignments. The same works against a WORKER or CHECKER in the group, and against another RM if that RM has an employment record in the group (not verified for RM targets).
**Confidence.** Confirmed by reading the code path. Not exercised at runtime. The manager-takeover case depends on M having an employment record with a `hotel_group_id`, which is the normal state for an activated manager.

### SEC-2 · high · `backend/src/modules/employee-management/service.ts:310` (`updateEmployee` returns raw record), route `employee-management/routes.ts:39-44`, controller `controller.ts:24-40`
**What is wrong.** `updateEmployee` ends with `return updated;`, where `updated` is the raw Prisma `employmentRecord.update` result with no `select`. Every other read path passes through `toGeneralProfile()`, which deletes `konfession` and `disability_status` (service.ts:61-68). The schema marks both fields as special-category (`prisma/schema.prisma:794-795`). `GET .../special-category/:field` is admin-only (routes.ts:56-59), and RULE-EMP-09 says the general profile serializer must be unable to reach them. This write response bypasses that rule.
**Exploit (scoped manager or RM account).** Manager M, scoped to hotel X's group, sends `PATCH /api/v1/employees/<employee_id>` with `{"job_title":"Housekeeper"}`. The gate is `requireRole(admin|manager|RM)` plus `employees:write`, and `assertLifecycleAuthority` admits an in-group record. The 200 response contains that worker's `konfession` and `disability_status`. Admin-only data is disclosed to a non-admin with no error.
**Confidence.** Confirmed by reading (return statement and Prisma default field selection). Not exercised at runtime.

### SEC-3 · high · `backend/src/modules/employee-management/routes.ts:161-166` (`GET /employees/hotels/:hotel_id/blocklist`), `service.ts:400-450` (`getBlocklist`), `middleware/permissions.ts:181-184`
**What is wrong.** The GET has `checkHotelAccess()` and `requirePermission('employees:read')` but no `requireRole`. `employees:read` is held by WORKER and CHECKER (constants.ts). `getBlocklist` takes `_actor` and never uses it, so there is no in-service scope check. The response includes `worker_name`, `employee_id`, `user_id` and the free-text `reason` for each blocked person. Who can reach it: a worker passes `checkHotelAccess` if they are on the roster for that hotel's group (`isWorkerEligibleForHotel`). A checker passes for every hotel, because `resolveHotelAccess` returns `{allowed:true}` for `checker` (permissions.ts:181-184).
**Exploit.** Worker W, rostered at hotel X, calls `GET /api/v1/employees/hotels/<X>/blocklist` and receives the names and removal reasons of colleagues blocked there. A checker calls the same route with any hotel id and gets the blocklist for the whole platform. The manager-only write routes at routes.ts:168-185 require `admin|manager|RM`, so only reads are exposed.
**Confidence.** Confirmed by reading the route, middleware and service. Not exercised at runtime.

### SEC-4 · low · `backend/src/modules/retention/routes.ts:19`, `retention/service.ts:222-250` (`checkEligibility`)
**What is wrong.** `GET /retention/eligibility` has no role or permission gate, so any authenticated caller can query it. With a `record_ref` it returns `not_found`, `eligible` or `not_eligible` plus `due_date` for that record in the category. It is an existence and retention-state oracle for any record reference.
**Exploit.** Worker W iterates likely `record_ref` values (for example, user or employee ids) and learns which records exist in a retention category and whether they are due for deletion. The data disclosed is metadata only.
**Confidence.** Confirmed by reading. What `record_ref` identifies in production is not verified.

### SEC-5 · low · `backend/src/modules/users/service.ts:1084` (`updateUserRole`)
**What is wrong.** The RM scope check is `if (!targetInScope && user.created_by_id !== actorId)`. The creator escape hatch is needed for PENDING applicants, who have no group yet. But it never expires. An RM who created a user keeps the right to change that user's role after the user has been moved into another group, and the `hotel_id` and `primary_hotel_id` checks at lines 1093-1100 are scoped to the RM only for the target hotel, not for the target's current group.
**Exploit.** RM R creates worker W in group G, then W is reassigned to group G2. R still calls `PUT /users/<W>/role` with `{"role":"MANAGER","hotel_id":"<a hotel in G>"}`. The role change and hotel assignment are accepted even though W is outside R's current scope.
**Confidence.** Confirmed by reading the condition. Not exercised at runtime.

### SEC-6 · low · route gate drift (no runtime bypass found)
- `backend/src/modules/users/routes.ts:101-103` says the role-assignment endpoint is "Admin-only", but the route admits `regional_manager` and `updateUserRole` (service.ts:1040-1050) implements an RM branch. The code matches the service design, but the comment and the ADR-030 D-4a summary do not. Someone reading the comment could wrongly conclude RMs cannot change roles.
- `backend/src/modules/crm/routes.ts:42` and `:44` list `manager` in `requireRoleFlagged(['admin','manager'], 'admin')`. MANAGER_PERMISSIONS has no `hotels:write`, so a manager is refused by the token check. Not exploitable, but the role list says managers may create and edit hotels when the gate really means admin-only.
**Confidence.** Confirmed by reading.

### SEC-7 · low · hygiene, no schema on HR bodies (`backend/src/modules/hr/controller.ts:8`, `:187`; `hr/service.ts:207-210`)
`POST /hr/contracts` and `POST /hr/payroll` pass `req.body` to the service with no zod schema. The service picks named fields, so no mass assignment was found. But `start_date` is string-concatenated into a `Date` without format checks, so malformed input yields a 500 or an invalid Date, not a rejected request. Add a schema.
**Confidence.** Confirmed by reading.

## Requested checks, by item

1. **requireRole, manager without regional_manager.** No list was found where RM should have the access and is missing. The only lists containing `manager` without RM are `crm/routes.ts:42,44` (inert, see SEC-6) and service-level `role === 'manager'` branches, which were checked: `users/service.ts:122` and `employee-management/service.ts:166,2208` handle RM correctly. Lists with RM but no manager are `users/routes.ts:103` and `:108`, which are intentional (SEC-1, SEC-6).
2. **requirePermission tokens.** Every token on a route was checked against the listed roles in ROLE_PERMISSIONS. No route was found where a listed role can never pass its token, except the inert `crm` hotels:write case (SEC-6). `users:profile:write-own` is held by all four base roles.
3. **IDOR.** Traced and found scoped or self-only: assignments `getById`/`update`, job-requests `getById`/`update`, attendance `getById`/`update`, quality `getVerification`/`getCheck`/`listChecksForAssignment`/`getVerificationPhotos`, documents `getDocument`/`deleteDocument`/`scopeWorkerReadRoute`, geo `getCheckin`, calendar `moveAbsence`/`deleteAbsence`, employee `assertVisibility`/`getProfileHistory`/`getSkills`/`getByUserId`, users `getUser`/`updateUser`/`deleteUser`, crm `getHotel`/`getHotelGroup`, rooms `listRoomsForAssignment`/`listRoomSuggestions`, housekeeping `board`/`assertManagerOf`. Findings: SEC-1, SEC-3, SEC-5.
4. **Mass assignment.** No update handler passes unvalidated input to Prisma. users `updateUser` (UpdateUserSchema, `role` stripped), `updateUserProfile` (`.strict()`), auth `updateProfile` (explicit fields), housekeeping (zod plus explicit fields), employee `updateEmployee` (explicit fields). Note SEC-7.
5. **Password hash and PII in lists.** No `password_hash`, token or `refresh_token` appears in any response path found. `toGeneralProfile` strips `password_hash`. Findings: SEC-2 (special-category fields in a write response) and SEC-3 (blocklist reasons).
6. **Frontend `role === "CHECKER"`** (`frontend/app/(protected)/requests/broadcasts/new/page.tsx:105`). Not a bug. The comparison is against the form's own `target_role`, which is the job-request enum `'WORKER' | 'CHECKER'` (backend `job-requests/types.ts:10`, validated by zod). It is not compared with the lowercase auth role. The page never reads `user.role`. The page's `JobDispatchPhase2WriteGate` (line 12) was not traced.

## Not traced (coverage gaps)

- `chatbot/` routes and tools (separate layer; handoff says gates are re-applied in tools).
- `reports/`, `notifications/`, `analytics/` services beyond the route gates, `geo` list filters, `hr` fulfil and contract-scan/confirm/lapse handlers, job-requests `list` filters, `rooms` `listRoomsForPicker`.
- `backend/src/lib/prod-demo.ts` (untracked, new) writes `password_hash` for demo logins. It is not mounted in routes. Check that it cannot run against production with the known demo password.

## Counts

high 3 (SEC-1, SEC-2, SEC-3) · medium 0 · low 4 (SEC-4, SEC-5, SEC-6, SEC-7)
