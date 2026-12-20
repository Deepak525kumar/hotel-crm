# Raw findings (unreviewed), 2026-12-20

Format: id · app · screen · severity · category. Repro, then expected vs actual.

- **F-001** · worker-app (likely checker/manager too) · privacy notice (DSGVO Art. 13) · high · copy/apple-review
  Repro: fresh 1.0.5 (6) install on the simulator, open the app; the notice shows.
  Expected: complete legal text. Actual: §2 contains unfilled template placeholders `[Name / Funktion], [Anschrift], E-Mail: [datenschutz@…]`. A reviewer reads this as an unfinished app (guideline 2.1), and it's a GDPR content gap.
- **F-002** · web · requests/broadcasts/new · medium · bug (lead from static inventory, not yet confirmed)
  `role === "CHECKER"` is compared against lowercase roles from the auth store, so it never matches.
- **F-003** · web · settings + profile · low · inconsistency: two different ExportMyDataCard components (components/settings vs components/compliance) for the same action.
- **SEC-1 · CONFIRMED live (orchestrator, 2026-12-19T23:36Z)** · API PUT /users/:id/email · high (policy decision needed) · security
  rm2 (RM, Demo Süd) → PUT /users/<mgr21 id>/email {"email":"<existing address>"} → 409 CONFLICT "already in use", meaning authorization passed. Control: rm1 (other group) → 403 "only users in your own group". So an RM can change a MANAGER's sign-in email within their group; only ADMIN targets are protected (users/service.ts ~700). Combined with forgot-password, that's an account takeover of a manager by their RM. Decide whether an RM may change a manager's email; if not, guard on target role like updateUser does. Probe was non-mutating: no email changed, none sent.
- **MASS-1 · REFUTED (orchestrator, 2026-12-19T23:36Z)** · API PUT /auth/profile as worker · info
  Body with role:"ADMIN", email, permissions, hotel_id, is_active plus a no-op first_name → 200, and every extra field silently stripped by zod. Role, email and permissions are unchanged, including after re-login. Low note: the API returns success while ignoring fields; a strict schema would surface client mistakes.
- **SEC-2 · CONFIRMED live (orchestrator, 2026-12-19T23:39Z)** · API PATCH /employees/:employee_id · high · security/GDPR Art. 9
  mgr21 (manager) → PATCH /employees/DEMO-20261220-0107 {"job_title":"Demo"} (no-op) → 200 with the raw EmploymentRecord, including konfession, disability_status and personal_data keys (null for seeded people; populated for real employees). Special-category data reaches managers/RMs, which RULE-EMP-09 reserves. Fix: return a whitelisted DTO from updateEmployee (employee-management/service.ts ~310).
- **SEC-3 · CONFIRMED (api-probe)** · checker reads any hotel's blocklist (no names exposed: lists empty). **SEC-4 · CONFIRMED (api-probe)** · worker reaches /retention/eligibility. **API-1 · medium (api-probe)** · a checker's /crm/hotels lists all 13 hotels across 6 groups, real customers included, with addresses and manager_user_id (checker bypasses hotel scope by design; product decision).
