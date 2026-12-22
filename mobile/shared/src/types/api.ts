// regional_manager added (ADR-030 PR-3, §6): the role exists at the backend
// (M-1) but is not yet promoted into for any user (M-3 gated by
// FEATURE_RM_ROLE, default off). Widened here so a future regional manager
// isn't rejected by this app's type surface.
export type UserRole = 'worker' | 'checker' | 'manager' | 'admin' | 'regional_manager';

export interface User {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: UserRole;
  creator_name?: string | null;
  manager_name?: string | null;
  /**
   * Chosen UI language, or null when never chosen — in which case the app
   * negotiates from the device's own languages instead of assuming German.
   */
  preferred_language?: string | null;
  employment_status?: string | null;
  /**
   * The actor's RESOLVED scope, as the login response carries it
   * (`backend/src/modules/auth/service.ts`). Present on the wire all along;
   * simply absent from this type because the worker app never had a use for
   * it.
   *
   * These are what a manager surface must branch on -- NOT `role`. A hotel
   * manager has `scope_hotel_id` set and no choice to make; an admin AND a
   * regional manager both have it null, which is why `role === 'admin'` is
   * the wrong test and puts an RM in the admin branch. An RM's own group is
   * `scope_hotel_group_id`; an admin has neither and sees everything.
   *
   * Server-derived at token issuance from `Hotel.manager_user_id` /
   * `HotelGroup.regional_manager_user_id`. Never client-writable, and never
   * a permission by itself -- every endpoint re-derives authorization.
   */
  scope_hotel_id?: string | null;
  scope_hotel_group_id?: string | null;
  /**
   * ROLE_PERMISSIONS[role], derived server-side and sent on login and
   * /auth/me. A client hint for hiding a door the server will refuse --
   * never the gate, which every route re-derives from the token.
   */
  permissions?: string[];
  /** Served by GET /users to holders of users:read; absent elsewhere. */
  phone?: string | null;
  /**
   * Never the raw S3 key -- just whether one exists. The bytes come from the
   * stable, cacheable `GET /users/:id/photo` route (components/UserAvatar.tsx).
   */
  has_profile_photo?: boolean;
}

