# Scenario 01 — Worker / Checker Onboarding Happy Path

Verifies the core `ADR-065` gate: a Worker or Checker goes from creation to `ACTIVE` only
after document completeness **and** an approved contract, with scope assigned at the right
moment and never before.

**Preconditions:** Scenario 00 complete. A fresh worker user with **no** documents.

---

## Step 1 — Manager creates the employment record

```bash
MT=$(curl -s -X POST http://localhost:3001/api/v1/auth/login -H "Content-Type: application/json" \
  -d '{"email":"e2e-mgr@test.local","password":"E2EPass123!"}' \
  | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['access_token'])")

curl -s -X POST http://localhost:3001/api/v1/employees -H "Authorization: Bearer $MT" \
  -H "Content-Type: application/json" \
  -d '{"user_id":"<WORKER_USER_ID>","employee_id":"E2E-W-01",
       "job_title":"Housekeeper","start_date":"2026-09-01"}' | python3 -m json.tool
```

**PASS:**
- `status: "PENDING"`
- `hotel_group_id: null` **and** `primary_hotel_id: null` — no operational scope yet
  (`ADR-065` Decision 2)
- `target_hotel_group_id` auto-filled to the **creating manager's own group**
- `target_primary_hotel_id` auto-filled to the **creating manager's own hotel**
  (`ADR-065` §6 item 7)
- `work_permit_required: false` by default

**Regression note:** the route was once `requireRole('admin')` only, so a Manager got 403 here
and the whole Manager-initiated-creation feature was unreachable. Also verify a Manager
**cannot** create a `MANAGER`-role application (expect
`"Manager may only create applications for Worker and Checker roles"`).

## Step 2 — Submit before uploading documents (must be blocked)

**Submit as the applicant, not the manager.** The route rejects anyone else:
*"Only the applicant may submit their own application for review; no role may
submit on another user's behalf."* This scenario used to show `$MT` here and cost a
later run time to rediscover.

```bash
WT=$(curl -s -X POST http://localhost:3001/api/v1/auth/login -H "Content-Type: application/json" \
  -d '{"email":"e2e-worker1@test.local","password":"E2EPass123!"}' \
  | python3 -c "import sys,json; print(json.load(sys.stdin)['data']['access_token'])")

curl -s -X POST http://localhost:3001/api/v1/employees/E2E-W-01/submit-for-review \
  -H "Authorization: Bearer $WT"
```

Note the path segment is the **human-facing `employee_id`** (`EMP-…`/`E2E-W-01`), not
the `EmploymentRecord.id` cuid — passing the cuid returns `Employment record not found`.

**PASS:** `409 CONFLICT`, message naming **all six** missing categories:
`TAX_NUMBER, SOCIAL_SECURITY_NUMBER, HEALTH_INSURANCE, ID_CARD, PASSPORT, ADDRESS`.

**FAIL conditions:** message mentions `GENERAL` (the pre-`ADR-065` category, since removed),
or the submit succeeds, or `WORK_PERMIT` is listed while `work_permit_required` is false.

## Step 3 — Upload the six documents

Prefer the **real** endpoint (scenario 04 covers it fully). If S3 credentials are unavailable,
seed `WorkerDocument` rows via Prisma **and record that the real upload path was not exercised**.

```bash
curl -s "http://localhost:3001/api/v1/documents/workers/<WORKER_USER_ID>/documents/completeness" \
  -H "Authorization: Bearer $MT" | python3 -m json.tool
```

**PASS:** the response contains a **`categories`** map (per-category booleans) — the field is
`categories`, **not** `by_category`. A frontend that reads `by_category` crashes; that was a
real defect. Also expect `missing_categories`, `is_complete`, `document_count`.

## Step 4 — Submit for review (should now succeed)

```bash
curl -s -X POST http://localhost:3001/api/v1/employees/E2E-W-01/submit-for-review \
  -H "Authorization: Bearer $WT" | python3 -m json.tool
```

**Also verify the ID/passport rule here, not just on the completeness endpoint.**
`ID_CARD` **or** `PASSPORT` satisfies the identity requirement, and the submit gate
must agree with `getDocumentCompleteness` about that. Upload five documents with an
`ID_CARD` and no `PASSPORT`: `missing_categories` must be `[]`, `is_complete` true,
and this submit must get past the document check (it will then stop on the contract
requirement in Step 5, which is the expected next gate). If submit still complains
about a missing `PASSPORT` while completeness reports none, the two have diverged.

**PASS:** `status` stays `PENDING`; `submitted_for_review_at` becomes non-null (it is a
*sub-state* of PENDING, not a separate status). Scope fields still `null`.

## Step 5 — Approve without a signed contract (must be blocked)

```bash
curl -s -X POST http://localhost:3001/api/v1/employees/E2E-W-01/approve \
  -H "Authorization: Bearer $MT" -H "Content-Type: application/json" -d '{}'
```

**PASS:** `409 CONFLICT` — "does not have an approved contract (Active, Extended, or Permanent)".

Note this only fires when **no signed scan has been uploaded**. Since 2026-08-13, approving a
worker who HAS returned a signed contract confirms that contract as part of the approval (see
Step 6) — the previous behaviour, where approval required a manager to first confirm the
signature on a separate HR screen, made the Approve button dead for every application.

## Step 6 — Upload the signed contract as the applicant, then approve

Do **not** seed a Contract row directly for this step: seeding an `ACTIVE` contract skips
exactly the path that was broken. Upload the signed copy the way an applicant does — as a
`CONTRACT_SCAN` document on their own record (self-upload, RULE B):

