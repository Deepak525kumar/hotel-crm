import { z } from 'zod';
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { parseBackoffScheduleMs } from '../modules/notifications/outbox-backoff.js';
import { findBackendRoot } from '../lib/backend-root.js';

// --- Module-directory resolution that is safe in BOTH module formats ---------
//
// This repo is ESM at build/runtime (`"type": "module"`; `node dist/server.js`),
// where `__dirname` does not exist and `import.meta.url` is the correct way to
// locate a module. Under Jest, however, the entire test run is CommonJS: Jest
// only takes its native-ESM code path when the runner is started with
// `NODE_OPTIONS=--experimental-vm-modules`, which this project does not set (see
// `package.json` "test": "jest --forceExit"). Without that flag every module —
// including this one — goes through `jest-runtime`'s `requireModule`, which
// passes `supportsStaticESM: false` to the transformer. ts-jest then forces
// `module: CommonJS` for the file regardless of the `module: "ESNext"` in the
// inline tsconfig of the jest `transform` entry, and `import.meta` is a syntax
// error under CommonJS (TS1343).
//
// Writing `import.meta.url` literally in this file therefore breaks any test
// suite whose import graph reaches `config/env.ts` without mocking it.
//
// `process.argv[1]` is not usable here either: it points at the entrypoint, not
// at this module. Instead this resolves the backend root from `__dirname` when
// running as CommonJS (Jest), and otherwise walks up from the running
// entrypoint's directory looking for the `package.json` that marks the backend
// root — which is exactly the anchor the old `import.meta.url` computation was
// reaching for (`dist/config/env.js` -> `backend/`).
// Delegates to findBackendRoot(), which identifies this package by a marker
// file rather than by "has a package.json". The old walk started at
// process.argv[1], which under pm2 is pm2's ProcessContainer.js, so it
// resolved to pm2's own installation directory.
function backendRoot(): string {
  return findBackendRoot();
}