export interface AuthResponse {
  user: User;
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

/**
 * The quality state of a room the worker logged. Derived server-side from the
 * room's inspection -- never stored -- so this app and the checker's app can
 * never disagree about a room. Mirrors backend `modules/rooms/types.ts`.
 */
export type RoomState =
  /** Logged, not yet inspected. */
  | 'AWAITING_CHECK'
  /** Inspected and accepted. */
  | 'PASSED'
  /** Sent back by the checker; the worker has to fix it and upload evidence. */
  | 'NEEDS_REWORK'
  /** Fix submitted, room auto-passed; the checker may still reopen it. */
  | 'REWORK_SUBMITTED';

export interface RoomLog {
  id: string;
  assignment_id: string;
  hotel_id: string;
  hotel_name: string | null;
  worker_id: string;
  worker_name: string | null;
  day: string;
  room_number: string;
  state: RoomState;
  logged_at: string;
  verification_id: string | null;
  score: number | null;
  /**
   * The rework shift to open when this room needs fixing -- rework is a
   * separate assignment, not a state on the original one. Null unless the
   * state is NEEDS_REWORK.
   */
  rework_assignment_id: string | null;
  /** False once a checker has inspected the room: the log is then frozen. */
  editable: boolean;
}

export interface ApiResponse<T> {
  status: 'success' | 'error';
  data?: T;
  error?: { code: string; message: string };
  meta: { timestamp: string; request_id: string };
}

export type WorkRequestStatus = 'DRAFT' | 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED' | 'EXPIRED';
export type AssignmentStatus = 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'NO_SHOW' | 'CANCELLED' | 'REASSIGNED';
export type AttendanceStatus = 'EXPECTED' | 'PRESENT' | 'ABSENT' | 'LATE' | 'PARTIAL' | 'EXCUSED';

export interface WorkRequest {
  id: string;
  hotel_id: string;
  hotel?: { id: string; name: string; address?: string };
  /** Which account role this request/broadcast is for (2026-08-27). */
  target_role: 'WORKER' | 'CHECKER';
  position: string;
  description?: string;
  workers_needed: number;
  workers_confirmed: number;
  shift_date: string; // ISO date string
  shift_start_time: string; // HH:mm
  shift_end_time: string; // HH:mm
  hourly_rate?: number;
  status: WorkRequestStatus;
  created_at: string;
}

/**
 * The hotel fields the API nests inside an assignment.
 *
 * Served this way because /crm/hotels/:id is scoped by the caller's hotel claim
 * and 403s for a worker assigned to that hotel, and /crm/hotels returns an
 * empty list for them — so this is the only way a worker can see where their
 * shift is. latitude/longitude are null for every hotel today, so map links
 * fall back to the address.
 */
export interface AssignmentHotel {
  id: string;
  name: string;
  address: string;
  city: string;
  country: string;
  timezone: string;
  latitude: number | null;
  longitude: number | null;
  contact_phone: string | null;
  contact_email: string | null;
}

/**
 * The rooms count a manager logged after a shift.
 *
 * Null on the assignment until POST /:id/rooms-completed is called -- never
 * fabricated as 0, because "not yet entered" and "zero rooms" are different
 * facts and a manager acts differently on each.
 */
export interface RoomsCompletedEntry {
  id: string;
  assignment_id: string;
  hotel_id: string;
  worker_id: string;
  entered_by_id: string;
  /** Null when the entering user has since been deleted; the id still resolves historically. */
  entered_by_name?: string | null;
  rooms_completed: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkerAssignment {
  id: string;
  /**
   * NULLABLE (2026-09-23). This was declared `string`, and it is null for
   * every calendar-placed assignment -- which is most of them. The detail
   * screen read it as present and tsc agreed, because the type described a
   * response nobody had read back. Same defect class as DashboardStats.
   */
  work_request_id: string | null;
  /** The FK populated for broadcast-accept and calendar rows instead. */
  job_request_id?: string | null;
  // ADR-069: set when this assignment is corrective rework for another one.
  // Both request FKs are null on a rework row, so without this the shift list
  // renders it as a generic "Shift" -- indistinguishable from real work, with
  // a 20-minute escalation clock the worker cannot see running.
  rework_of_assignment_id?: string | null;
  worker_id: string;
  /** On the wire (AssignmentDto) all along; the home groups by it. */
  hotel_id?: string;
  status: AssignmentStatus;
  created_at: string;
  work_request?: WorkRequest;
  attendance?: Attendance | null;
  /**
   * Fields the API now nests on every assignment (list and detail).
   *
   * Before this, the DTO carried only ids and a status, so the shift screen
   * could show neither where nor when the shift was — it rendered hotel, date
   * and time only inside a `work_request` block, and every assignment in the
   * database is calendar-placed with work_request null. A worker opening a
   * shift saw a status and nothing else.
   */
  day?: string; // YYYY-MM-DD
  hotel?: AssignmentHotel | null;
  /** Null for calendar-placed shifts: times live on a JobRequest, and there is none. */
  shift_start_time?: string | null; // HH:mm
  shift_end_time?: string | null; // HH:mm
  assigned_by_name?: string | null;
  /**
   * The assigned worker's display name, nested by the server since 2026-09-09.
   * The assignment detail screen resolved it client-side or showed a cuid.
   */
  worker_name?: string | null;
  /**
   * The lifecycle timestamps and the cancellation reason.
   *
   * The detail screen rendered about four of the ~20 fields this DTO carries
   * (2026-09-23) -- reported by the owner as an assignment detail that is
   * "empty". The reason in particular was COLLECTED from the manager and then
   * discarded client-side, while the endpoint had accepted it all along.
   */
  confirmed_at?: string;
  started_at?: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
  updated_at?: string;
  rooms_completed?: RoomsCompletedEntry | null;
}

export interface Attendance {
  id: string;
  assignment_id: string;
  worker_id: string;
  check_in_at?: string | null;
  check_out_at?: string | null;
  status: AttendanceStatus;
  notes?: string | null;
  created_at: string;