**Corrected 2026-09-02:** the upload also requires `original_filename` and `mime_type` as
separate form fields — omitting either 422s with `"Required"` per field, independent of the
`file` part's own filename/content-type:

```bash
curl -s -X POST http://localhost:3001/api/v1/documents/workers/<WORKER_USER_ID>/documents \
  -H "Authorization: Bearer $WT" -F "category=CONTRACT_SCAN" \
  -F "original_filename=signed.pdf" -F "mime_type=application/pdf" -F "file=@signed.pdf"
```

**PASS at the data layer:** a `WorkerDocument` row with `category = CONTRACT_SCAN` and
`created_at >= Contract.created_at`. `Contract.scanned_document_id` is **still null** at this
point — that column is only written by the manager-upload path, and by confirmation. Reading
it as "has the applicant signed?" is the defect fixed on 2026-08-13.

`GET /hr/workers/<id>/contract-status` must now report `signed_scan_uploaded: true`. Then approve:

**Corrected 2026-08-24:** this line said `/contract`, which does not exist and returns a generic `404 Resource not found` — easy to misread as "the contract is missing" when the contract row is present and `PENDING`. `hr/routes.ts` exposes `contract-status`, `contract-download`, `contract-scan`, `contract-confirm`, `contract-extend`, `contract-lapse` — no bare `/contract`.

```bash
curl -s -X POST http://localhost:3001/api/v1/employees/E2E-W-01/approve \
  -H "Authorization: Bearer $MT" -H "Content-Type: application/json" -d '{}' | python3 -m json.tool
```

**PASS:** `status: "ACTIVE"`, **and** the contract is now `ACTIVE` with `confirmed_by_id` set
to the approving actor and `scanned_document_id` pointing at the applicant's uploaded document
— verify all three in the database, not from the approve response. `hotel_group_id` is resolved from the approving actor's own
scope for Worker/Checker (this is the **fused** path, deliberately unchanged by `ADR-065` —
see §3 item 6's final sentence). If the approver is an **Admin** with no scope and no explicit
`hotel_group_id` in the body, `null` here is **correct**, not a bug.

## Step 7 — Verify the status history

```ts
// scratch — delete after
const r = await prisma.employmentRecord.findUnique({
  where: { employee_id: 'E2E-W-01' },
  include: { status_history: { orderBy: { created_at: 'asc' } } },
});
console.log(r.status, r.version, r.status_history.map(h => `${h.from_status}->${h.to_status}`));
```

**PASS:** exactly **one** `PENDING -> ACTIVE` row; `version` incremented (≥2 after
submit+approve). Duplicate or impossible transitions indicate the concurrency bug from
scenario 05 has regressed.

## Step 8 — Checker parity

Repeat steps 1-7 with a `checker` user. Checker is the **same tier** as Worker: same approver
(Manager), same six-document checklist, same group-grain scope. Any behavioural difference is
a finding.

## Step 9 — The worker's HR screen matches the database (W-R2, 2026-12-20 traversal)

Use an account that went through Steps 1–7 of this scenario. **Do not use a demo-seed account.** A
production query on 2026-12-23 showed that only demo-seed accounts lack a contract and documents,
so a seed account does not test this step.

1. Read the worker's `Contract` row from Postgres. Note its `status`. It must be `ACTIVE`.
2. Open the worker's HR screen (the contract card).
   **PASS:** the contract status on screen is the same as the `status` read in step 1.
3. A person who is `ACTIVE` but has **no** `Contract` row must see "contract not in the app", not
   "No active contract" (fix C10, 2026-12-23). Do not create that case by deleting rows. If no such
   account exists, record this part as not run.

**FAIL:** the screen shows a different contract status from the database, or shows "No active
contract" for an active person with no contract row.

---

## Pass criteria summary

- [ ] Manager (not just Admin) can create a Worker/Checker record
- [ ] Manager **cannot** create a Manager-tier record
- [ ] `target_*` fields auto-fill from the creating manager's scope; operational scope stays null
- [ ] Submit blocked until all six documents exist; error names the correct categories
- [ ] Completeness response uses `categories`
- [ ] Approve blocked when no signed contract has been uploaded
- [ ] `signed_scan_uploaded` is true after the applicant's own CONTRACT_SCAN upload
- [ ] Approve confirms the pending contract (status ACTIVE, `confirmed_by_id` = approver,
      `scanned_document_id` = the applicant's document)
- [ ] Approve succeeds with one clean history row and an incremented `version`
- [ ] Checker behaves identically to Worker
- [ ] Worker HR screen contract status equals the `Contract` row in Postgres; no "No active contract" for an ACTIVE person with no contract row (Step 9, W-R2)

## Defects this scenario has caught

| Symptom | Root cause |
|---|---|
| Manager got 403 creating a Worker | Route was `requireRole('admin')`; service had no `manager` branch |
| Review Queue permanently empty for managers | `target_primary_hotel_id` was never populated at creation |
| Frontend `/onboarding` crashed | Frontend read `by_category`; backend sends `categories` |
| Worker activated with no documents/contract | Both gates were deleted in an earlier edit (caught by diff review) |
| `rehire()` bypassed the contract gate | Gate existed in `approve()` only |
| Approve button dead for every application | Approval required a contract confirmation that only existed on a separate HR screen the reviewer never visited |
| "Contract is uploaded" but UI said it was not | Every surface keyed on `Contract.scanned_document_id`, which the applicant's own upload path never writes |