// Release-audit fix: `z.coerce.boolean()` coerces ANY non-empty string —
// including the literal string `"false"` and `"0"` — to `true` (it's
// `Boolean(str)`, not a parse of the string's meaning). Every one of this
// repo's 5 feature flags previously used it, so `FEATURE_RM_ROLE=false` in an
// env file silently ENABLED the flag rather than disabling it — the exact
// opposite of what an operator typing that line intends, with no error, no
// warning, nothing to signal the mistake. `strictBooleanFlag` instead parses
// the env var's actual textual meaning: `"true"`/`"1"` → true, `"false"`/`"0"`
// → false, unset → the given default, anything else → a validation error
// (fails startup loudly rather than silently guessing).
function strictBooleanFlag(defaultValue: boolean) {
  return z
    .string()
    .optional()
    .transform((val, ctx) => {
      if (val === undefined || val === '') return defaultValue;
      if (val === 'true' || val === '1') return true;
      if (val === 'false' || val === '0') return false;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `must be "true", "false", "1", "0", or unset — got ${JSON.stringify(val)}`,
      });
      return z.NEVER;
    });
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'staging', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3001),
  API_VERSION: z.string().default('v1'),

  // Database
  DATABASE_URL: z.string().url('Invalid DATABASE_URL'),

  // Prisma's connection pool size. NOT a cosmetic tunable: left unset, Prisma
  // defaults to `physical_cpus * 2 + 1`, which on the 2-vCPU production host
  // is FIVE. A 600-client load test against production measured exactly that
  // -- DatabaseConnections peaked at 5 while RDS sat at 8% CPU and 181
  // max_connections. The pool, not the hardware, was the ceiling: every
  // request beyond five concurrent queries queued, which is what pushed p99
  // from 470ms to 3513ms and produced the ECONNRESETs at the tail.
  //
  // 15 is deliberately conservative against `max_connections = 181`: three
  // pm2 processes hold Prisma clients, so the worst case is ~45 connections,
  // a quarter of the server's limit, leaving room for psql sessions, the
  // Multi-AZ standby's own overhead, and a second app process during a
  // rolling restart. Raising this trades RDS memory (each backend connection
  // costs ~10MB there) for query concurrency -- measure FreeableMemory before
  // going higher.
  DATABASE_POOL_SIZE: z.coerce.number().int().positive().max(100).default(15),

  // How long a request waits for a free pool slot before Prisma throws
  // P2024. Prisma's own default is 10s; kept explicit because this value and
  // DATABASE_POOL_SIZE are only meaningful as a pair -- a large pool with a
  // short timeout and a small pool with a long one fail in different ways,
  // and a reader changing one needs to see the other.
  DATABASE_POOL_TIMEOUT_S: z.coerce.number().int().positive().default(10),

  // Redis (optional for MVP)
  REDIS_URL: z.string().optional(),

  // JWT
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  // SECURITY (OQ-AUTH-04): dedicated secret is mandatory — no fallback to
  // JWT_SECRET. Reusing the access-token secret for refresh tokens means a
  // leaked access secret (e.g. via an access-token verification oracle)
  // also forges long-lived refresh tokens. Fail closed at startup instead.
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  // ADR-031 D-4 (PR-5): 1h -> 15m. With request-time revocation live,
  // token_generation is the primary revocation mechanism; TTL is now
  // defense-in-depth rather than the platform's only expiry guarantee, so
  // it can be shortened without weakening the previous behavior.
  JWT_ACCESS_EXPIRY: z.string().default('15m'),
  // Sessions are intended to persist like a consumer app's: a worker who uses
  // the app stays signed in indefinitely, and is signed out only by an event
  // that MEANS "sign out", never by the calendar.
  //
  // This is the single knob controlling all three places a refresh lifetime
  // appears -- the signed refresh JWT (lib/jwt.ts), the browser cookie's
  // maxAge (lib/cookies.ts) and the Session row's `expires_at`
  // (auth/service.ts's sessionLifetimeMs). Those had drifted: the row was
  // hardcoded to 7 days regardless of this value.
  //
  // The window SLIDES -- refreshToken() reissues and re-dates the row on
  // every refresh, and the apps refresh on launch -- so this is an
  // INACTIVITY timeout, not a session cap. At 365d it takes a full year of
  // never opening the app to be logged out.
  //
  // Deliberately finite rather than infinite. Revocation does not depend on
  // it (see below), but a bound means an abandoned device's token stops
  // working eventually, and SessionSweepJob can still reclaim dead rows --
  // with no expiry the Session table would grow forever, the exact unbounded
  // -growth problem PlatformTableSweepJob was written to fix elsewhere.
  //
  // What signs a user out, all independent of this value and all immediate:
  // password reset (deletes every Session row + bumps token_generation),
  // logout (one session, or all), account soft-delete, deactivation, archive,
  // role change and employment termination (all bump token_generation, which
  // middleware/auth.ts verifies on EVERY request per ADR-031 D-2/D-4), and
  // refreshToken()'s own live `is_active`/`deleted_at` check.
  JWT_REFRESH_EXPIRY: z.string().default('365d'),

  // APNs (PATCH-05: base64 encoded private key)
  APNS_PRIVATE_KEY_BASE64: z.string().optional(),

  // Logging
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  // CORS
  CORS_ORIGIN: z.string().default('http://localhost:3000'),

  // Security #4 (2026-08-09): httpOnly auth cookies for the web frontend,
  // set alongside the existing bearer-token body response (mobile is
  // unaffected -- see lib/cookies.ts). Host-only cookie by default (no
  // Domain attribute set) is correct today since the browser only ever
  // talks to the same-origin Next.js proxy; reserved for a future
  // multi-subdomain deploy, not read anywhere yet.
  COOKIE_DOMAIN: z.string().optional(),

  // File Storage (AWS S3)
  AWS_REGION: z.string().default('eu-central-1'),
  S3_BUCKET: z.string().optional(),
  S3_BUCKET_BACKUPS: z.string().optional(),
  // Static credentials are optional: prefer the EC2 instance role in deployed
  // environments. The AWS SDK falls back to the instance role when these are unset.
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),

  // Email (Epic 7 PR 7.4, ADR-029: EMAIL transport, carries forward
  // MIG-GAP-11's secret-storage/least-privilege requirement). Provider API
  // keys are plain env vars, matching the existing JWT_SECRET/
  // APNS_PRIVATE_KEY_BASE64 precedent -- no secrets-manager mechanism exists
  // in this repo to reuse or invent. Scope each key to mail-send only at the
  // provider; never log a key value.
  EMAIL_SERVICE: z.enum(['sendgrid', 'resend']).optional(),
  SENDGRID_API_KEY: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM_ADDRESS: z.string().email().optional(),
  // Never email these domains (D12, 2026-12-20). Unset = the built-in default
  // in outbox-transport.ts (demo.com,*.invalid); "" = suppress nothing.
  EMAIL_SUPPRESSED_DOMAINS: z.string().optional(),

  // Notifications: APNs (ES256 JWT provider auth) + FCM (Epic 7 PR 7.5,
  // ADR-029 §4). Same secret-storage/least-privilege posture as the email
  // config above (MIG-GAP-11 carryover): plain env vars, never logged, keys
  // scoped to push-send only at the provider.
  APNS_KEY_ID: z.string().optional(),
  APNS_TEAM_ID: z.string().optional(),
  // Per-app APNs topics (Epic 7 PR 7.8). APNs requires `apns-topic` to equal
  // the bundle ID of the app that minted the device token, and the two mobile
  // apps have distinct bundle IDs — so there is one topic per app, selected at
  // delivery time from PushToken.app. These replace the former single
  // APNS_BUNDLE_ID, which could only ever be correct for one of the two apps.
  // The signing key itself stays shared: an APNs auth key is team-scoped, so
  // one key and one cached JWT serve both topics.
  APNS_BUNDLE_ID_WORKER: z.string().optional(),
  APNS_BUNDLE_ID_CHECKER: z.string().optional(),
  // The manager app (2026-09-22). Optional like the other two: a deployment
  // that has not yet provisioned the manager app's APNs key still delivers to
  // the apps it has configured, rather than failing closed for all three.
  APNS_BUNDLE_ID_MANAGER: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().optional(),
  // Base64-encoded Firebase service-account JSON key. Required for FCM HTTP
  // v1 (the only current, non-deprecated FCM API): sends use a short-lived
  // OAuth2 access token obtained by exchanging a self-signed JWT for this
  // service account, not a static server key. FIREBASE_PROJECT_ID alone is
  // insufficient for v1 auth.
  FIREBASE_SERVICE_ACCOUNT_KEY_BASE64: z.string().optional(),

  // Sentry (error tracking)
  SENTRY_DSN: z.string().optional(),

  // Frontend URL (for CORS, email links, etc)
  FRONTEND_URL: z.string().optional(),

  // Pivot cutover feature flag (S0-4): toggles the dispatch model between the
  // legacy marketplace (worker applications) and the new direct-dispatch
  // (broadcast/assignment) flow. See docs/00-foundations/PIVOT_DESIGN_DOCUMENT.md.
  PIVOT_MODE: z.enum(['marketplace', 'direct_dispatch']).default('marketplace'),

  // Employment-record module cutover flag (Epic 5 PR 5.6, SPEC-EMP-001).
  // Defaults FALSE: the new employee-management routes 404 until explicitly
  // enabled, per ADR-024 D3's "both-off = current behavior" posture.
  FEATURE_EMPLOYMENT_RECORD: strictBooleanFlag(false),

  // RULE-CONSENT-01 daily-access-gate enforcement. Blocks every non-admin API
  // call until that user has granted today's consent.
  //
  // Default ON (owner decision, 2026-08-18): this ships as part of the first
  // version, so there is no older, gate-unaware client already in the field to
  // strand on a 403 it cannot act on -- the concern that would otherwise force
  // a staged rollout. Every client in this release renders the notice.
  //
  // Set FEATURE_CONSENT_GATE=false to disable; CONSENT_GATE_ROLES narrows it
  // without disabling. See docs/04-implementation/CONSENT_GATE_ROLLOUT.md.
  //
  // strictBooleanFlag, not z.coerce.boolean(), is load-bearing here -- that
  // helper exists because coercion turned the string "false" into true, and
  // for this flag specifically that bug would mean being unable to turn the
  // gate off during an incident.
  FEATURE_CONSENT_GATE: strictBooleanFlag(true),

  // Narrower kill switch than the flag itself: the roles the gate applies to.
  // Lets an operator drop `manager,regional_manager` under fire, keeping the
  // worker-facing GDPR obligation live while unblocking the people who
  // administer the system. `admin` is never gated regardless of this value --
  // an unrecoverable platform needs someone left who can fix it.
  CONSENT_GATE_ROLES: z
    .string()
    .default('worker,checker,manager,regional_manager')
    .transform((v) =>
      v
        .split(',')
        .map((r) => r.trim().toLowerCase())
        .filter((r) => r.length > 0 && r !== 'admin')
    ),

  // Regional Manager role cutover flag (ADR-030 §6 PR-2, D-6).
  // Defaults FALSE: the REGIONAL_MANAGER enum value exists (M-1, additive and
  // irreversible) but M-3's promotion of existing group-associated managers
  // does not run, and no route reads the token, until this is enabled — the
  // "both-off = current behavior" posture. Must not be enabled in production
  // before PR-3 ships (ADR-030 §6 ordering constraint: the mobile/frontend
  // role-union widening and the hotel-group RM-picker fix, F-3).
  FEATURE_RM_ROLE: strictBooleanFlag(false),

  // GD-02/GD-03 capability-matrix cutover flag (ADR-030 §6 PR-5).
  // Defaults FALSE: while off, hotel-groups routes keep requiring the legacy
  // `hotels:read`/`hotels:write` tokens (not the new `hotel_groups:read`/
  // `hotel_groups:write` split, D-9) and `PUT /users/:id` keeps accepting the
  // legacy combined profile+role body (not the D-4a split) — matching
  // "both-off = current behavior". Historical note: at ADR-030's ratification,
  // permissions were stored (not derived), so enabling this flag was a
  // prerequisite for its M-2 backfill (scripts/role-permissions-backfill.ts)
  // to do anything meaningful. ADR-031 subsequently made permissions
  // request-time-derived from ROLE_PERMISSIONS and retired that backfill
  // script (PR-7) — this flag's own legacy-token-vs-split-token behavior is
  // unaffected and still gates independently.
  FEATURE_GD02_MATRIX: strictBooleanFlag(false),

  // ADR-031 §7 PR-7: FEATURE_DERIVED_PERMISSIONS and
  // FEATURE_TOKEN_GENERATION_ENFORCEMENT (formerly here) are retired — both
  // cutovers are complete and unconditional in middleware/auth.ts.

  // Job Dispatch Phase 2 cutover flag (Epic 9 PR 9.5, TREQ-001/MIG-GAP-03).
  // Defaults FALSE. Gates the new POST/GET /assignments/calendar-entries
  // routes only — while off, those routes 404 (fall through), matching the
  // "both-off = current behavior" posture every prior epic flag has used.
  FEATURE_JOBDISPATCH_PHASE2: strictBooleanFlag(false),

  // ---------------------------------------------------------------------------
  // Platform Worker / Transactional Outbox (ADR-029, GD-01 — Epic 7 PR 7.2).
  // Config-driven per ADR-029 §6/§8: the values below are the initial
  // deployment defaults, changeable without a code change.
  // ---------------------------------------------------------------------------
  // Poll interval for the outbox drain loop (ADR-029 §8: default 5s).
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
  // Max OutboxEvent rows claimed per batch by a single FOR UPDATE SKIP LOCKED claim.
  OUTBOX_CLAIM_BATCH_SIZE: z.coerce.number().int().positive().default(20),
  // Exponential-backoff schedule as a comma-separated list of millisecond delays
  // (ADR-029 §6 default: 1m, 5m, 15m, 1h). Its length also sets the retry count:
  // once a row has failed more times than there are entries here, it is
  // dead-lettered. Parsed into a positive-int array; an empty/invalid entry fails
  // startup validation (fail-closed) rather than silently dropping retries.
  OUTBOX_BACKOFF_SCHEDULE_MS: z
    .string()
    .default('60000,300000,900000,3600000')
    .transform((raw, ctx) => {
      try {
        return parseBackoffScheduleMs(raw);
      } catch (error) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: error instanceof Error ? error.message : 'invalid backoff schedule',
        });
        return z.NEVER;
      }
    }),
  // How long a row may sit in PROCESSING before the worker treats it as
  // abandoned (a worker crashed mid-delivery) and reclaims it — the visibility
  // timeout that preserves at-least-once delivery (ADR-029 §7). Must exceed a
  // realistic single-delivery duration; handlers are idempotent so an occasional
  // reclaim-and-retry of an already-sent row is safe.
  OUTBOX_PROCESSING_TIMEOUT_MS: z.coerce.number().int().positive().default(300000),

  // ADR-031 D-5 (PR-6): Session/PasswordResetToken sweep job on the Platform
  // Worker. Config-driven per the same ADR-029 §6/§8 convention — the values
  // below are the initial deployment defaults, changeable without a code
  // change. Default interval: hourly.
  SESSION_SWEEP_INTERVAL_MS: z.coerce.number().int().positive().default(3600000),
  // Bounded per-run delete batch size, so a large first run (or a backlog
  // after downtime) cannot lock either table (D-5).
  SESSION_SWEEP_BATCH_SIZE: z.coerce.number().int().positive().default(500),
  // Hard cap on batches deleted per table per run (performance-review
  // finding: this directly bounds per-tick work alongside batch size, so it
  // must be adjustable without a code change if the pre-existing,
  // never-swept backlog on first deploy turns out to need faster
  // convergence than the default allows).
  SESSION_SWEEP_MAX_BATCHES_PER_RUN: z.coerce.number().int().positive().default(50),

  // GD-14/OD-GEO-002 (SPEC-GEO-001): WorkerGeoCheckin 6-month hard-delete
  // retention sweep on the Platform Worker, same config-driven convention as
  // the session sweep above. Default interval: daily (this data ages out
  // over months, not hours, so a tighter poll than SESSION_SWEEP's hourly
  // default isn't warranted).
  GEO_RETENTION_SWEEP_INTERVAL_MS: z.coerce.number().int().positive().default(86400000),

  // ADR-069 / CRR §14: how often the 20-minute rework escalation is checked.
  // 60s, not 20 minutes: the deadline is 20 minutes, so polling at the same
  // period would make the actual escalation land anywhere from 20 to 40
  // minutes late. A one-minute tick bounds the overshoot to a minute, and the
  // query is a single indexed lookup that usually matches nothing.
  REWORK_ESCALATION_INTERVAL_MS: z.coerce.number().int().positive().default(60000),
  REWORK_ESCALATION_BATCH_SIZE: z.coerce.number().int().positive().default(50),
  // The end-of-shift inspection digest. The interval is how often the job
  // looks; QUIET_PERIOD_MS in the job is how long a shift must be quiet before
  // it is summarized, and that is the number that decides how late the digest
  // feels to a worker.
  INSPECTION_DIGEST_INTERVAL_MS: z.coerce.number().int().positive().default(60000),
  INSPECTION_DIGEST_BATCH_SIZE: z.coerce.number().int().positive().default(50),
  // The 3-day rework write-off. Hourly is enough: the deadline is measured in
  // days, and a job that scans every minute for a three-day condition is pure
  // load.
  REWORK_EXPIRY_INTERVAL_MS: z.coerce.number().int().positive().default(3600000),
  REWORK_EXPIRY_BATCH_SIZE: z.coerce.number().int().positive().default(50),
  // App Store demo hotel only (demo-occupancy-job.ts): unset = job not
  // registered. Never set this to a real hotel -- it invents occupancy.
  DEMO_OCCUPANCY_HOTEL_ID: z.string().min(1).optional(),
  // 15 min: a new Berlin day is picked up shortly after midnight, and a run
  // that finds every room already set does one read and nothing else.
  DEMO_OCCUPANCY_INTERVAL_MS: z.coerce.number().int().positive().default(900000),
  GEO_RETENTION_SWEEP_BATCH_SIZE: z.coerce.number().int().positive().default(500),
  GEO_RETENTION_SWEEP_MAX_BATCHES_PER_RUN: z.coerce.number().int().positive().default(50),

  // SPEC-RETENTION-001@0.2.0 REVIEW, PR 3 of 5: the generic RetentionLog
  // sweep (REQ-RETENTION-016, RULE-RETENTION-04), same config-driven
  // convention as the sweep jobs above. Default interval: daily, same
  // rationale as GEO_RETENTION_SWEEP -- this data ages out over months/
  // years, not hours.
  // Age-based pruning for Notification and AuditLog (2026-09-04). Nothing
  // deleted from either table before this: both are written on essentially
  // every user action, so at 500 daily workers they were the two
  // fastest-growing tables with no ceiling. See
  // retention/platform-table-sweep-job.ts for why this is NOT the deferred
  // OD-RETENTION-10 cross-module mechanism.
  //
  // Daily by default: this is a slow-moving policy, and a table that has
  // never been pruned should not be swept aggressively on a 1.9 GB host.
  PLATFORM_TABLE_SWEEP_INTERVAL_MS: z.coerce.number().int().positive().default(86400000),
  PLATFORM_TABLE_SWEEP_BATCH_SIZE: z.coerce.number().int().positive().default(500),
  PLATFORM_TABLE_SWEEP_MAX_BATCHES_PER_RUN: z.coerce.number().int().positive().default(50),
  // Tier 2 (CRR §25 / ADR-033): 5 years for general personal/profile data.
  // 1825 = 5 * 365.
  //
  // This is a POLICY figure, not a capacity one. It was previously 90 days,
  // chosen to keep the table small, which under-retained by a factor of
  // twenty against a ratified retention tier. Do not shorten it to control
  // table size -- that is what produced the original defect.
  PLATFORM_NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().positive().default(1825),

  // Operational payroll evidence -- WorkerAssignment and everything that
  // cascades from it (Attendance, RoomLog, QualityVerification). Ten years,
  // per the owner decision of 2026-09-08 and the German commercial/tax
  // retention norm for payroll-relevant records: these rows are what a wage
  // dispute or a tax audit would be settled from.
  //
  // 3653 = 10 years including leap days. Expressed in days like every other
  // window here, and NOT to be shortened for capacity reasons -- that is the
  // exact mistake ADR-033 already had to correct once (see
  // platform-table-sweep-job.ts).
  //
  // OD-RETENTION-01 (tax-advisor sign-off) remains open and is tracked
  // separately; ten years is the conservative choice pending it, because
  // keeping records too long is a storage-limitation finding while deleting
  // them too early is an unanswerable audit.
  PLATFORM_OPERATIONAL_RETENTION_DAYS: z.coerce.number().int().positive().default(3653),

  // AuditLog ARCHIVAL, not retention. ADR-033 excludes AuditLog from all three
  // tiers and requires it retained indefinitely; this moves old rows to
  // durable object storage so "indefinitely" does not have to mean "in
  // Postgres forever". Nothing is deleted until the archive is read back and
  // verified, and the job refuses to run at all without real storage.
  //
  // Two years keeps the hot table covering the window investigations actually
  // use, while anything older stays retrievable from the archive.
  AUDIT_ARCHIVE_AFTER_DAYS: z.coerce.number().int().positive().default(730),
  AUDIT_ARCHIVE_INTERVAL_MS: z.coerce.number().int().positive().default(86400000),
  AUDIT_ARCHIVE_BATCH_SIZE: z.coerce.number().int().positive().max(5000).default(1000),

  // PLATFORM_AUDIT_LOG_RETENTION_DAYS was REMOVED (2026-09-04). ADR-033
  // excludes AuditLog from all three tiers and retains it INDEFINITELY: it is
  // the platform's own accountability record under CRR §30, and deleting it
  // on the same clock as the data it describes would defeat its purpose. A
  // configurable retention window for it should not exist, because no value
  // is correct -- its presence invited the 365-day default that violated the
  // ADR.
  
  RETENTION_SWEEP_INTERVAL_MS: z.coerce.number().int().positive().default(86400000),
  RETENTION_SWEEP_BATCH_SIZE: z.coerce.number().int().positive().default(500),
  RETENTION_SWEEP_MAX_BATCHES_PER_RUN: z.coerce.number().int().positive().default(50),

  // Epic 9 PR 9.10 (TREQ-006/TRULE-005, MIG-GAP-09): broadcast JobRequest
  // 6h auto-close job on the Platform Worker, same config-driven convention
  // as the two sweep jobs above. A tighter poll than SESSION_SWEEP's hourly
  // default is warranted -- TREQ-006's 6h window is itself short, so a
  // broadcast could otherwise sit unfilled-but-past-due for up to an hour
  // before this job notices.
  JOB_REQUEST_AUTO_CLOSE_INTERVAL_MS: z.coerce.number().int().positive().default(900000),
  // TREQ-006: "auto-closes 6 hours after creation" -- confirmed authority,
  // not itself configuration, but exposed as a default-6h env var (not a
  // hardcoded literal) for the same operational-adjustability reason every
  // other scheduled-job parameter here is.
  JOB_REQUEST_AUTO_CLOSE_AFTER_MS: z.coerce.number().int().positive().default(21600000),
  JOB_REQUEST_AUTO_CLOSE_BATCH_SIZE: z.coerce.number().int().positive().default(100),

  // HR implementation PR 5 (IF-HR-ContractExpiryReminder, RULE-HR-07): a
  // daily sweep is sufficient granularity for a 1yr/2yr reminder mark (unlike
  // JOB_REQUEST_AUTO_CLOSE's 6h window, which needs sub-hourly polling to
  // notice in time) -- same config-driven convention as every other
  // scheduled job above.
  HR_CONTRACT_EXPIRY_REMINDER_INTERVAL_MS: z.coerce.number().int().positive().default(86400000),
  HR_CONTRACT_EXPIRY_REMINDER_BATCH_SIZE: z.coerce.number().int().positive().default(100),

  // ADR-041 (2026-07-28, OD-HR-09): payslip-request escalation after 3
  // business days unfulfilled -- "3 business days" is confirmed authority
  // (ADR-041), not itself configuration, but exposed as a default env var
  // (not a hardcoded literal) for the same operational-adjustability reason
  // every other scheduled-job threshold here is. A daily sweep is sufficient
  // granularity for a multi-day threshold.
  HR_PAYSLIP_ESCALATION_INTERVAL_MS: z.coerce.number().int().positive().default(86400000),
  // 3 calendar days (259200000ms), a deliberate approximation of ADR-041's
  // "3 business days" -- a real business-day calculation needs a holiday
  // calendar CRR/PDD never specify, and no such calendar exists elsewhere in
  // this codebase; the calendar-day default is configurable, not a silent
  // narrowing of the confirmed requirement.
  HR_PAYSLIP_ESCALATION_AFTER_MS: z.coerce.number().int().positive().default(259200000),
  HR_PAYSLIP_ESCALATION_BATCH_SIZE: z.coerce.number().int().positive().default(100),

  // Deferred-bug batch (2026-08-07): workers could previously check in an
  // unbounded amount of time before their shift. RULE-002 (early arrival
  // still resolves PRESENT, not LATE) is preserved inside this window --
  // only arrivals earlier than the window are rejected. User-specified
  // default of 2 hours, exposed as a configurable env var rather than a
  // hardcoded literal, matching this file's convention for every other
  // business-rule threshold.
  ATTENDANCE_EARLY_CHECK_IN_GRACE_MINUTES: z.coerce.number().int().positive().default(120),
  
  // Bug 14: Implement a configurable grace period for tardiness.
  ATTENDANCE_TARDY_GRACE_MINUTES: z.coerce.number().int().nonnegative().default(15),

  // SPEC-AUTH-001 TREQ-AUTH-007 (2026-08-08): "N consecutive failed logins
  // for an account -> the responsible manager is notified". The spec leaves
  // N unspecified, so it is a named, configurable threshold here rather than
  // a magic number, matching this file's convention for every other
  // business-rule threshold. 5 is a conventional default -- high enough that
  // ordinary typos don't page anyone, low enough to surface a real
  // credential-guessing attempt.
  //
  // This is a NOTIFICATION threshold, never a lockout threshold
  // (TRULE-AUTH-002: "notify and never block"). Crossing it must not affect
  // whether a subsequent login is accepted.
  AUTH_FAILED_LOGIN_NOTIFY_THRESHOLD: z.coerce.number().int().positive().default(5),

  // ADR-070 (2026-08-21): per-account login throttle, defense-in-depth
  // alongside the Nginx edge's IP-keyed rate limiting (which a distributed,
  // many-IPs-one-account attacker bypasses). Deliberately set above
  // AUTH_FAILED_LOGIN_NOTIFY_THRESHOLD so the manager notification always
  // fires first, unaffected -- throttling only engages if the attack
  // continues past that point. UNLIKE the notify threshold, crossing this
  // one DOES temporarily block further attempts (see ADR-070 §3 for why
  // this is throttling, not the lockout TREQ-AUTH-007 rules out).
  AUTH_LOGIN_THROTTLE_THRESHOLD: z.coerce.number().int().positive().default(10),
  // Fixed window, not exponential backoff (ADR-070 §5 Non-goals) -- 15
  // minutes is long enough to make sustained guessing impractical and short
  // enough that a legitimate user who forgot their password isn't locked
  // out for an unreasonable stretch.
  AUTH_LOGIN_THROTTLE_DURATION_MS: z.coerce.number().int().positive().default(900000),

  // IP-keyed rate limiting on /auth/login and /auth/password-reset*
  // (2026-09-03, closing security-audit item #6: "no rate limiting anywhere
  // in app.ts"). ADR-070's own comment above assumes this layer already
  // exists at the Nginx edge -- verified directly against the production
  // host that it does not: nginx there serves only the daiwi/version-control
  // app, and the hotel-crm API (this backend) is reached directly by both
  // the web proxy rewrite and every mobile client, with nothing in front of
  // it. ADR-070's per-account throttle has a stated blind spot -- "a
  // distributed, many-IPs-one-account attacker bypasses" it -- but the
  // inverse gap was equally real and had NO defense at all: many accounts
  // sprayed from ONE ip, and password-reset (which ADR-070 never covers)
  // hit at any rate. Same 15-minute window as ADR-070 for one shared mental
  // model of "how long does a violation cost you here."
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  // Deliberately more generous than the reset limit below: ADR-070's
  // per-account lock already bounds a single-account attack tightly (10
  // attempts). This layer's job is the pattern ADR-070 cannot see --
  // many different accounts from one IP -- so it can afford to be generous
  // enough that a shared office/NAT IP with several people logging in
  // within the same 15 minutes is never caught by accident.
  AUTH_LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  // Tighter: password-reset has no per-account throttle at all (nothing
  // else bounds it), and a cheap, unauthenticated request is also an
  // email-bombing vector against whichever address is supplied -- the
  // request succeeds (200) regardless of whether the account exists, per
  // the same account-enumeration-avoidance posture login() uses.
  AUTH_PASSWORD_RESET_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),

  // Default 15 minutes sweep for expired assignments to NO_SHOW.
  ASSIGNMENT_NO_SHOW_INTERVAL_MS: z.coerce.number().int().positive().default(900000), // 15 mins
  // Grace period before marking a shift as NO_SHOW (default 2 hours past shift end time)
  ASSIGNMENT_NO_SHOW_GRACE_PERIOD_MS: z.coerce.number().int().positive().default(7200000), // 2 hours

  // Default 5 minutes: how often sweepShiftReminders() checks for CONFIRMED
  // shifts starting within its own 70-minute lookahead window. Was hardcoded
  // in worker.ts before -- every sibling scheduled job's interval is
  // env-driven; this is the one exception, and an untunable one (a redeploy,
  // not a config change, was the only way to adjust it).
  SHIFT_REMINDER_INTERVAL_MS: z.coerce.number().int().positive().default(300000), // 5 mins
  // -------------------------------------------------------------------------
  // SPEC-CHATBOT-001 (ADR-013, ADR-053) — scaffold cutover flag. Defaults
  // FALSE: while off, `/chatbot` routes fall through to the 404 handler,
  // matching this repo's "both-off = current behavior" posture (same shape
  // as FEATURE_EMPLOYMENT_RECORD). strictBooleanFlag, not z.coerce.boolean(),
  // for the same reason as every other flag in this file — a kill switch
  // must not silently invert on `FEATURE_CHATBOT=false`.
  //
  // No LLM provider is wired at this stage (no CHATBOT_PROVIDER/model config
  // below) — this flag currently gates only the module scaffold, the
  // authorization boundary, and one real read-only tool exercised without
  // any AI call. Provider config is added when Step 5 of the integration
  // plan (wiring the model) actually happens.
  // -------------------------------------------------------------------------
  FEATURE_CHATBOT: strictBooleanFlag(false),
  // Room board (ADR-076). NOT a route gate -- /housekeeping is always mounted
  // so managers can enter room lists before the cutover. It tells the apps,
  // via GET /api/v1/features, whether to show the board or the previous
  // screens: the server-side kill switch for a mobile flow that has no OTA
  // and cannot otherwise be rolled back (docs/ops/ROLLBACK.md, "Mobile").
  FEATURE_ROOM_BOARD: strictBooleanFlag(false),

  // REQ-CHAT-004: hard monthly token budget cap, config-stored. Not read
  // anywhere yet (no provider is wired) — present now so ChatbotBudgetCounter
  // and its guard can be exercised in tests ahead of Step 5.
  // REQ-CHAT-004: hard monthly ceiling on spend across the whole platform.
  //
  // SIZED FROM A COST, NOT A ROUND NUMBER. Verified Bedrock rates for
  // eu-central-1 (from the model's own agreement rate card, 2026-09-04) are
  // $1.10 per million input tokens and $5.50 per million output for
  // Haiku 4.5 via the EU-resident `eu.` profile. At the ~5:1 input:output
  // ratio a tool-calling assistant produces, a mixed million tokens costs
  // roughly $1.83, so 25M/month is about $46 -- a deliberate, statable
  // monthly ceiling rather than a number nobody can price. It also sits
  // ~40% above the ~18M/month projected for ADR-035's workload assumption
  // (500 workers asking, plus managers planning), so the cap is headroom
  // rather than a limit normal use runs into.
  //
  // The previous 2,000,000 was a pilot budget worth roughly $3.70/month. At
  // ADR-035's workload assumption it bought about two model answers per
  // worker per month and would have been exhausted in around four days,
  // after which every user gets the fallback for the rest of the month.
  // That is not a safety limit, it is an outage on a schedule.
  CHATBOT_MONTHLY_TOKEN_CAP: z.coerce.number().int().positive().default(25000000),

  // REQ-CHAT-005: per-conversation token limit.
  //
  // Raised from 25,000 because that was smaller than a single realistic
  // planning turn. A manager dictating a week's plan sends long prose, the
  // tool schemas ride along on every turn, and the confirmation round-trip
  // repeats much of it -- one such conversation was estimated at 20,000+
  // tokens on its own, so the old ceiling could end a conversation midway
  // through the task it was opened for.
  //
  // Raised again, to 300,000, on 2026-09-15. A manager's prompt measured
  // ~12,700 tokens PER MODEL STEP (system prompt plus 37 tool schemas), and a
  // turn that reads before answering takes two or three steps -- so 120,000
  // ended a planning conversation after four or five messages, mid-task.
  //
  // Raised to 1,200,000 on 2026-12-09 (owner decision, Orla overhaul PR 4).
  // Production measured ~10,500 tokens per counted step and a manager turn
  // is two or three steps, so 300,000 bought about ten turns: one of the two
  // conversations that hit it in the 30 days before was a manager trying to
  // place staff, closed at 307k after 26 steps, mid-task. Replaying Orla's
  // own replies (memory/transcript.ts) adds to every prompt as well. At the
  // mantle Qwen3 price a full conversation is now roughly a quarter of a
  // euro, and the monthly cap below is unchanged, so the platform's worst
  // case is unchanged too.
  CHATBOT_CONVERSATION_TOKEN_CAP: z.coerce.number().int().positive().default(1200000),

  // OD-CHAT-010 abuse-prevention: per-worker daily cap, distinct from the
  // CRR §2/§3 login-rate-limiting exclusion (SPEC-CHATBOT-001 is explicit
  // these must not be conflated).
  //
  // This cap protects the SHARED monthly budget from a single heavy user, so
  // it is only meaningful relative to it. At the old pairing (60,000 daily
  // against a 2,000,000 month) roughly 33 worker-days drained the entire
  // platform's month, so the per-user cap could never bind first and was
  // effectively decorative. 40,000/day against 20M/month means it takes
  // ~500 worker-days to exhaust the month -- the per-user limit now catches
  // a runaway user well before the platform-wide one fires, which is the
  // only ordering in which having both is useful.
  //
  // 250,000/day is 1% of the monthly cap: one user would need 100 days of
  // maximum consumption to drain the platform, while normal use (a handful
  // of turns) never approaches it. It must also exceed
  // CHATBOT_CONVERSATION_TOKEN_CAP, or a single permitted conversation could
  // not complete inside one user's daily allowance -- enforced below rather
  // than left to whoever edits these next.
  //
  // 1,000,000 since 2026-09-15 (owner decision). "A handful of turns" turned
  // out not to be what 250,000 bought: at ~12,700 tokens per model step for a
  // manager, and two to three steps per turn, it was about seven messages a
  // day. Production transcript: a manager checked Parveen's availability,
  // said "ok make", and got "You have asked me as much as I can answer
  // today" -- four times, for four one-line follow-ups. 1M is 4% of the
  // month; a runaway user still hits it well before the platform cap.
  //
  // 2,500,000 since 2026-12-09, because it has to stay above the conversation
  // cap (enforced below) with room for a second conversation the same day:
  // a full chat hands over to a new one, and that handover must not land the
  // person straight on the daily limit. Still 10% of the month.
  CHATBOT_USER_DAILY_TOKEN_CAP: z.coerce.number().int().positive().default(2500000),
  // Provider selection. 'none' is the default and a supported runtime state:
  // L0 answers the highest-frequency questions with no model at all, and the
  // orchestrator degrades to the confirmed fallback (RULE-CHAT-03) rather
  // than erroring. Bedrock chosen 2026-09-04 -- see bedrock-provider.ts for
  // the data-residency and no-stored-secret reasoning.
  // 'mantle' added 2026-09-07. bedrock-runtime is unusable on this account
  // (every model, including first-party Nova, returns "Operation not
  // allowed" pending an account verification standing for days); mantle is a
  // different service with a different gate and works today. It is also in
  // eu-central-1, so choosing it costs no data residency.
  CHATBOT_PROVIDER: z.enum(['none', 'bedrock', 'mantle']).default('none'),

  // Frankfurt: the same region as RDS and S3. Inference must not leave the
  // jurisdiction the subjects' data already lives in.
  CHATBOT_BEDROCK_REGION: z.string().default('eu-central-1'),

  // `eu.` prefix = EU-resident inference profile, NOT a plain model id. A
  // bare `anthropic.claude-*` id routes without that guarantee, and the
  // service rejects InvokeModel for these profiles entirely -- the Converse
  // API is the one that accepts them.
  CHATBOT_MODEL_FAST: z.string().default('eu.anthropic.claude-haiku-4-5-20251001-v1:0'),
  CHATBOT_MODEL_PLANNING: z.string().default('eu.anthropic.claude-sonnet-4-5-20250929-v1:0'),

  // Mantle model ids, which are NOT the bedrock-runtime ones: no `eu.`
  // inference-profile prefix, and no Anthropic models -- none is entitled on
  // this account (that needs an AWS Sales conversation), so these are
  // open-weight. Qwen3 235B was verified doing real tool calling before it
  // was chosen: asked "what are my shifts this week?" it selected the tool
  // and inferred `limit: 7` unprompted.
  //
  // The same model serves both tiers for now. Splitting them is worthwhile
  // once the planning path exists and there is something to measure; picking
  // a second model before then would be a guess dressed as a decision.
  CHATBOT_MANTLE_MODEL_FAST: z.string().default('qwen.qwen3-235b-a22b-2507'),
  CHATBOT_MANTLE_MODEL_PLANNING: z.string().default('qwen.qwen3-235b-a22b-2507'),

  /**
   * The model a turn falls back to when the primary one fails in a way a
   * different model might not (capacity, model withdrawn, transport). Empty
   * string disables the fallback without a deploy.
   *
   * CHOSEN BY MEASUREMENT, not reputation. Every model mantle serves in
   * eu-central-1 was listed and the plausible ones were run against the live
   * routing suite (`scripts/chatbot-routing-check.ts`, 54 cases) on
   * 2026-09-09:
   *
   *   qwen.qwen3-235b-a22b-2507    54/54  (primary)
   *   openai.gpt-oss-120b          50/54
   *   zai.glm-4.6                  did not finish the suite in 10 minutes
   *   minimax.minimax-m2.5         did not finish in 9 minutes
   *   nvidia.nemotron-super-3-120b did not finish in 8 minutes
   *
   * Latency disqualified the rest outright: a fallback that cannot answer
   * inside CHATBOT_TURN_TIMEOUT_MS is not a fallback. GPT-OSS 120B is also a
   * DIFFERENT VENDOR from the primary, so a family-wide regression or
   * capacity event does not take both down -- which is the main thing a
   * fallback is for.
   *
   * Its four misses are all manager-scoped tools it declines to call at all
   * (returning no tool rather than the wrong one). That is the safe direction
   * to be worse in: a degraded turn asks the user to rephrase; it does not
   * act on the wrong thing.
   */
  CHATBOT_MANTLE_MODEL_FALLBACK: z.string().default('openai.gpt-oss-120b'),

  CHATBOT_MAX_TOOL_CALLS_PER_TURN: z.coerce.number().int().positive().default(5),
  // How many turns one conversation may run before it hands over to a new
  // one. Bounds a loop of cheap turns that never trips a token cap.
  //
  // WAS `CHATBOT_MAX_TOOL_CALLS_PER_TURN * 10` (= 50) compared against
  // `turn_count` -- and `turn_count` was incremented on every model STEP, not
  // every turn, so a chat heavy on lookups closed after fifteen to twenty-five
  // real messages. Both fixed 2026-12-09: the counter now moves once per
  // turn, and the ceiling is its own setting rather than a multiple of an
  // unrelated one.
  CHATBOT_MAX_TURNS_PER_CONVERSATION: z.coerce.number().int().positive().default(100),
  CHATBOT_TURN_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),
  // Request-RATE limits for the chatbot, distinct from the token budgets
  // above and NOT a substitute for them. The budgets bound what a user may
  // SPEND (per conversation, per day, per month); these bound how FAST they
  // may ask. A user cannot exceed their daily token cap either way, but
  // without these they can exhaust it in seconds -- and every turn is a
  // synchronous upstream call held open for up to CHATBOT_TURN_TIMEOUT_MS,
  // so a burst is a resource problem before it is a cost one.
  //
  // 20 model turns/minute is far above human typing cadence (a person sends
  // one every few seconds at most) and still bounds a runaway client loop.
  // Conversation transcripts (OD-CHAT-008 / OD-CHAT-018, owner decision
  // 2026-09-08). 64 hex characters = a 32-byte AES-256 key.
  //
  // ABSENT MEANS MEMORY IS OFF, not "store it in plaintext". Transcripts are
  // free text a person typed and may name colleagues or describe illness;
  // there is no configuration in which writing them unencrypted is the
  // intended behaviour, so the feature disables itself instead.
  CHATBOT_TRANSCRIPT_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'must be 64 hex characters (a 32-byte key)')
    .optional(),
  // How long a transcript is kept. Thirty days by owner decision: long enough
  // to support a person asking "what did I tell it last week", short enough
  // that a store of free text does not accumulate indefinitely.
  CHATBOT_TRANSCRIPT_RETENTION_DAYS: z.coerce.number().int().positive().default(30),

  CHATBOT_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  CHATBOT_TURN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  // Direct tool invocation and conversation creation put no model in the
  // loop, so they are cheaper and get a looser bound -- but they still write
  // rows, so they are not unbounded.
  CHATBOT_ACTION_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(40),
  // HMAC secret for high-risk-write confirmation tokens (§6/§9 of the
  // architecture doc). Only required once a HIGH_RISK_WRITE tool is
  // registered — none is yet — enforced below via superRefine rather than
  // `.min(32)` unconditionally, so the scaffold boots without it.
  CHATBOT_CONFIRM_TOKEN_SECRET: z.string().optional(),
})
  // ---------------------------------------------------------------------------
  // Fail-closed guard: a deployed environment must have real object storage.
  //
  // `documents/storage.ts` falls back to `stubStorageClient` when S3_BUCKET is
  // unset -- deliberately, so unit tests and local-only work never touch the
  // SDK. The stub logs a warning and NO-OPS the upload, while the caller's
  // surrounding transaction still writes the WorkerDocument row. The failure is
  // therefore invisible from every layer a human normally checks: the API
  // returns 200, the UI shows the document as uploaded, and the DB row exists
  // -- with no object in the bucket.
  //
  // That is fine (and necessary) in development and test. In staging or
  // production it would mean silently losing every employee's identity
  // documents, which is exactly the class of data loss this codebase's testing
  // rules exist to prevent ("a 200 has repeatedly meant nothing was written").
  // Cheapest possible mitigation: refuse to boot, so a missing/typo'd bucket is
  // a loud startup crash instead of a discovery made months later when someone
  // needs a work permit that was never stored.
  //
  // Verified reachable, not hypothetical: this exact stub path was hit
  // accidentally during S3 verification on 2026-08-12 (a probe that reported
  // `UPLOAD_RETURNED_OK` while writing nothing), which is what prompted this
  // guard.
  .superRefine((env, ctx) => {
    // The three chatbot caps are only useful in a specific ORDER, and the
    // ordering is easy to break by adjusting one number in isolation.
    //
    // A per-conversation cap at or above the per-user daily cap can never
    // fire: the daily cap would always stop the user first, leaving a single
    // runaway conversation bounded only by that user's whole day.
    if (env.CHATBOT_CONVERSATION_TOKEN_CAP >= env.CHATBOT_USER_DAILY_TOKEN_CAP) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CHATBOT_CONVERSATION_TOKEN_CAP'],
        message:
          `CHATBOT_CONVERSATION_TOKEN_CAP (${env.CHATBOT_CONVERSATION_TOKEN_CAP}) must be ` +
          `below CHATBOT_USER_DAILY_TOKEN_CAP (${env.CHATBOT_USER_DAILY_TOKEN_CAP}); ` +
          'otherwise the per-conversation limit can never fire, because the daily ' +
          'cap always stops the user first.',
      });
    }

    // A daily per-user cap at or above the platform's monthly cap means one
    // user can exhaust everyone's budget in a day, which is the failure the
    // per-user cap exists to prevent. This pairing WAS wrong: 60,000/day
    // against 2,000,000/month let roughly 33 worker-days drain the month, so
    // the per-user cap was decorative.
    if (env.CHATBOT_USER_DAILY_TOKEN_CAP >= env.CHATBOT_MONTHLY_TOKEN_CAP) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CHATBOT_USER_DAILY_TOKEN_CAP'],
        message:
          `CHATBOT_USER_DAILY_TOKEN_CAP (${env.CHATBOT_USER_DAILY_TOKEN_CAP}) must be ` +
          `below CHATBOT_MONTHLY_TOKEN_CAP (${env.CHATBOT_MONTHLY_TOKEN_CAP}); a single ` +
          'user must not be able to exhaust the whole platform budget.',
      });
    }

    const requiresRealStorage = env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';
    if (requiresRealStorage && !env.S3_BUCKET?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['S3_BUCKET'],
        message:
          `S3_BUCKET must be set when NODE_ENV=${env.NODE_ENV}: without it, document ` +
          'uploads silently no-op (stub storage) while still writing the DB row, so ' +
          'documents would appear uploaded but never reach the bucket. Set S3_BUCKET, ' +
          'or run with NODE_ENV=development if you intend to use stub storage.',
      });
    }
    
    if (requiresRealStorage && env.AWS_REGION !== 'eu-central-1') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AWS_REGION'],
        message:
          `AWS_REGION must be eu-central-1 when NODE_ENV=${env.NODE_ENV} for GDPR compliance. ` +
          `Found: ${env.AWS_REGION}`,
      });
    }

    // ADR-070: AUTH_LOGIN_THROTTLE_THRESHOLD must stay above
    // AUTH_FAILED_LOGIN_NOTIFY_THRESHOLD so the manager-notify path
    // (TREQ-AUTH-007) always fires before throttling engages, exactly as
    // ADR-070 §2 specifies. Both are independently-configurable env vars
    // with no natural ordering enforced by their types, so a typo'd or
    // reversed override (e.g. an ops change that lowers the throttle
    // threshold without noticing the notify one) would silently invert the
    // intended sequence -- fail the boot instead, the same posture as the
    // S3_BUCKET guard above.
    if (env.AUTH_LOGIN_THROTTLE_THRESHOLD <= env.AUTH_FAILED_LOGIN_NOTIFY_THRESHOLD) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_LOGIN_THROTTLE_THRESHOLD'],
        message:
          `AUTH_LOGIN_THROTTLE_THRESHOLD (${env.AUTH_LOGIN_THROTTLE_THRESHOLD}) must be ` +
          `greater than AUTH_FAILED_LOGIN_NOTIFY_THRESHOLD (${env.AUTH_FAILED_LOGIN_NOTIFY_THRESHOLD}): ` +
          'ADR-070 requires the manager-notify alert to always fire before login ' +
          'throttling engages.',
      });
    }

    // The confirmation-token secret is REQUIRED whenever the chatbot flag is
    // on, not merely validated if present.
    //
    // This tightened when the confirmation flow was built. Previously the
    // secret was optional because no HIGH_RISK_WRITE tool existed and
    // requiring it would have blocked booting a read-only deployment for a
    // secret nothing used. The flow now exists, so a deployment with the
    // flag on and no secret is a misconfiguration that fails on the first
    // confirmation attempt -- guardrails/confirm-token.ts refuses to issue or
    // verify unsigned, which is correct but is a RUNTIME failure in front of
    // a user mid-task.
    //
    // Same fail-closed-at-boot pattern as the S3_BUCKET guard above: a
    // misconfiguration should be a startup crash, not a discovery made when
    // someone tries to approve a change to a worker's schedule.
    if (env.FEATURE_CHATBOT) {
      if (!env.CHATBOT_CONFIRM_TOKEN_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CHATBOT_CONFIRM_TOKEN_SECRET'],
          message:
            'CHATBOT_CONFIRM_TOKEN_SECRET is required when FEATURE_CHATBOT is enabled: ' +
            'high-risk writes cannot be confirmed without it, and an unsigned ' +
            'confirmation flow would accept forged tokens.',
        });
      } else if (env.CHATBOT_CONFIRM_TOKEN_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CHATBOT_CONFIRM_TOKEN_SECRET'],
          message: 'CHATBOT_CONFIRM_TOKEN_SECRET must be at least 32 characters',
        });
      }
    }
  });

type Env = z.infer<typeof envSchema>;

let envConfig: Env | null = null;

export function loadEnv(): Env {
  if (envConfig) return envConfig;

  // Load backend/.env into process.env before validation. The path is resolved
  // from the backend root (see `backendRoot()` above) rather than the current
  // working directory, so it loads regardless of where `npm start` is
  // launched from. dotenv does not override variables already present in
  // process.env, so real environment variables injected by the orchestrator in
  // production take precedence over the .env file — making this safe for both
  // local and deployed environments.
  const envPath = resolve(backendRoot(), '.env');
  dotenv.config({ path: envPath });

  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    const errors = parsed.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`);
    throw new Error(`Invalid environment variables:\n${errors.join('\n')}`);
  }

  envConfig = parsed.data;
  return envConfig;
}

export function getEnv(): Env {
  if (!envConfig) {
    throw new Error('Environment not loaded. Call loadEnv() first.');
  }
  return envConfig;
}