  /**
   * Manager-facing fields (2026-09-22). Present on the wire all along; this
   * type was a narrow subset written for the worker app, which needs none of
   * them. (Attendance verification and its is_verified / verified_by_*
   * fields were removed 2026-12-17.)
   */
  hotel_id?: string;
  /** The shift's day, YYYY-MM-DD. Calendar shifts have no expected_start; this is set for every shift. */
  day?: string | null;
  expected_start?: string | null;
  expected_end?: string | null;
  minutes_late?: number | null;
  minutes_worked?: number | null;
  /** Earned time (owner, 2026-12-15): ideal minutes of rooms finished, plus a
   * 30-min break once over 4 h. Shown beside clock time, never instead. */
  earned_minutes?: number;
  earned_room_minutes?: number;
  earned_break_minutes?: number;
  rooms_finished?: number;
  /**
   * Resolved names, on the READ paths only (list/getById). Nested by the
   * backend precisely because a checker cannot call /users/:id or
   * /crm/hotels/:id -- both are scoped against them -- so without these a
   * verification screen showed the last six characters of a cuid and no
   * hotel at all.
   */
  worker?: { id: string; first_name: string; last_name: string } | null;
  hotel?: { id: string; name: string } | null;
  updated_at?: string;
}

export interface Notification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  data?: Record<string, unknown>;
  read_at?: string | null;
  created_at: string;
}

// Epic 7 PR 7.7: device push-token registration. Mirrors the backend's
// PushPlatform/PushApp enums (backend/prisma/schema.prisma). `app` identifies
// which mobile application minted the token — the Platform Worker needs it to
// pick the correct APNs topic, since the two apps have distinct bundle IDs
// (PR 7.8). Android ignores it; it is sent unconditionally so the backend row
// is complete regardless of platform.
/** Mirrors the backend's VerificationStatus enum. */
export type VerificationStatus = 'PASSED' | 'FAILED' | 'NEEDS_REWORK';

/**
 * One CHECK — a single room the checker inspected on a shift.
 *
 * The worker sees these below their shift detail (owner decision, 2026-08-29),
 * and opens one to the same screen the checker sees.
 */
export interface QualityCheck {
  id: string;
  assignment_id: string;
  day: string | null;
  assignment_status: AssignmentStatus | null;
  room_number: string;
  score: number;
  status: VerificationStatus;
  notes: string | null;
  criteria_scores: Record<string, number> | null;
  photo_count: number;
  rework_required: boolean;
  rework_notes: string | null;
  rework_completed_at: string | null;
  created_at: string;
  worker: { id: string; first_name: string; last_name: string } | null;
  hotel: { id: string; name: string; city: string } | null;
  checked_by: { id: string; first_name: string; last_name: string } | null;
  /**
   * Present when this check sent work back; drives the "go to your rework"
   * button. Points at the shift for the round still OPEN -- not the first
   * round's, which by round 2 is long completed.
   */
  rework_assignment: { id: string; status: AssignmentStatus; day: string } | null;
  /** Every attempt at fixing this room, oldest first (2026-08-30). */
  rework_rounds: ReworkRound[];
}

/**
 * One attempt at fixing a room the checker sent back.
 *
 * Each round owns its evidence. Before rounds, the worker's photos were
 * appended into the checker's own array with nothing marking the boundary, so
 * neither side could tell which pictures proved the fix.
 */
export interface ReworkRound {
  id: string;
  round_number: number;
  notes: string;
  assigned_at: string;
  completed_at: string | null;
  assignment_id: string | null;
  assigned_by?: { id: string; first_name: string; last_name: string } | null;
  photo_count: number;
  timer_started_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
}

/** A round with its evidence resolved to viewable URLs. */
export interface ReworkRoundPhotos {
  id: string;
  round_number: number;
  notes: string;
  assigned_at: string;
  completed_at: string | null;
  photos: { key: string; url: string | null }[];
  timer_started_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
}

export type PushPlatform = 'IOS' | 'ANDROID';
export type PushApp = 'WORKER' | 'CHECKER' | 'MANAGER';

export interface PushToken {
  id: string;
  token: string;
  platform: PushPlatform;
  app: PushApp;
  user_id: string;
  created_at: string;
  updated_at: string;
}

// Shape of GET /quality/leaderboard (a WorkerOverallRating row), not the older
// /analytics/leaderboard DTO -- that route is admin/manager-only and applies no
// scoping, so this app never had access to it. `email` is deliberately absent:
// the backend strips it for worker and checker callers, who are looking at
// colleagues rather than reports.
/**
 * TREQ-003 tier label, derived server-side from the 0-100 score and never
 * stored. null when the worker has no ratings yet -- unrated is not a tier.
 */
export type RatingTier = 'ELITE' | 'HIGH' | 'STANDARD' | 'LOW' | 'PROBATION';

export interface LeaderboardEntry {
  id: string;
  worker_id: string;
  average_score: number;
  rating_tier: RatingTier | null;
  total_ratings: number;
  total_assignments: number;
  completion_rate: number;
  on_time_rate: number;
  // Shifts the worker stood themselves down from (declared sick/vacation).
  // A count, not a rate, and excluded from completion_rate on purpose.
  worker_cancellations: number;
  worker: {
    id: string;
    first_name: string;
    last_name: string;
    employment_record?: {
      primary_hotel?: { id: string; name: string } | null;
    } | null;
  };
}

/**
 * The subset of EmploymentRecord this app needs. `employee_id` is the
 * human-facing code (e.g. "EMP-W-001") that every /employees lifecycle
 * endpoint is keyed by — distinct from the user id, and not present on
 * /auth/me, so it has to be resolved via /employees/by-user/:userId.
 */
export interface EmploymentRecordDto {
  id: string;
  user_id: string;
  employee_id: string;
  job_title: string;
  start_date: string;
  status: string;
  submitted_for_review_at?: string | null;
  /**
   * The applicant, nested by the review-queue read path (`include: { user }`).
   *
   * Present on that path and not on every employment-record response, so a
   * screen outside the queue must not assume it. Without it the queue would
   * render a cuid, which is exactly what the attendance DTO had to fix for
   * the same reason.
   */
  user?: {
    id: string;
    email: string;
    first_name: string;
    last_name: string;
    role: UserRole;
  } | null;
}

/**
 * GET /analytics/stats — the manager/admin dashboard shape.
 *
 * CORRECTED 2026-09-22. This interface previously declared
 * `{ total_shifts, completed_shifts, upcoming_shifts, average_rating }`, and
 * not one of those four field names exists in the response. The backend has
 * always returned the nested shape below
 * (`backend/src/modules/analytics/types.ts`).
 *
 * Nothing caught it because nothing could: the type was written by hand to
 * describe an endpoint nobody had read back, so `tsc` cheerfully checked the
 * app against a fiction and every stat card rendered `undefined`. It is the
 * same failure mode as a test that fabricates a permission -- the code agrees
 * with itself and with nothing else.
 *
 * `analytics-contract.test.ts` now pins this against the backend's own
 * declaration at compile time, so the next divergence fails the build.
 *
 * worker-app and checker-app still carry the old, wrong copy. Deliberately
 * not changed here: they are in production, and a worker's call to this route
 * 403s before the shape ever matters (SIR-ANLY-002). Recorded in
 * mobile/shared/MIGRATION.md rather than fixed by reaching into a shipped app.
 */
export interface DashboardStats {
  work_requests: {
    total: number;
    open: number;
    partially_filled: number;
    filled: number;
    cancelled: number;
    expired: number;
  };
  assignments: {
    total: number;
    completed: number;
    in_progress: number;
    no_show: number;
    cancelled: number;
  };
  attendance: {
    total: number;
    present: number;
    late: number;
    absent: number;
    on_time_rate: number;
  };
  quality: {
    total_verifications: number;
    average_score: number | null;
    pass_rate: number;
  };
  ratings: {
    total: number;
    average_score: number | null;
  };
  rooms_completed: {
    total: number;
    entries: number;
  };
}

/**
 * A hotel, as GET /crm/hotels returns it.
 *
 * Only the fields this client reads. Deliberately narrower than the web's
 * `Hotel`: a type is a claim about the response, and claiming fields nobody
 * renders is how `DashboardStats` came to describe an endpoint it had never
 * seen (SIR-ANLY-016). Add a field here when a screen needs it.
 */
export interface Hotel {
  id: string;
  name: string;
  city: string;
  is_active: boolean;
  hotel_group_id: string | null;
  /**
   * The rest of the property, which the server has always sent (2026-09-23).
   *
   * This type declared five fields, so the hotel screen could show a name, a
   * city and an active badge and nothing else -- no address for a manager
   * trying to send someone there, no phone for the front desk, no timezone.
   * `GET /crm/hotels/:id` returns the whole row plus its group; the client had
   * simply never described it, and tsc cannot report a field you did not ask
   * for. Same defect class as `DashboardStats` and `WorkerAssignment`.
   *
   * Optional, not required: the LIST path and the nested forms elsewhere
   * (AssignmentHotel, the calendar's `hotel`) carry narrower shapes on
   * purpose, and a display field must never be able to crash a response.
   */
  address?: string | null;
  country?: string | null;
  timezone?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  /** Distinct from `is_active`: a live hotel can still be closed to new work. */
  accepting_jobs?: boolean;
  /** Nullable in the schema and currently unset for every hotel — handle absence. */
  latitude?: number | null;
  longitude?: number | null;
  hotel_group?: { name: string } | null;
}

/**
 * A hotel group, as GET /crm/hotel-groups returns it.
 *
 * Only the fields this client reads. `regional_manager_user_id` is nullable
 * by design (2026-08-06 vacancy model): a group may be temporarily
 * unassigned, and rendering that as "no group" rather than "no RM" would
 * misreport a vacancy as a missing entity.
 */
export interface HotelGroup {
  id: string;
  name: string;
  regional_manager_user_id: string | null;
  /** The RM's display name, sent by the list since 2026-12-18 (a hotel manager
   *  cannot read the user list the id would be resolved from). */
  regional_manager_name?: string | null;
  is_active: boolean;
  /**
   * The vacancy story, which the server sends and this client ignored
   * (2026-09-23). A null `regional_manager_user_id` was rendered as a bare
   * "Unassigned", which conflates "never had one" with "the RM left on the
   * 4th because they moved group" -- and only the second needs acting on.
   *
   * Optional: the list and detail paths both populate them, but a display
   * field must not be able to crash a response.
   */
  regional_manager_vacated_at?: string | null;
  regional_manager_vacancy_reason?: string | null;
  billing_info?: string | null;
}

/**
 * A row of GET /analytics/leaderboard.
 *
 * NOT the same as `LeaderboardEntry`, and the difference is not cosmetic.
 * There are two leaderboards in this system behind two different permission
 * tokens: `/quality/leaderboard` (`quality:read`) aggregates WorkerRating
 * rows and is what `LeaderboardEntry` describes, while this one
 * (`analytics:read`) counts tasks. Managers and RMs hold `analytics:read`
 * but NOT `quality:write`, and the two responses share only `worker_id` and
 * `rating_tier` -- so reading one with the other's type yields undefined in
 * every column that matters.
 */
export interface AnalyticsLeaderboardEntry {
  worker_id: string;
  name: string;
  total_tasks: number;
  completed_tasks: number;
  average_rating: number;
  /** TREQ-003 tier label derived from average_rating; null when unrated. */
  rating_tier: RatingTier | null;
  position: number;
}

/** GET /analytics/hotel-summary/:hotel_id */
export interface HotelSummary {
  hotel_id: string;
  open_requests: {
    count: number;
    workers_needed: number;
    workers_confirmed: number;
  };
  active_assignments: number;
  today_attendance: {
    expected: number;
    present: number;
    late: number;
    absent: number;
  };
  quality: {
    average_score: number | null;
    recent_pass_rate: number;
  };
  rooms_completed: {
    total: number;
    entries: number;
  };
  top_workers: AnalyticsLeaderboardEntry[];
}

// GD-06: matches backend WorkerStats (analytics/types.ts) exactly — the
// response shape of GET /analytics/my-stats.
export interface WorkerStats {
  completed_assignments: number;
  rooms_completed: number;
  average_rating: number | null;
  attendance: {
    total: number;
    present: number;
    late: number;
    absent: number;
  };
}

// GD-18 narrow slice (SPEC-CALENDAR-001 REQ-CAL-T02/T03/T04/T08) — matches
// backend CalendarAbsenceDto (calendar/types.ts) exactly. The response shape
// of GET/POST /calendar/my-absences.
export type CalendarAbsenceKind = 'SICK' | 'VACATION';

export interface CalendarAbsence {
  id: string;
  worker_id: string;
  day: string; // YYYY-MM-DD
  kind: CalendarAbsenceKind;
  /** Required by the backend for VACATION, optional for SICK. */
  reason?: string | null;
  /**
   * Who marked it -- the worker themself, or a manager acting for them. Null
   * on pre-migration rows.
   */
  marked_by_id?: string | null;
  /**
   * Display names, populated ONLY by the list paths that load the relations
   * (backend `CalendarAbsenceDto`). Null elsewhere, so a detail view must not
   * depend on them.
   */
  worker_name?: string | null;
  marked_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * A placement on the calendar -- GET/POST /assignments/calendar-entries.
 *
 * Carries ids and no names, so any screen showing a person or a property
 * resolves them itself.
 *
 * EVERY route behind this type is gated by FEATURE_JOBDISPATCH_PHASE2, which
 * defaults to OFF. With the flag off they do not 403 -- they fall through to
 * the 404 handler, so a client cannot tell "not permitted" from "not built"
 * without knowing this. Screens must degrade to "unavailable", not to an
 * error.
 */
export interface CalendarEntry {
  id: string;
  assignment_id: string;
  worker_id: string;
  hotel_id: string;
  day: string; // YYYY-MM-DD
  /**
   * Present on LIST responses only, so a cancelled placement renders
   * distinctly instead of silently vanishing from the grid (2026-08-13).
   */
  assignment_status?: AssignmentStatus;
  /**
   * Nested on LIST responses (2026-09-23). The rota rendered raw cuids where
   * a person and a property belong -- reported as "instead of seeing the name
   * for the worker assigned to a shift, I am seeing his ID". The client-side
   * workaround (useDirectory) resolved them from /users, which capped at 100
   * and 400'd above it; the names now travel with the row that was already
   * scoped to produce them, same as AttendanceDto does.
   */
  worker?: { id: string; first_name: string; last_name: string } | null;
  hotel?: { id: string; name: string; city: string } | null;
  placed_by_id: string;
  created_at: string;
  updated_at: string;
}

/**
 * A hotel's daily shift summary — the numbers a manager records for a day.
 *
 * `date` is anchored to 00:00:00 UTC for the LOCAL day on the backend
 * (`DailyShiftSummary.date`). The client sends and receives `YYYY-MM-DD` and
 * never constructs a Date from it, for the reason `lib/today.ts` records.
 */
export interface DailyShiftSummary {
  /** Since 2026-12-13 the counts are derived (backend shift-summary/service.ts): rooms from the room board when it has that day, people from the shifts. */
  rooms_source?: 'room_board' | 'manual' | 'none';
  people_source?: 'shifts';
  /** null for a day nobody typed anything about (counts are all derived). */
  id: string | null;
  hotel_id: string;
  date: string;
  total_rooms: number;
  stay_over_rooms: number;
  checkout_rooms: number;
  total_people_working: number;
  notes?: string | null;
  created_by_id: string | null;
  updated_by_id?: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/** GET /calendar/availability — today-only, one row per worker. */
export interface WorkerAvailability {
  worker_id: string;
  day: string;
  available: boolean;
}

// GD-14 (SPEC-GEO-001 TREQ-GEO-001/003/004) — matches backend GeoCheckinDto
// (geo/types.ts) exactly. The response shape of POST/GET /geo/checkins.
// Deliberately has no latitude/longitude fields: OD-GEO-005/RULE-GEO-003 --
// the backend never returns raw coordinates to any caller, worker included.
export interface GeoCheckin {
  id: string;
  worker_id: string;
  hotel_id: string;
  distance_meters: number;
  inside_radius: boolean;
  checked_at: string;
}

// Job Dispatch Phase 2 (SPEC-JOB-DISPATCH-001@0.3.8, gated by
// FEATURE_JOBDISPATCH_PHASE2): a broadcast is a WorkRequest that carries
// skill_slots — matches backend SkillTag (prisma/schema.prisma) exactly.
export type SkillTag = 'CLEANER' | 'PUBLIC_SERVICE' | 'KITCHEN_DISHWASHER' | 'WAITER';

export interface JobRequestSkillSlot {
  id: string;
  /** `null` means "no specific skill required" — open to every eligible worker (2026-08-26). */
  skill: SkillTag | null;
  headcount: number;
  confirmed_count: number;
}

// A broadcast row as returned by GET /work-requests (list/get) — same
// WorkRequest shape, plus skill_slots when the row is a broadcast (absent
// on a marketplace row).
export interface Broadcast extends WorkRequest {
  skill_slots?: JobRequestSkillSlot[];
}

// Matches backend SkillSlotEligibilityDto exactly — the response of
// GET /work-requests/broadcasts/:id/eligibility. Role-scoped server-side:
// the route has no requireRole gate, so no eligible_worker_ids field
// exists on the wire at all — a worker/checker caller instead gets
// `eligible`, their own inclusion for this slot only.
export interface SkillSlotEligibility {
  /** `null` means "no specific skill required" — open to every eligible worker (2026-08-26). */
  skill: SkillTag | null;
  headcount: number;
  confirmed_count: number;
  eligible_count: number;
  eligible?: boolean;
}

export interface BroadcastEligibility {
  job_request_id: string;
  hotel_id: string;
  shift_date: string; // YYYY-MM-DD
  slots: SkillSlotEligibility[];
}

// Matches backend AcceptBroadcastResultDto exactly — the discriminated
// response of POST /work-requests/broadcasts/:id/accept. A lost first-accept
// race returns `requirement_fulfilled`, not an error — no assignment is
// created, and the caller must not treat this as a failure.
export type AcceptBroadcastResult =
  | { status: 'accepted'; assignment_id: string; job_request_id: string; skill: SkillTag | null }
  | { status: 'requirement_fulfilled'; job_request_id: string; skill: SkillTag | null };

// Backend list endpoints return the array directly in body.data.
// Pagination metadata (page, per_page, total) is in body.pagination but
// is not extracted by the request() helper — use T[] for list calls.
export interface BackendPagination {
  page: number;
  per_page: number;
  total: number;
  total_pages: number;
  has_next: boolean;
  has_prev: boolean;
}

// SPEC-DOCUMENTS-001@0.1.4 FROZEN (GD-16). Matches backend WorkerDocumentDto
// exactly (backend/src/modules/documents/types.ts).
/**
 * Mirrors the backend `DocumentCategory` enum (prisma/schema.prisma) exactly.
 *
 * There is deliberately no `GENERAL` member. One used to exist here and on no
 * server: it was the UploadDocumentCard's DEFAULT selection, so any worker who
 * picked a file and uploaded without touching the category dropdown got a 422
 * ("Invalid enum value ... received 'GENERAL'") every single time. Adding a
 * catch-all here again silently breaks uploads on the default path.
 */
export type DocumentCategory = 'WORK_PERMIT' | 'TAX_NUMBER' | 'SOCIAL_SECURITY_NUMBER' | 'HEALTH_INSURANCE' | 'ID_CARD' | 'PASSPORT' | 'ADDRESS' | 'CONTRACT_SCAN';

export interface WorkerDocument {
  id: string;
  worker_id: string;
  uploaded_by_id: string;
  category: DocumentCategory;
  // null when URL generation is deferred/unavailable in this environment.
  presigned_url: string | null;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  expires_at: string | null;
  is_work_permit: boolean;
  created_at: string;
  updated_at: string;
}

// SPEC-CONSENT-001@0.2.0 FROZEN (ADR-015/ADR-037, GD-17). Matches backend
// consent/types.ts exactly. Only the daily-access-gate instance is consumed
// here — chatbot-data-processing has no consuming module yet (Chatbot is
// unbuilt, out of MVP scope), matching frontend/lib/types.ts's identical
// exclusion.
export const DAILY_ACCESS_GATE_INSTANCE = 'daily-access-gate';

// Discriminated result, not a thrown error for "no decision yet"
// (RULE-CONSENT-06). A decision from a prior day or a superseded notice
// version reads as `absent` again (RULE-CONSENT-02, evaluated server-side).
export interface DocumentCompleteness {
  worker_id: string;
  work_permit_required: boolean;
  is_complete: boolean;
  missing_categories: DocumentCategory[];
  categories: Record<DocumentCategory, boolean>;
  document_count: number;
}

export type ConsentStatus =
  | { status: 'granted'; notice_version: string; decided_at: string }
  | { status: 'declined'; notice_version: string; decided_at: string }
  | { status: 'absent' };

// Response of POST /consent/request — the current notice to present before
// a decision (no decision is recorded by this call). notice_content is
// confirmed plain text server-side (no markdown/HTML), rendered verbatim.
// Structured form of the same notice, for rendering with headings and
// collapsible sections. Optional: an older backend omits it, and clients fall
// back to `notice_content`. `sections[].body` is plain text; "\n" separates
// lines and list lines start with "• ". `binding_note` is null in German.
export interface StructuredNotice {
  title: string;
  summary: string;
  sections: { heading: string; body: string }[];
  footer: string;
  binding_note: string | null;
}

export interface ConsentNotice {
  consent_instance: string;
  notice_version: string;
  notice_content: string;
  language: string;
  rtl: boolean;
  notice?: StructuredNotice | null;
}

// Body of POST /consent/decisions (self-scoped; worker_id is never
// client-supplied).
export interface RecordConsentDecisionInput {
  consent_instance: string;
  decision: 'GRANTED' | 'DECLINED';
  notice_version: string;
}

export interface ConsentRecord {
  id: string;
  worker_id: string;
  consent_instance: string;
  notice_version: string;
  decision: 'GRANTED' | 'DECLINED' | 'WITHDRAWN' | 'RENEWED';
  decided_at: string;
}

// HR / Payroll / Contract
export type ContractStatusType = 'PENDING' | 'ACTIVE' | 'EXTENDED' | 'PERMANENT';

export interface ContractDto {
  id: string;
  worker_id: string;
  template_id: string;
  position: string;
  start_date: string;
  end_date: string | null;
  status: ContractStatusType;
  scanned_document_id: string | null;
  confirmed_by_id: string | null;
  confirmed_at: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export type PayslipRequestStatusType = 'REQUESTED' | 'FULFILLED';

export interface PayslipRequestDto {
  id: string;
  worker_id: string;
  /** Additive server field (C4, 2026-12-20); absent on older backends. */
  worker_name?: string | null;
  period_start: string;
  period_end: string;
  status: PayslipRequestStatusType;
  fulfilled_by_id: string | null;
  fulfilled_at: string | null;
  escalated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreatePayslipRequestRequest {
  period_start: string;
  period_end: string;
}

/**
 * An account-deletion request (A3, App Store 5.1.1(v), owner D2+D21, 2026-12-23).
 *
 * Filing one deactivates the caller's own account at once; the deletion itself
 * (the soft-delete) happens only when a manager or admin completes it. The
 * list endpoint is already scoped server-side to requests this caller may
 * complete, so the client never filters it.
 */
export type DeletionRequestStatus = 'REQUESTED' | 'COMPLETED';

export interface DeletionRequest {
  id: string;
  status: DeletionRequestStatus;
  reason: string | null;
  created_at: string;
  completed_at: string | null;
  user: { id: string; name: string; role: string; email: string };
}

// ---------------------------------------------------------------------------
// Chatbot. Behind FEATURE_CHATBOT, off in production — every /chatbot/* route
// 404s until it is enabled, which is a supported state, not an error.
// ---------------------------------------------------------------------------

/** A quick-reply chip. Tapping one costs ZERO model tokens — L0 resolves it. */
export interface ChatbotCommandDto {
  id: string;
  label: string;
  tool: string;
}

export interface ChatbotConversationDto {
  id: string;
  status: string;
}

/**
 * One of the caller's own earlier conversations, for History (2026-09-15).
 * `opening` is their own first message, shortened -- never an assistant reply.
 */
export interface ChatbotConversationSummaryDto {
  id: string;
  started_at: string;
  status: string;
  opening: string | null;
  message_count: number;
}

/** One of the caller's own conversations, both sides, read back. */
export interface ChatbotTranscriptDto {
  id: string;
  messages: { role: 'user' | 'assistant'; text: string; at: string }[];
}

/**
 * One turn.
 *
 * Field names are camelCase because the API returns its TurnResult object
 * as-is. The web client typed these as snake_case at first, which made
 * `pendingConfirmation` permanently undefined and left high-risk writes with
 * no Confirm button — unapprovable, with nothing on screen explaining why.
 */
export interface ChatbotTurnDto {
  reply: string;
  status: string;
  route: 'L0' | 'L1' | 'L3' | 'none';
  toolInvoked?: string;
  pendingConfirmation?: {
    token: string;
    summary: string;
    toolName: string;
    /**
     * Other things to do INSTEAD, shown as buttons beside Yes/No (2026-12-11:
     * "open a job request" beside an automatic pick). Built by the server
     * from the confirmed call, never by the model; a tap sends the text as an
     * ordinary message, which abandons the waiting confirmation.
     */
    alternatives?: string[];
  };
  /**
   * Why the conversation cannot go on, when it cannot. The "Start new chat"
   * button is keyed on this, never on the reply text (see the chatbot store).
   */
  fallbackReason?: string;
  /** How full the conversation is, 0-100. The "getting long" note shows from 80. */
  usage?: { conversationPct: number };
  /**
   * Answers to tap under the reply -- close names, or the person's own
   * hotels. Tapping one only sends its text as the next message. Never sent
   * beside a `pendingConfirmation`.
   */
  suggestions?: string[];
}

/**
 * A generated report or personal export.
 *
 * `url` is a short-lived presigned link, and is `null` when file storage is
 * unconfigured on the server -- a real state, not an error, which callers
 * must render rather than turning into a dead link.
 */
export interface GeneratedReportDto {
  filename: string;
  url: string | null;
  format: 'xlsx' | 'pdf';
  rowCount: number;
  truncated: boolean;
}

// Room board (ADR-076). Mirrors frontend/lib/types.ts; keep the two in step.
export type RoomOccupancy = 'VACANT' | 'DEPARTURE' | 'STAYOVER' | 'ARRIVAL' | 'DEPARTURE_ARRIVAL' | 'OCCUPIED';
export type RoomCleaningStatus =
  | 'UNCLEAN' | 'IN_PROGRESS' | 'INSPECTION' | 'CLEAN' | 'DND' | 'OUT_OF_ORDER' | 'OUT_OF_SERVICE' | 'NO_SERVICE';
export type RoomKind = 'ROOM' | 'PUBLIC_AREA';

export interface BoardRoom {
  room_id: string;
  room_day_id: string | null;
  number: string;
  kind: RoomKind;
  /** null = nothing set for this day. Never render as vacant/clean. */
  occupancy: RoomOccupancy | null;
  cleaning_status: RoomCleaningStatus | null;
  cleaned_by: { id: string; name: string } | null;
  cleaning_started_at: string | null;
  cleaning_finished_at: string | null;
  room_log_id: string | null;
  mine: boolean;
  note: string | null;
  from_typed_log: boolean;
  /** Room assignment and timing (owner, 2026-12-15). Optional for older APIs. */
  assigned_to?: { id: string; name: string } | null;
  /** False when the assignee has no live shift: the room is open to anyone. */
  assignee_on_shift?: boolean;
  assigned_to_me?: boolean;
  ideal_minutes?: number;
  actual_minutes?: number | null;
  /** Finished in under a quarter of the ideal minutes (owner D10/D23, 2026-12-20): accepted and paid as usual, but worth a look. */
  too_fast?: boolean;
  carried_over_from?: string | null;
  rework_assignment_id?: string | null;
}

export interface BoardFloor {
  id: string;
  name: string;
  counts: { departures: number; stayovers: number; arrivals: number; unclean: number; inspection: number; not_set: number };
  rooms: BoardRoom[];
}

export interface Board {
  hotel: { id: string; name: string } | null;
  day: string;
  hotels: Array<{ id: string; name: string }>;
  /** Managers only: cleaners on shift here that day (who rooms can go to). */
  staff?: Array<{ id: string; name: string }>;
  default_room_minutes?: number;
  floors: BoardFloor[];
}

export interface AssignRoomsResult {
  day: string;
  worker: { id: string; name: string } | null;
  action: 'assign' | 'unassign';
  assigned: string[];
  skipped: Array<{ room: string; reason: string }>;
  unknown: string[];
}
export interface CopyAssignmentsResult {
  from_day: string;
  to_day: string;
  assigned: Array<{ worker_id: string; rooms: string[] }>;
  skipped: Array<{ room: string; reason: string }>;
}
export interface SetRoomMinutesResult { minutes: number; rooms_updated: number; default_updated: boolean; unknown: string[] }

export interface RoomSetup {
  hotel_id: string;
  default_room_minutes?: number;
  floors: Array<{ id: string; name: string; rooms: Array<{ id: string; number: string; kind: RoomKind; active: boolean; ideal_minutes?: number | null }> }>;
}

export interface RoomSetupReadiness {
  ready: number;
  total: number;
  hotels: Array<{ id: string; name: string; rooms: number }>;
}

export interface ImportRoomsResult { created: number; updated: number; unchanged: number; floors: number }
export interface SetOccupancyResult { day: string; updated: number; marked_unclean: number; marked_clean: number; unknown: string[] }
