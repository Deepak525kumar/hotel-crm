/**
 * This module (and API_BASE_URL, lib/config.ts) is written for BROWSER/
 * client-side use only, reached through the Next.js rewrite proxy
 * (next.config.ts's rewrites()) so auth cookies stay same-origin (Security
 * #4, 2026-08-09). Every current caller is a client component/hook.
 *
 * API_BASE_URL is deliberately a bare relative path ("/api/v1") — that only
 * resolves correctly when `fetch` runs in a browser (or anywhere else with
 * an ambient request/origin to resolve against). If this module is ever
 * imported from a Server Component or other Node-side code, a relative URL
 * will fail there (Node's fetch requires an absolute URL unless a request
 * context supplies one) — that caller would need its own absolute-URL
 * fetch to the backend directly, not this file's apiFetch/buildUrl.
 */
import { API_BASE_URL } from "@/lib/config";
import { useAuthStore } from "@/stores/auth";
import type {
  AcceptBroadcastInput,
  AcceptBroadcastResultDto,
  ApiEnvelope,
  Assignment,
  Attendance,
  DeletionRequest,
  AuthUser,
  UpdateProfileInput,
  Availability,
  BroadcastEligibilityDto,
  CalendarAbsence,
  ChatbotCommand,
  ChatbotConversation,
  ChatbotConversationSummary,
  ChatbotTranscript,
  ChatbotTurn,
  CalendarEntryDto,
  CheckInInput,
  ConsentNotice,
  ConsentRecord,
  ConsentStatus,
  CreateCalendarEntryInput,
  CreateHotelGroupInput,
  CreateHotelInput,
  CreateContractInput,
  CreatePayslipRequestInput,
  CreateUserInput,
  CreateVerificationInput,
  CreateWorkRequestInput,
  DashboardStats,
  HotelAnalyticsSummary,
  LeaderboardEntry,
  QualityLeaderboardEntry,
  OwnInspectionsPage,
  GeoCheckin,
  Hotel,
  HotelGroup,
  Contract,
  ListAbsencesQuery,
  ListAssignmentsQuery,
  ReworkRoundPhotos,
  ListAttendanceQuery,
  ListCalendarEntriesQuery,
  ListGeoCheckinsQuery,
  ListHotelGroupsQuery,
  ListHotelsQuery,
  ListPayslipRequestsQuery,
  ListUsersQuery,
  ListWorkRequestsQuery,
  LoginResponse,
  LogRoomsCompletedInput,
  MyRooms,
  RecordInspectionInput,
  RoomLog,
  RoomsForCheck,
  RoomsForHotels,
  MarkAbsenceInput,
  MarkAbsenceForWorkerInput,
  Notification,
  PayslipRequest,
  RaiseBroadcastInput,
  RecordConsentDecisionInput,
  RoomsCompletedEntry,
  QualityVerification,
  UpdateAssignmentInput,
  UpdateAttendanceInput,
  UpdateHotelGroupInput,
  UpdateHotelInput,
  UpdateUserInput,
  UpdateUserRoleInput,
  UpdateWorkRequestInput,
  UserDetail,
  UserSummary,
  WorkerStats,
  WorkRequest,
  WorkerDocument,
  DocumentCategory,
  DocumentCompleteness,
  UploadDocumentInput,
  EmployeeBlocklistEntry,
  EmploymentRecord,
  OrgChart,
  CreateEmploymentInput,
  ApproveEmploymentInput,
  AssignEmploymentInput,
  RejectEmploymentInput,
  DeactivateEmploymentInput,
  DeleteEmploymentInput,
  SetBlocklistInput,
  SubjectRightsBundle,
  GeneratedReport,
  Board,
  ImportRoomsResult,
  RoomCleaningStatus,
  RoomKind,
  RoomOccupancy,
  RoomSetup,
  RoomSetupReadiness,
  AssignRoomsResult,
  CopyAssignmentsResult,
  SetRoomMinutesResult,
  SetOccupancyResult,
} from "@/lib/types";

/** Error thrown by {@link apiFetch} for any non-2xx response. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  /**
   * ADR-031 D-6/PR-4a: seconds to wait before retrying, parsed from the
   * `Retry-After` header on a 429. `undefined` when absent or unparseable.
   * Originally the edge (Nginx/Cloudflare) was the sole source of a 429 (no
   * app-layer limiter, TREQ-AUTH-008); `ADR-070` (2026-08-21) narrowed that
   * for `/auth/login` only, which now also computes and sets its own
   * `Retry-After` on an app-layer per-account throttle. Either source's
   * header is parsed identically here — this field is always passed
   * through from the header, never computed client-side.
   */
  readonly retryAfterSeconds?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Retry-After (RFC 7231 §7.1.3) is either delay-seconds ("30") or an
 * HTTP-date ("Wed, 21 Oct 2026 07:28:00 GMT"). Nginx emits delay-seconds
 * today, but the header format is a property of the edge, not this app —
 * an HTTP-date is handled defensively in case the edge/CDN ever changes.
 */
function parseRetryAfter(res: Response): number | undefined {
  const header = res.headers.get("Retry-After");
  if (!header) return undefined;

  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;

  const dateMs = Date.parse(header);
  if (!Number.isNaN(dateMs)) {
    const deltaSeconds = Math.ceil((dateMs - Date.now()) / 1000);
    return deltaSeconds >= 0 ? deltaSeconds : 0;
  }

  return undefined;
}

interface ApiFetchOptions extends Omit<RequestInit, "body"> {
  /** JSON-serialisable request body, or a `FormData` instance for a
   * multipart upload (e.g. document upload) — see the `body` handling in
   * {@link apiFetch}, which skips JSON serialisation and the
   * `Content-Type` override for `FormData` so the browser can set the
   * correct multipart boundary itself. */
  body?: unknown;
  /** Attach the bearer access token. Defaults to `true`. */
  auth?: boolean;
  /** Internal: prevents infinite refresh recursion. */
  _retried?: boolean;
}

function buildUrl(path: string): string {
  return path.startsWith("http")
    ? path
    : `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

async function parseEnvelope<T>(res: Response): Promise<ApiEnvelope<T>> {
  if (res.status === 204) {
    return { status: "success", data: undefined as unknown as T };
  }
  const text = (await res.text()).trim();
  if (!text) {
    return { status: "success", data: undefined as unknown as T };
  }
  try {
    return JSON.parse(text) as ApiEnvelope<T>;
  } catch {
    throw new ApiError(res.status, "INVALID_RESPONSE", text || res.statusText);
  }
}

/**
 * ADR-031 D-3/C-7: the backend distinguishes an ordinary expired/absent
 * token (any other 401) from a revoked one (`TOKEN_REVOKED` — the account
 * was demoted, deactivated, deleted, had its password reset, or had all
 * sessions explicitly revoked by an admin since the token was issued).
 * A revoked token must never be sent through the refresh flow: the refresh
 * token itself may still be cryptographically valid, but re-issuing an
 * access token for an account in that state is exactly the stale-privilege
 * window this record exists to close. Mirrors the backend's
 * `ERROR_CODES.TOKEN_REVOKED` (`config/constants.ts`).
 */
const TOKEN_REVOKED_CODE = "TOKEN_REVOKED";

/**
 * Calls the backend refresh endpoint. The refresh token travels via the
 * httpOnly cookie -- on success the backend's Set-Cookie response updates
 * both cookies directly, nothing to write into the store. On failure the
 * session is cleared. Returns whether the refresh succeeded.
 *
 * A module-level promise de-duplicates concurrent refreshes so a burst
 * of 401s only triggers a single refresh request.
 */
let refreshInFlight: Promise<boolean> | null = null;

function refreshAccessToken(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      // Security #4: no body, no stored refresh token to read -- the
      // refresh token travels in the httpOnly cookie automatically via
      // `credentials: 'include'`. On success the backend's Set-Cookie
      // response updates both cookies directly; there is nothing to write
      // into the store here (compare to the old setTokens() call this
      // replaced).
      const res = await fetch(buildUrl("/auth/refresh"), {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        useAuthStore.getState().clear();
        return false;
      }
      return true;
    } catch {
      useAuthStore.getState().clear();
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

/**
 * Typed fetch wrapper around the backend API.
 *
 * - Serialises `body` as JSON and sets the matching `Content-Type`.
 * - Sends `credentials: 'include'` so the browser attaches the httpOnly
 *   auth cookies automatically (Security #4, 2026-08-09) -- there is no
 *   token to read or attach as a header here anymore. `auth` stays as a
 *   no-op option (kept so the ~40 existing call sites passing `auth: false`
 *   for public endpoints don't all need touching); it no longer changes
 *   what's sent, only whether a 401 triggers the refresh-and-retry below.
 * - On a 401, transparently refreshes the access token once and retries.
 * - Unwraps the success envelope, returning `data`; throws {@link ApiError}
 *   on any error response.
 */
export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const { body, auth = true, _retried = false, headers, ...rest } = options;
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;

  const finalHeaders = new Headers(headers);
  // A FormData body must NOT get an explicit Content-Type: the browser sets
  // one itself (multipart/form-data; boundary=...), which fetch can only
  // compute from the actual FormData instance it sends.
  if (body !== undefined && !isFormData && !finalHeaders.has("Content-Type")) {
    finalHeaders.set("Content-Type", "application/json");
  }

  const res = await fetch(buildUrl(path), {
    ...rest,
    credentials: "include",
    headers: finalHeaders,
    body: body === undefined ? undefined : isFormData ? (body as FormData) : JSON.stringify(body),
  });

  // TOKEN_REVOKED (ADR-031 C-7) is checked regardless of `_retried`: a
  // revocation can just as easily land on the post-refresh retry request
  // (a race between the refresh call succeeding and the retry completing)
  // as on the first attempt, and must clear credentials either way rather
  // than falling through to a generic error on the retried call.
  if (res.status === 401 && auth) {
    const peeked = await parseEnvelope<T>(res.clone());
    const isRevoked =
      peeked.status === "error" && peeked.error.code === TOKEN_REVOKED_CODE;

    if (isRevoked) {
      useAuthStore.getState().clear();
      throw new ApiError(
        res.status,
        peeked.error.code,
        peeked.error.message,
        peeked.error.details,
      );
    }

    // Attempt a single transparent refresh + retry on unauthorized.
    if (!_retried) {
      const refreshed = await refreshAccessToken();
      if (refreshed) {
        return apiFetch<T>(path, { ...options, _retried: true });
      }
    }
  }

  // ADR-031 D-6/PR-4a: a 429 from the Nginx/Cloudflare edge is not
  // guaranteed to carry the app's JSON envelope, so it is handled before
  // attempting to parse one, carrying Retry-After through unconditionally.
  // `/auth/login`'s own app-layer 429 (`ADR-070`) DOES return a real JSON
  // envelope, but is handled identically here rather than special-cased —
  // this generic message and Retry-After-only handling is correct for it
  // too, and treating every 429 the same avoids two divergent code paths.
  if (res.status === 429) {
    throw new ApiError(
      res.status,
      "RATE_LIMITED",
      "Too many requests. Please wait before trying again.",
      undefined,
      parseRetryAfter(res),
    );
  }

  const envelope = await parseEnvelope<T>(res);

  if (!res.ok || envelope.status === "error") {
    const err =
      envelope.status === "error"
        ? envelope.error
        : { code: "HTTP_ERROR", message: res.statusText };
    throw new ApiError(res.status, err.code, err.message, err.details);
  }

  return envelope.data;
}

/** High-level auth API matching the backend `/auth/*` routes. */
export const authApi = {
  login: (email: string, password: string) =>
    apiFetch<LoginResponse>("/auth/login", {
      method: "POST",
      auth: false,
      body: { email, password },
    }),

  me: () => apiFetch<AuthUser>("/auth/me"),

  /**
   * `PUT /auth/profile` (auth/routes.ts). The endpoint has existed since the
   * auth module was built but no client method called it, so the profile page
   * was read-only with no way to edit your own name or phone.
   */
  updateProfile: (input: UpdateProfileInput) =>
    apiFetch<AuthUser>("/auth/profile", {
      method: "PUT",
      body: input,
    }),

  // Security #4: no refresh token to pass -- it travels via the httpOnly
  // cookie, which the backend reads to identify and delete the right
  // session, then clears both cookies in its response.
  logout: () => apiFetch<{ message: string }>("/auth/logout", { method: "POST" }),

  requestPasswordReset: (email: string) =>
    apiFetch<{ message: string }>("/auth/password-reset", {
      method: "POST",
      auth: false,
      body: { email },
    }),

  confirmPasswordReset: (token: string, new_password: string) =>
    apiFetch<{ message: string }>("/auth/password-reset/confirm", {
      method: "POST",
      auth: false,
      body: { token, new_password },
    }),
};

/**
 * Serialises a query object into a URL search string, skipping
 * `undefined`/empty values. Returns `""` (no `?`) when nothing is set.
 */
function toQuery(params: Record<string, string | number | undefined | string[]>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      value.forEach((v) => search.append(key, String(v)));
    } else if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

/** Work requests API matching the backend `/work-requests/*` routes. */
export const workRequestsApi = {
  list: (query: ListWorkRequestsQuery = {}) => {
    const { is_broadcast, ...rest } = query;
    return apiFetch<WorkRequest[]>(
      `/work-requests${toQuery({
        ...rest,
        // The backend accepts only the literal strings "true"/"false".
        is_broadcast: is_broadcast === undefined ? undefined : is_broadcast ? "true" : "false",
      })}`,
    );
  },

  get: (id: string) => apiFetch<WorkRequest>(`/work-requests/${id}`),

  create: (input: CreateWorkRequestInput) =>
    apiFetch<WorkRequest>("/work-requests", { method: "POST", body: input }),

  update: (id: string, input: UpdateWorkRequestInput) =>
    apiFetch<WorkRequest>(`/work-requests/${id}`, {
      method: "PATCH",
      body: input,
    }),

  /** Publish a DRAFT request by transitioning it to OPEN. */
  publish: (id: string) =>
    apiFetch<WorkRequest>(`/work-requests/${id}`, {
      method: "PATCH",
      body: { status: "OPEN" },
    }),

  /** Cancel a DRAFT/OPEN/PARTIALLY_FILLED request by transitioning it to CANCELLED. */
  cancel: (id: string, reason?: string) =>
    apiFetch<WorkRequest>(`/work-requests/${id}`, {
      method: "PATCH",
      body: {
        status: "CANCELLED",
        ...(reason ? { cancellation_reason: reason } : {}),
      },
    }),

  /**
   * Job Dispatch Phase 2 (Epic 9 PR 9.7, admin/manager only): raise a
   * standalone broadcast specifying skill x headcount lines. Published
   * immediately (OPEN) — there is no DRAFT step for a broadcast. Gated
   * server-side by FEATURE_JOBDISPATCH_PHASE2 (404 while disabled).
   */
  /** eligible_count: distinct people reached (additive, MA-BC-1, 2026-12-20). */
  raiseBroadcast: (input: RaiseBroadcastInput) =>
    apiFetch<WorkRequest & { eligible_count?: number }>("/work-requests/broadcasts", {
      method: "POST",
      body: input,
    }),

  /** Job Dispatch Phase 2 (Epic 9 PR 9.7): per-skill-slot eligible-worker breakdown. */
  getBroadcastEligibility: (id: string) =>
    apiFetch<BroadcastEligibilityDto>(`/work-requests/broadcasts/${id}/eligibility`),

  /**
   * Job Dispatch Phase 2 (Epic 9 PR 9.9, any authenticated role): worker
   * accepts one skill slot. First-accept-wins; a lost race returns
   * `{status: 'requirement_fulfilled'}`, not an error.
   */
  acceptBroadcast: (id: string, input: AcceptBroadcastInput) =>
    apiFetch<AcceptBroadcastResultDto>(`/work-requests/broadcasts/${id}/accept`, {
      method: "POST",
      body: input,
    }),

  /** Job Dispatch Phase 2 (Epic 9 PR 9.10, admin/manager only): close an unfilled broadcast early. */
  manualCloseBroadcast: (id: string) =>
    apiFetch<WorkRequest>(`/work-requests/broadcasts/${id}/close`, {
      method: "POST",
    }),
};

/** Assignments API matching the backend `/assignments/*` routes. */
export const assignmentsApi = {
  list: (query: ListAssignmentsQuery = {}) =>
    apiFetch<Assignment[]>(`/assignments${toQuery({ ...query })}`),

  get: (id: string) => apiFetch<Assignment>(`/assignments/${id}`),

  update: (id: string, input: UpdateAssignmentInput) =>
    apiFetch<Assignment>(`/assignments/${id}`, { method: "PATCH", body: input }),

  /** Transition a CONFIRMED assignment to IN_PROGRESS (start the shift). */
  start: (id: string) =>
    assignmentsApi.update(id, { status: "IN_PROGRESS" }),

  /** Transition an IN_PROGRESS assignment to COMPLETED. */
  complete: (id: string) => assignmentsApi.update(id, { status: "COMPLETED" }),

  /** Cancel a CONFIRMED or IN_PROGRESS assignment with an optional reason. */
  cancel: (id: string, reason?: string) =>
    assignmentsApi.update(id, {
      status: "CANCELLED",
      ...(reason ? { cancellation_reason: reason } : {}),
    }),

  /**
   * ADR-028: logs the manager-entered rooms-completed count for this
   * assignment. Only valid once the assignment is COMPLETED (409 otherwise,
   * 2026-08-09). Strict create — a second call for the same assignment 409s
   * (ConflictError); use updateRoomsCompleted() below to correct an existing
   * entry instead. The logged entry is also readable via
   * `assignmentsApi.get(id).rooms_completed` (AssignmentDto), not just from
   * this call's own response.
   *
   * DORMANT since 2026-09-01 on the assignment detail page: that entry card
   * was retired when the room log shipped (roomsApi below), because the count
   * is now a consequence of the workers' own per-room records rather than a
   * second, hand-entered source of truth. Kept — with its PATCH sibling — on
   * purpose: the backend endpoint is unchanged, historical entries are still
   * read through `assignment.rooms_completed`, and the calendar page's
   * placement-details panel still calls both.
   */
  logRoomsCompleted: (id: string, input: LogRoomsCompletedInput) =>
    apiFetch<RoomsCompletedEntry>(`/assignments/${id}/rooms-completed`, {
      method: "POST",
      body: input,
    }),

  /**
   * Correction path for an already-logged rooms-completed entry (2026-08-09).
   * Separate from logRoomsCompleted() above so POST's existing create-once/
   * 409-on-repeat contract is untouched. 404s if nothing has been logged yet.
   */
  updateRoomsCompleted: (id: string, input: LogRoomsCompletedInput) =>
    apiFetch<RoomsCompletedEntry>(`/assignments/${id}/rooms-completed`, {
      method: "PATCH",
      body: input,
    }),

  /**
   * Job Dispatch Phase 2 (Epic 9 PR 9.5, admin/manager/regional_manager):
   * places a worker directly on the calendar for a hotel+day — no broadcast/
   * accept cycle. Gated server-side by FEATURE_JOBDISPATCH_PHASE2 (404 while
   * disabled).
   */
  createCalendarEntry: (input: CreateCalendarEntryInput) =>
    apiFetch<CalendarEntryDto>("/assignments/calendar-entries", {
      method: "POST",
      body: input,
    }),

  listCalendarEntries: (query: ListCalendarEntriesQuery = {}) =>
    apiFetch<CalendarEntryDto[]>(`/assignments/calendar-entries${toQuery({ ...query })}`),

  /**
   * Calendar grid view (drag/drop scheduling): moves a placement to a new
   * day. Day-only — hotel and worker are unchanged (product decision,
   * 2026-08-05). Same flag/role gate as createCalendarEntry above.
   */
  moveCalendarEntry: (id: string, day: string) =>
    apiFetch<CalendarEntryDto>(`/assignments/calendar-entries/${id}/move`, {
      method: "PATCH",
      body: { day },
    }),

  /**
   * Atomic reassign (2026-08-05, admin/manager/regional_manager): replaces
   * the worker on a CONFIRMED/IN_PROGRESS assignment with a new one in one
   * request. hotel/day/job_request_id carry over unchanged from the old
   * assignment — this cannot move the shift to a different hotel or day,
   * only change who's staffing it.
   */
  reassign: (id: string, workerId: string) =>
    apiFetch<{ old_assignment: Assignment; new_assignment: Assignment }>(
      `/assignments/${id}/reassign`,
      { method: "POST", body: { worker_id: workerId } },
    ),
};

/**
 * Quality API matching the backend `/quality/*` routes. `status` on a
 * verification is always server-derived from `score`, never sent by this
 * client. One entry per assignment for each endpoint — a second POST 409s.
 */
export const qualityApi = {
  /**
   * CRR §15: the checker uploads a photo WITH the rating, so this always
   * sends multipart -- even with no files. One code path: the backend route
   * parses multipart either way, and a JSON body would need a second parser
   * for the no-photo case.
   */
  createVerification: (input: CreateVerificationInput, photos: File[] = []) => {
    const form = new FormData();
    form.append("assignment_id", input.assignment_id);
    // room_number was declared REQUIRED on the input type but never appended
    // to the form (found 2026-09-01), so every call this wrapper made was
    // rejected by the server's own `A room number is required` — tsc had
    // nothing to say, because the field was present on the argument and
    // simply dropped here. Nothing in the web calls this method any more
    // (recordInspection below is the inspection write), but a silently
    // unsendable field is exactly the trap this comment exists to close.
    form.append("room_number", input.room_number);
    form.append("score", String(input.score));
    if (input.notes) form.append("notes", input.notes);
    // JSON-stringified into one field: multipart has a flat field model and
    // cannot carry a nested object. The server's schema accepts either shape.
    if (input.criteria_scores && Object.keys(input.criteria_scores).length > 0) {
      form.append("criteria_scores", JSON.stringify(input.criteria_scores));
    }
    for (const photo of photos) form.append("photos", photo);
    return apiFetch<QualityVerification>("/quality/verifications", {
      method: "POST",
      body: form,
    });
  },

  /**
   * CRR §14/§15: presigned URLs for one inspection's evidence.
   *
   * Fetched on demand rather than embedded in the verification: the URLs
   * expire in 15 minutes, so a value cached with the verification would be
   * dead by the time anyone looked at it.
   */
  verificationPhotos: (verificationId: string) =>
    apiFetch<{
      verification_id: string;
      /** The CHECKER's own photographs. */
      photos: { key: string; url: string | null }[];
      /** One group per rework attempt, each with that attempt's evidence. */
      rework_rounds: ReworkRoundPhotos[];
    }>(`/quality/verifications/${verificationId}/photos`),

  /**
   * `POST /quality/inspections` — one inspection, one request, and the ONLY
   * endpoint that accepts `room_log_id`.
   *
   * The web reached the room-first flow (2026-09-01) through this method
   * rather than createVerification() above because /quality/verifications
   * cannot link a check to the worker's own room log: its schema is not
   * `.strict()`, so a `room_log_id` sent there is silently discarded and the
   * room reads "awaiting check" forever with an inspection sitting against it.
   *
   * Always multipart, and the server requires at least one photo (CRR §15) —
   * callers should validate that before uploading rather than letting a
   * photoless submit travel over hotel wifi to be refused.
   */
  recordInspection: (input: RecordInspectionInput, photos: File[] = []) => {
    const form = new FormData();
    form.append("assignment_id", input.assignment_id);
    form.append("worker_id", input.worker_id);
    form.append("room_number", input.room_number);
    form.append("score", String(input.score));
    form.append("outcome", input.outcome);
    // Only when the checker came through the room picker. The server
    // cross-checks it against assignment/worker/room and rejects a mismatch,
    // so an omitted id is a supported fallback while a wrong one is an error.
    if (input.room_log_id) form.append("room_log_id", input.room_log_id);
    if (input.comment) form.append("comment", input.comment);
    if (input.rework_notes) form.append("rework_notes", input.rework_notes);
    // Same flat-field-model constraint as createVerification's copy.
    if (input.criteria_scores && Object.keys(input.criteria_scores).length > 0) {
      form.append("criteria_scores", JSON.stringify(input.criteria_scores));
    }
    for (const photo of photos) form.append("photos", photo);
    return apiFetch<{
      verification: QualityVerification;
      /** Non-null only for `outcome: "rework"`. */
      rework_assignment: Assignment | null;
    }>("/quality/inspections", { method: "POST", body: form });
  },

  /** CRR §14: assign rework for a failed inspection to the same worker. */
  assignRework: (input: { verification_id: string; notes: string }) =>
    apiFetch<Assignment>("/quality/rework", { method: "POST", body: input }),

  /**
   * CRR §14, the other half of assignRework: the WORKER uploads the fix and
   * marks the rework done. Deliberately not gated on `quality:write` server
   * side -- the checker inspects, the worker completes -- and self-scoped
   * there to the rework assignment's own worker, so no worker_id is sent
   * from here.
   *
   * Added 2026-09-01: the worker app has had this since CRR §14 shipped, but
   * the web had no method and no surface, so a worker who picked up their
   * rework on a laptop could see "rework pending" and had no way to clear it.
   *
   * At least one photo is required (the server rejects an empty upload) --
   * the evidence IS the completion record, so there is nothing to submit
   * without it.
   */
  completeRework: (assignmentId: string, photos: File[]) => {
    const form = new FormData();
    for (const photo of photos) form.append("photos", photo);
    return apiFetch<unknown>(
      `/quality/rework/${encodeURIComponent(assignmentId)}/complete`,
      { method: "POST", body: form },
    );
  },

  // createRating() and ratingPhotos() were removed 2026-08-29 with the Rating
  // model: one inspection writes ONE record now, so createVerification above
  // is the whole write and verificationPhotos its evidence. The checklist
  // those calls carried travels with createVerification.

  /**
   * ADR-067: the group-scoped peer leaderboard. NOT the same endpoint as
   * analyticsApi.leaderboard() (/analytics/leaderboard, manager/admin-only,
   * unscoped) -- this is what a worker or checker calls; scope is resolved
   * server-side from the caller and cannot be widened by a query param.
   * Mirrors mobile's api.quality.leaderboard() exactly.
   */
  /**
   * The checks THIS checker recorded. `GET /quality/my-inspections`.
   *
   * Self-scoped on the server from `req.auth` — there is no parameter naming a
   * checker, and there could not be one. The web had no route to this at all
   * until 2026-09-22: a checker could record an inspection from the assignment
   * page but never see one again afterwards, while both mobile apps have shown
   * this list since the Rating merge.
   *
   * `q` is omitted rather than sent empty. The server treats a blank `q` as "no
   * search", but sending one anyway makes every request look like a query in
   * the logs and invites a future reader to add a branch that need not exist —
   * the same reasoning as the mobile clients.
   */
  myInspections: (page = 1, perPage = 20, q?: string) =>
    apiFetch<OwnInspectionsPage>(
      `/quality/my-inspections${toQuery({
        page: String(page),
        per_page: String(perPage),
        ...(q && q.trim() ? { q: q.trim() } : {}),
      })}`,
    ),

  /**
   * The inspection history a MANAGER, RM or admin may see: scoped server-side
   * to their hotels, not to checks they recorded themselves.
   *
   * `/quality/my-inspections` filters on `verified_by_id = caller`, so the
   * History tab was permanently empty for every role it admitted except
   * checker -- an admin has never recorded an inspection (2026-09-23).
   */
  scopedInspections: (page = 1, perPage = 20, q?: string, hotelId?: string) =>
    apiFetch<OwnInspectionsPage>(
      `/quality/checks${toQuery({
        page: String(page),
        per_page: String(perPage),
        ...(q && q.trim() ? { q: q.trim() } : {}),
        ...(hotelId ? { hotel_id: hotelId } : {}),
      })}`,
    ),

  leaderboard: () => apiFetch<QualityLeaderboardEntry[]>("/quality/leaderboard"),
};

/**
 * Room-log API matching the backend `/rooms/*` routes (owner decision,
 * 2026-09-01). The worker records the rooms they finished; the checker picks a
 * ROOM to inspect and the worker comes with it.
 *
 * `day` is optional on every read and is deliberately left unset by default:
 * "today" is resolved server-side in the platform calendar timezone
 * (Europe/Berlin, rooms/service.ts toDayDate), so a browser-computed date
 * would disagree with the server for the first two hours of every day — and
 * `new Date().toISOString()` would disagree with both.
 *
 * Scope is never a client argument here: `mine` takes no worker_id at all, and
 * `hotel_id` on the picker/live-view endpoints can only NARROW what the caller
 * may already see (an out-of-scope hotel is a 403, not an empty list, so it
 * cannot be used to probe other hotels' activity).
 */
export const roomsApi = {
  /**
   * The worker's own rooms. Two lists: `rooms` for one day, and `needs_rework`
   * across ALL days — a rework raised yesterday is dated today by the server,
   * so a day-filtered list alone would hide it.
   */
  mine: (day?: string) => apiFetch<MyRooms>(`/rooms/mine${toQuery({ day })}`),

  /**
   * Every room logged on ONE shift, for that shift's own page.
   *
   * Not `forCheck`/`forHotels` filtered client-side: both are scoped to a
   * single day, so neither can show a past shift's rooms, and `forCheck`
   * excludes `worker` outright. The server scopes this one to whoever may
   * see the assignment -- its own worker, an in-scope manager/RM/checker,
   * admin -- so no day is involved at all.
   */
  forAssignment: (assignmentId: string) =>
    apiFetch<{ assignment_id: string; rooms: RoomLog[] }>(
      `/rooms/for-assignment/${assignmentId}`,
    ),

  /**
   * Logs a finished room against a shift the caller is checked in to. Worker
   * only, own shift, IN_PROGRESS or COMPLETED. 409 (with a message naming who
   * logged it) when that room is already logged today at that hotel — the
   * usual cause is two people cleaning one corridor, which is why the server's
   * own message is worth surfacing verbatim rather than a generic failure.
   * 400 on a rework shift: rooms belong to the original shift.
   */
  log: (assignmentId: string, roomNumber: string) =>
    apiFetch<RoomLog>(`/rooms/assignments/${assignmentId}/rooms`, {
      method: "POST",
      body: { room_number: roomNumber },
    }),

  /** Corrects a mis-typed room. 409 once the room has been inspected. */
  update: (roomLogId: string, roomNumber: string) =>
    apiFetch<RoomLog>(`/rooms/logs/${roomLogId}`, {
      method: "PUT",
      body: { room_number: roomNumber },
    }),

  /** Removes a mis-tapped room. 409 once the room has been inspected. */
  remove: (roomLogId: string) =>
    apiFetch<void>(`/rooms/logs/${roomLogId}`, { method: "DELETE" }),

  /**
   * Room numbers already used at this hotel, for the input's typeahead. This
   * is what lets the server keep room matching conservative (trim +
   * upper-case only, so "0412" stays distinct from "412") without workers
   * inventing three spellings of one room.
   */
  suggestions: (hotelId: string) =>
    apiFetch<{ rooms: string[] }>(`/rooms/suggestions${toQuery({ hotel_id: hotelId })}`),

  /**
   * The checker's room picker, grouped by what can be done with each room.
   * Admits manager/regional_manager/admin too — the web inspection modal uses
   * the same picker.
   */
  forCheck: (query: { day?: string; hotel_id?: string } = {}) =>
    apiFetch<RoomsForCheck>(`/rooms/for-check${toQuery({ ...query })}`),

  /**
   * Manager/RM/admin live view: rooms logged at their hotels on `day`, plus a
   * per-worker count. This is what replaced the manual rooms-completed number
   * a manager used to type in after the shift.
   */
  forHotels: (query: { day?: string; hotel_id?: string } = {}) =>
    apiFetch<RoomsForHotels>(`/rooms/for-hotels${toQuery({ ...query })}`),
};

/** Attendance API matching the backend `/attendance/*` routes. */
export const attendanceApi = {
  list: (query: ListAttendanceQuery = {}) =>
    apiFetch<Attendance[]>(`/attendance${toQuery({ ...query })}`),

  get: (id: string) => apiFetch<Attendance>(`/attendance/${id}`),

  /** Worker check-in for an assignment (backend RBAC: workers only). */
  checkIn: (input: CheckInInput) =>
    apiFetch<Attendance>("/attendance", { method: "POST", body: input }),

  update: (id: string, input: UpdateAttendanceInput) =>
    apiFetch<Attendance>(`/attendance/${id}`, { method: "PATCH", body: input }),

  /** Worker check-out: records the check-out time (defaults to now). */
  checkOut: (id: string, checkOutAt: string = new Date().toISOString()) =>
    attendanceApi.update(id, { check_out_at: checkOutAt }),

  /** Manager/checker: set the attendance status (e.g. mark ABSENT/EXCUSED). */
  setStatus: (id: string, status: NonNullable<UpdateAttendanceInput["status"]>) =>
    attendanceApi.update(id, { status }),
};

/**
 * Geo check-ins API matching the backend `/geo/checkins/*` routes
 * (SPEC-GEO-001, GD-14). Read-only from the frontend: check-in itself is
 * worker-mobile-only. RBAC/hotel scoping (admin sees all, manager sees
 * hotels in their own scope) is enforced entirely backend-side.
 */
export const geoCheckinsApi = {
  list: (query: ListGeoCheckinsQuery = {}) =>
    apiFetch<GeoCheckin[]>(`/geo/checkins${toQuery({ ...query })}`),

  get: (id: string) => apiFetch<GeoCheckin>(`/geo/checkins/${id}`),
};

/**
 * Calendar API matching the backend `/calendar/*` routes (SPEC-CALENDAR-001,
 * ADR-021). Only the availability read-model is consumed here — sick/
 * vacation self-marking is a worker-mobile-only capability with no web
 * consumer. RBAC/group scoping (self always allowed; admin all; manager/
 * regional_manager via the worker's Hotel Group; checker denied) is enforced
 * entirely backend-side.
 */

export interface DailyShiftSummary {
  /** Since 2026-12-13 the counts are derived (backend shift-summary/service.ts): rooms from the room board when it has that day, people from the shifts. */
  rooms_source?: "room_board" | "manual" | "none";
  people_source?: "shifts";
  /** null for a day nobody typed anything about (counts are all derived). */
  id: string | null;
  hotel_id: string;
  date: string;
  total_rooms: number;
  stay_over_rooms: number;
  checkout_rooms: number;
  total_people_working: number;
  notes: string | null;
  created_by_id: string | null;
  updated_by_id: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export type DailyShiftSummaryPayload = Omit<
  DailyShiftSummary,
  "id" | "hotel_id" | "date" | "created_by_id" | "updated_by_id" | "created_at" | "updated_at" | "rooms_source" | "people_source"
>;
export const calendarApi = {
  getAvailability: (workerId: string) =>
    apiFetch<Availability>(`/calendar/availability${toQuery({ worker_id: workerId })}`),

  /** REQ-CAL-T02: the caller's own absences (self-scoped, no worker_id param). */
  listOwnAbsences: () => apiFetch<CalendarAbsence[]>("/calendar/my-absences"),

  /** REQ-CAL-T03/T04/T08: marks the caller absent for one day (self-scoped). */
  markOwnAbsence: (input: MarkAbsenceInput) =>
    apiFetch<CalendarAbsence>("/calendar/my-absences", { method: "POST", body: input }),

  /**
   * Calendar grid view (admin/manager/regional_manager): absences across the
   * caller's scoped team for a bounded date range.
   */
  listAbsences: (query: ListAbsencesQuery) =>
    apiFetch<CalendarAbsence[]>(`/calendar/absences${toQuery({ ...query })}`),

  /**
   * Manager/RM/admin marks or corrects an absence on a worker's behalf
   * (2026-08-08 feature) -- group-scoped server-side via
   * isWorkerInGroupScope, distinct from markOwnAbsence's self-service path.
   */
  markAbsenceForWorker: (input: MarkAbsenceForWorkerInput) =>
    apiFetch<CalendarAbsence>("/calendar/absences", { method: "POST", body: input }),

  /**
   * Drag-to-move on the calendar grid (2026-08-08 feature). Self-service
   * (the owning worker) or a manager/RM/admin acting on the worker's
   * behalf -- the backend's own ownership/group-scope check is the real
   * gate (no route-level role restriction beyond authentication).
   */
  moveAbsence: (id: string, day: string) =>
    apiFetch<CalendarAbsence>(`/calendar/absences/${id}/move`, {
      method: "PATCH",
      body: { day },
    }),

  /**
   * Withdraw a declared absence. The backend endpoint has existed since the
   * absences feature shipped, but nothing ever called it -- a worker who
   * marked a sick day by mistake, or recovered early, had no way to undo it
   * (2026-08-13 audit). Self-service (the owning worker) or a manager/RM/
   * admin acting on their behalf; the backend's ownership/group-scope check
   * is the real gate, same as moveAbsence.
   */
  deleteAbsence: (id: string) =>
    apiFetch<void>(`/calendar/absences/${id}`, { method: "DELETE" }),

  /** Daily Shift Summary: list for a date range */
  listShiftSummaries: (hotelId: string, startDate: string, endDate: string) =>
    apiFetch<DailyShiftSummary[]>(
      `/calendar/hotels/${hotelId}/shift-summaries${toQuery({ start_date: startDate, end_date: endDate })}`
    ),

  /** Daily Shift Summary: upsert for a specific date */
  upsertShiftSummary: (hotelId: string, date: string, payload: DailyShiftSummaryPayload) =>
    apiFetch<DailyShiftSummary>(`/calendar/hotels/${hotelId}/shift-summaries/${date}`, {
      method: "PUT",
      body: payload,
    }),
};

/** Notifications API matching the backend `/notifications/*` routes. */
export const notificationsApi = {
  /** List the current user's notifications (newest first, backend-capped at 50). */
  list: () => apiFetch<Notification[]>("/notifications"),

  /** Mark a single notification as read; returns the updated record. */
  markAsRead: (id: string) =>
    apiFetch<Notification>(`/notifications/${id}/read`, { method: "POST" }),
};

/**
 * Chatbot API, matching the backend `/chatbot/*` routes.
 *
 * EVERY ROUTE 404s WHEN `FEATURE_CHATBOT` IS OFF. That was production's state
 * until 2026-09-09, when the flag was enabled after all three G2 blockers
 * closed; it remains the state of any environment with the flag off, so the
 * probe below is still how availability is decided rather than assumed.
 * A 404 is a supported condition, not an error: callers use
 * `isAvailable()` to decide whether to render the assistant at all, rather
 * than surfacing a failed request to a worker who never asked for it.
 */
export const chatbotApi = {
  /**
   * Feature probe. Resolves true only if the backend actually serves the
   * chatbot routes for this user.
   *
   * Deliberately swallows the error: a 404 here means the flag is off and a
   * 403 means this user may not use it, and in both cases the correct UI is
   * simply no assistant. Distinguishing them would leak whether an unreleased
   * feature exists.
   */
  isAvailable: async (): Promise<boolean> => {
    try {
      await apiFetch<ChatbotCommand[]>("/chatbot/commands");
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Availability AND the chips, in one request.
   *
   * `isAvailable()` above fetches `/chatbot/commands`, throws the response
   * away, and returns a boolean -- so every caller that then wanted the chips
   * fetched the SAME endpoint a second time, sequentially. Two round trips
   * for one answer, before the person has typed anything.
   *
   * That is invisible on a desktop LAN and is not invisible on a phone on
   * mobile data, which is how it was reported (2026-09-12: the assistant
   * "takes a little more time" on the apps than on the web). The request was
   * always redundant; only the network made it matter.
   *
   * `null` means no assistant -- a 404 (flag off) and a 403 (not for this
   * user) collapse deliberately, exactly as in `isAvailable()`: the right UI
   * is the same for both, and telling them apart leaks whether an unreleased
   * feature exists.
   */
  probeCommands: async (): Promise<ChatbotCommand[] | null> => {
    try {
      return await apiFetch<ChatbotCommand[]>("/chatbot/commands");
    } catch {
      return null;
    }
  },

  /** The quick-reply chips. Each one answers with ZERO model tokens. */
  commands: () => apiFetch<ChatbotCommand[]>("/chatbot/commands"),

  /**
   * `continueFrom` is the id of a chat that filled up: the new one carries on
   * where it stopped (the server checks it is the caller's own).
   */
  startConversation: (continueFrom?: string) =>
    apiFetch<ChatbotConversation>("/chatbot/conversations", {
      method: "POST",
      body: continueFrom ? { continue_from: continueFrom } : {},
    }),

  /** The caller's OWN conversations from the last 30 days, newest first. */
  listConversations: () => apiFetch<ChatbotConversationSummary[]>("/chatbot/conversations"),

  /** One of the caller's own conversations, both sides, for reading back. */
  getTranscript: (conversationId: string) =>
    apiFetch<ChatbotTranscript>(`/chatbot/conversations/${conversationId}/messages`),

  /**
   * One turn. Exactly ONE of `text`, `commandId` or `confirmToken` is sent --
   * the backend rejects any other combination, and a confirmation carries no
   * text precisely so there is nothing to alter between what the user
   * approved and what runs.
   */
  sendMessage: (
    conversationId: string,
    input: { text?: string; commandId?: string; confirmToken?: string },
  ) =>
    apiFetch<ChatbotTurn>(`/chatbot/conversations/${conversationId}/messages`, {
      method: "POST",
      body: {
        ...(input.text !== undefined ? { text: input.text } : {}),
        ...(input.commandId !== undefined ? { command_id: input.commandId } : {}),
        ...(input.confirmToken !== undefined ? { confirm_token: input.confirmToken } : {}),
      },
    }),
};

/** Hotels API matching the backend `/crm/hotels/*` routes. */
export const hotelsApi = {
  list: (query: ListHotelsQuery = {}) =>
    apiFetch<Hotel[]>(`/crm/hotels${toQuery({ ...query })}`),

  get: (id: string) => apiFetch<Hotel>(`/crm/hotels/${id}`),

  create: (input: CreateHotelInput) =>
    apiFetch<Hotel>("/crm/hotels", { method: "POST", body: input }),

  update: (id: string, input: UpdateHotelInput) =>
    apiFetch<Hotel>(`/crm/hotels/${id}`, { method: "PATCH", body: input }),

  /** Soft-delete (deactivate) a hotel. Admin-only backend-side; returns 204. */
  /**
   * Soft delete: removes the hotel from operations but preserves history and
   * leaves it restorable. Never destroys the row -- a true purge, if ever
   * needed, is a separate operation.
   */
  remove: (id: string) =>
    apiFetch<void>(`/crm/hotels/${id}`, { method: "DELETE" }),

  // Entity lifecycle (2026-08-07). Deactivate/reactivate are the temporary,
  // reversible pair; restore is the inverse of remove().
  deactivate: (id: string) =>
    apiFetch<Hotel>(`/crm/hotels/${id}/deactivate`, { method: "POST" }),
  reactivate: (id: string) =>
    apiFetch<Hotel>(`/crm/hotels/${id}/reactivate`, { method: "POST" }),
  restore: (id: string) =>
    apiFetch<Hotel>(`/crm/hotels/${id}/restore`, { method: "POST" }),
};

/** Hotel Groups API matching the backend `/crm/hotel-groups/*` routes. */
export const hotelGroupsApi = {
  list: (query: ListHotelGroupsQuery = {}) =>
    apiFetch<HotelGroup[]>(`/crm/hotel-groups${toQuery({ ...query })}`),

  get: (id: string) => apiFetch<HotelGroup>(`/crm/hotel-groups/${id}`),

  create: (input: CreateHotelGroupInput) =>
    apiFetch<HotelGroup>("/crm/hotel-groups", { method: "POST", body: input }),

  update: (id: string, input: UpdateHotelGroupInput) =>
    apiFetch<HotelGroup>(`/crm/hotel-groups/${id}`, {
      method: "PATCH",
      body: input,
    }),

  /** Soft delete, as of 2026-08-07 -- previously destroyed the row. */
  remove: (id: string) =>
    apiFetch<void>(`/crm/hotel-groups/${id}`, { method: "DELETE" }),

  deactivate: (id: string) =>
    apiFetch<HotelGroup>(`/crm/hotel-groups/${id}/deactivate`, { method: "POST" }),
  reactivate: (id: string) =>
    apiFetch<HotelGroup>(`/crm/hotel-groups/${id}/reactivate`, { method: "POST" }),
  restore: (id: string) =>
    apiFetch<HotelGroup>(`/crm/hotel-groups/${id}/restore`, { method: "POST" }),
};

/** Analytics API matching the backend `/analytics/*` routes (manager/admin). */
export const analyticsApi = {
  /** Aggregate stats, optionally scoped to a single hotel. */
  stats: (hotelId?: string) =>
    apiFetch<DashboardStats>(`/analytics/stats${toQuery({ hotel_id: hotelId })}`),

  /** Worker leaderboard, optionally scoped to a single hotel. */
  leaderboard: (hotelId?: string) =>
    apiFetch<LeaderboardEntry[]>(
      `/analytics/leaderboard${toQuery({ hotel_id: hotelId })}`,
    ),

  /** Operational summary for a single hotel. */
  hotelSummary: (hotelId: string) =>
    apiFetch<HotelAnalyticsSummary>(`/analytics/hotel-summary/${hotelId}`),

  /**
   * GD-06: the caller's own stats (self-scoped, any authenticated role, no
   * `analytics:read` gate). A distinct shape from `stats()`, not the same
   * data filtered — resolves the mobile-worker dashboard's previously-
   * silent 403 against the admin/manager-only /stats route.
   */
  myStats: () => apiFetch<WorkerStats>("/analytics/my-stats"),
};

/** Users API matching the backend `/users/*` routes. */
export const usersApi = {
  list: (query: ListUsersQuery = {}) =>
    apiFetch<UserSummary[]>(`/users${toQuery({ ...query })}`),

  get: (id: string) => apiFetch<UserDetail>(`/users/${id}`),

  /**
   * Always multipart: the profile photo is mandatory (backend enforces this
   * with a 400 when `photo` is missing from the request), so there is no
   * JSON-body code path to keep in sync with this one.
   */
  create: (input: CreateUserInput, photo: File) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(input)) {
      if (value === undefined || value === null) continue;
      // Arrays (today: `skills`) go as ONE JSON field. Multipart has a flat
      // field model with no array type, and String(["A","B"]) would send
      // "A,B" -- which the server's enum check would then reject as a single
      // unknown value. The schema parses this field with JSON.parse for
      // exactly this reason (users/types.ts), the same convention
      // qualityApi.createVerification uses for criteria_scores.
      if (Array.isArray(value)) {
        if (value.length > 0) form.append(key, JSON.stringify(value));
        continue;
      }
      form.append(key, String(value));
    }
    form.append("photo", photo);
    return apiFetch<UserDetail>("/users", { method: "POST", body: form });
  },

  /** Update a user's profile fields. The backend route is a PUT, not a PATCH. */
  update: (id: string, input: UpdateUserInput) =>
    apiFetch<UserDetail>(`/users/${id}`, { method: "PUT", body: input }),

  /**
   * Assign/change a user's role — the dedicated Admin-only endpoint
   * (ADR-030 D-4a). Distinct from `update()`: sending `role` to `PUT /users/:id`
   * is rejected at the backend's schema boundary once FEATURE_GD02_MATRIX is
   * on, and doesn't reach `regional_manager` even when it's off.
   */
  updateRole: (id: string, input: UpdateUserRoleInput) =>
    apiFetch<UserDetail>(`/users/${id}/role`, { method: "PUT", body: input }),

  /**
   * Change the account's sign-in email. Admin and Regional Manager only, and a
   * dedicated endpoint rather than a field on update() -- PUT /users/:id also
   * admits a hotel-scoped manager, who must not be able to express this.
   *
   * Revokes the user's sessions server-side and notifies them at both the old
   * and the new address.
   */
  updateEmail: (id: string, email: string) =>
    apiFetch<UserDetail>(`/users/${id}/email`, { method: "PUT", body: { email } }),

  /**
   * Open right-to-erasure requests this caller may complete, already scoped
   * server-side (A3 / App Store 5.1.1(v), owner D2+D21, 2026-12-23).
   */
  deletionRequests: () =>
    apiFetch<DeletionRequest[]>("/users/deletion-requests"),

  /**
   * Complete a deletion request: soft-deletes the account. 403 when the
   * caller may not complete this particular request.
   */
  completeDeletion: (requestId: string) =>
    apiFetch<DeletionRequest>(`/users/deletion-requests/${requestId}/complete`, {
      method: "POST",
    }),

  /** Soft-delete (deactivate) a user account. Admin-only backend-side. */
  remove: (id: string) =>
    apiFetch<void>(`/users/${id}`, { method: "DELETE" }),

  /**
   * ADR-031 D-4: admin-only incident-response action. Bumps the account's
   * token_generation so every existing access/refresh token stops
   * validating — deliberately distinct from `remove()` (deactivate), which
   * this leaves untouched. Doesn't touch Session rows; that's logout's job.
   */
  revokeSessions: (id: string) =>
    apiFetch<{ message: string }>(`/users/${id}/revoke-sessions`, {
      method: "POST",
    }),
};

/**
 * Documents API matching the backend `/documents/*` routes
 * (SPEC-DOCUMENTS-001 @0.1.4 FROZEN, GD-16). GD-16's RBAC model: self-upload
 * (worker) + manager-upload only, hotel-scoped read via `checkWorkerScope()`
 * — enforced backend-side; this client passes `worker_id` through, never a
 * client-declared actor identity.
 */
export const documentsApi = {
  list: (workerId: string, category?: DocumentCategory) =>
    apiFetch<WorkerDocument[]>(
      `/documents/workers/${workerId}/documents${toQuery(category ? { category } : {})}`,
    ),

  get: (documentId: string) =>
    apiFetch<WorkerDocument>(`/documents/documents/${documentId}`),

  /**
   * `work_permit_required` has no backend source of truth (no field records
   * whether a worker needs one) — the caller declares it at query time, same
   * as the backend's own `IF-DOC-GetDocumentCompleteness` contract.
   */
  completeness: (workerId: string, workPermitRequired: boolean) =>
    apiFetch<DocumentCompleteness>(
      `/documents/workers/${workerId}/documents/completeness${toQuery({ work_permit_required: String(workPermitRequired) })}`,
    ),

  /**
   * Uploads a file for a worker. `file` is attached as the multipart `file`
   * field the backend's `upload.single('file')` middleware expects
   * (documents/routes.ts, PR #247); every other field in `input` is sent as
   * an accompanying form field. `file_size_bytes` is never sent — the
   * backend derives it server-side from the parsed file (RULE-DOC-09).
   */
  upload: (workerId: string, file: File, input: UploadDocumentInput) => {
    const form = new FormData();
    form.set("file", file);
    form.set("category", input.category);
    form.set("original_filename", input.original_filename);
    form.set("mime_type", input.mime_type);
    if (input.is_work_permit !== undefined) {
      form.set("is_work_permit", String(input.is_work_permit));
    }
    if (input.expires_at) form.set("expires_at", input.expires_at);

    return apiFetch<WorkerDocument>(`/documents/workers/${workerId}/documents`, {
      method: "POST",
      body: form,
    });
  },

  /**
   * 2026-08-13 (worker edit/replace fix): self-only on the backend
   * (documentService.deleteDocument — a worker may delete only their own
   * document; no other role is granted this route at all, so reviewers stay
   * view-only by construction). Delete-then-reupload is how "editing" works
   * for this immutable-file-object storage model.
   */
  delete: (documentId: string) =>
    apiFetch<{ deleted: boolean }>(`/documents/documents/${documentId}`, { method: "DELETE" }),
};

/**
 * HR — Payslip Requests API matching the backend `/hr/payroll` and
 * `/hr/payroll/:request_id/fulfil` routes (SPEC-HR-001 REVIEW @0.2.9,
 * ADR-039: request-tracking only, no payroll computation).
 */
export const hrApi = {
  listPayrollRequests: (query: ListPayslipRequestsQuery = {}) =>
    apiFetch<PayslipRequest[]>(`/hr/payroll${toQuery({ ...query })}`),

  /** Manager/Admin creates a payslip request on a worker's behalf. */
  createPayrollRequest: (input: CreatePayslipRequestInput) =>
    apiFetch<PayslipRequest>("/hr/payroll", { method: "POST", body: input }),

  /**
   * Worker self-service (POST /hr/payslip-requests, requireRole('worker')):
   * worker_id is always req.auth.userId server-side, never client-supplied
   * -- only the period is sent. Distinct endpoint from createPayrollRequest
   * above, which is the manager/admin-initiated equivalent.
   */
  requestPayslip: (input: { period_start: string; period_end: string }) =>
    apiFetch<PayslipRequest>("/hr/payslip-requests", { method: "POST", body: input }),

  /** Marks a REQUESTED payslip request as fulfilled (payslip emailed). */
  fulfilPayrollRequest: (requestId: string) =>
    apiFetch<PayslipRequest>(`/hr/payroll/${requestId}/fulfil`, {
      method: "POST",
    }),

  /**
   * IF-HR-GetContractStatus: the worker's most recent contract, or `null`
   * if none has been created yet. Worker self-access and Manager group-scope
   * are both enforced backend-side (OD-HR-10 / FIND-SEC-HR-03).
   */
  getContractStatus: (workerId: string) =>
    apiFetch<Contract | null>(`/hr/workers/${workerId}/contract-status`),

  /** Manager/Admin creates a contract (REQ-HR-001); requires a recorded Personalfragebogen. */
  createContract: (input: CreateContractInput) =>
    apiFetch<Contract>("/hr/contracts", { method: "POST", body: input }),

  /**
   * 2026-08-13 contract feature: URL for the single default contract PDF
   * (GET /hr/workers/:worker_id/contract-download). Not fetched as JSON —
   * `API_BASE_URL` is same-origin (lib/config.ts), so a direct navigation
   * (`window.open`/`<a href>`) carries the session cookie automatically and
   * the backend's `Content-Disposition: attachment` header triggers a
   * native browser download with no blob/fetch handling needed client-side.
   * Same worker-self / manager-RM-group-scope / admin-unscoped read gate as
   * getContractStatus (hr/routes.ts's requireContractReadAccess()).
   */
  defaultContractDownloadUrl: (workerId: string) =>
    `${API_BASE_URL}/hr/workers/${workerId}/contract-download`,

  /** IF-HR-UploadSignedContract: attaches the scanned signed contract file. */
  uploadSignedContract: (workerId: string, file: File) => {
    const form = new FormData();
    form.set("file", file);
    return apiFetch<Contract>(`/hr/workers/${workerId}/contract-scan`, {
      method: "POST",
      body: form,
    });
  },

  /** IF-HR-ConfirmContractSigned: Manager/Admin confirms the scanned contract, activating it. */
  confirmContractSigned: (workerId: string) =>
    apiFetch<Contract>(`/hr/workers/${workerId}/contract-confirm`, {
      method: "POST",
    }),

  /** RULE-HR-06/ADR-040: confirms continuation/permanence (PENDING/ACTIVE → EXTENDED/PERMANENT). */
  extendContract: (workerId: string) =>
    apiFetch<Contract>(`/hr/workers/${workerId}/contract-extend`, {
      method: "POST",
    }),

  /** RULE-HR-07/ADR-040 path (a): explicit manager "do not continue" action. */
  lapseContract: (workerId: string) =>
    apiFetch<Contract>(`/hr/workers/${workerId}/contract-lapse`, {
      method: "POST",
    }),
};

/**
 * Employee Management API (SPEC-EMP-001). `employee_id` is
 * employee-management's own human-facing identifier, distinct from a
 * `User.id` — `getByUserId` is the one lookup that resolves a `User.id` to
 * its `EmploymentRecord` (or `null` if the worker hasn't been onboarded yet);
 * every other method here is keyed by `employee_id`, which callers must
 * already know (e.g. from a prior `getByUserId`/`create` response).
 */
export const employeesApi = {

  update: (employeeId: string, data: Partial<{ job_title: string; employment_type: string; skills: string[] }>) =>
    apiFetch(`/employees/${employeeId}`, {
      method: "PATCH",
      body: data,
    }),

  /** Resolves a user's EmploymentRecord, or `null` if none exists yet (not a 404). Any role holding `employees:read` may call this; per-record visibility (self / group-scope / admin) is enforced service-side. */
  getByUserId: (userId: string) =>
    apiFetch<EmploymentRecord | null>(`/employees/by-user/${userId}`),

  /** Fetches the review queue for the current manager/admin (ADR-065). */
  getReviewQueue: () =>
    apiFetch<EmploymentRecord[]>('/employees/review-queue'),

  /** Creates the EmploymentRecord for an existing worker `User` (Admin-only). Starts `PENDING`. */
  create: (input: CreateEmploymentInput) =>
    apiFetch<EmploymentRecord>(`/employees`, { method: "POST", body: input }),

  /*
   * Lifecycle actions (REQ-EMP-002 rework, 2026-08-06). Replaces the old
   * single `lifecycleSignal` endpoint — see the ApproveEmploymentInput etc.
   * doc comments in lib/types.ts for why one endpoint per action.
   *
   * Permission split (ADR-030 §3 C-16 amendment): submit/approve/reject/
   * deactivate/reactivate/rehire admit Admin or a scoped Manager/Regional
   * Manager (their own hotel group). delete/restore stay Admin-only — they
   * cross the account boundary (soft-deletes/restores the User too).
   */

  /** PENDING -> PENDING (sets submitted_for_review_at; not a status change). */
  submitForReview: (employeeId: string) =>
    apiFetch<EmploymentRecord>(`/employees/${employeeId}/submit-for-review`, { method: "POST" }),

  /** PENDING -> ACTIVE. Fails if the record was never submitted for review. */
  approve: (employeeId: string, input: ApproveEmploymentInput = {}) =>
    apiFetch<EmploymentRecord>(`/employees/${employeeId}/approve`, { method: "POST", body: input }),

  /** Assigns an approved record (Manager/Regional Manager) to their target scope. */
  assign: (employeeId: string, input: AssignEmploymentInput) =>
    apiFetch<EmploymentRecord>(`/employees/${employeeId}/assign`, { method: "POST", body: input }),

  /** PENDING -> REJECTED. */
  reject: (employeeId: string, input: RejectEmploymentInput = {}) =>
    apiFetch<EmploymentRecord>(`/employees/${employeeId}/reject`, { method: "POST", body: input }),

  /** ACTIVE -> DEACTIVATED (temporary pause: leave/seasonal/suspension). Cancels future assignments. */
  deactivate: (employeeId: string, input: DeactivateEmploymentInput) =>
    apiFetch<EmploymentRecord>(`/employees/${employeeId}/deactivate`, { method: "POST", body: input }),

  /** DEACTIVATED -> ACTIVE, direct — the paused employee returns, no re-approval. */
  reactivate: (employeeId: string) =>
    apiFetch<EmploymentRecord>(`/employees/${employeeId}/reactivate`, { method: "POST" }),
  triggerReonboarding: (employeeId: string) =>
    apiFetch<EmploymentRecord>(`/employees/${employeeId}/trigger-reonboarding`, { method: "POST" }),

  /** REJECTED -> ACTIVE, direct — a previously-declined applicant is taken on after all. */
  rehire: (employeeId: string) =>
    apiFetch<EmploymentRecord>(`/employees/${employeeId}/rehire`, { method: "POST" }),

  /** ACTIVE/DEACTIVATED/REJECTED -> DELETED (left the company). Admin-only; also soft-deletes the User account. */
  deleteEmployee: (employeeId: string, input: DeleteEmploymentInput) =>
    apiFetch<EmploymentRecord>(`/employees/${employeeId}/delete`, { method: "POST", body: input }),

  /** DELETED -> PENDING (a true rehire; re-approval required). Admin-only; also restores the User account. */
  restore: (employeeId: string) =>
    apiFetch<EmploymentRecord>(`/employees/${employeeId}/restore`, { method: "POST" }),

  listBlocklist: (hotelId: string) =>
    apiFetch<EmployeeBlocklistEntry[]>(`/employees/hotels/${hotelId}/blocklist`),

  /** Admin + Regional Manager (own group) only, gated on `org_chart:read` (ADR-060). */
  getOrgChart: (hotelGroupId: string) =>
    apiFetch<OrgChart>(`/employees/hotel-groups/${hotelGroupId}/org-chart`),

  /** Manager/Admin blocks an employee from assignment at this hotel; `reason` is required. */
  setBlocklist: (hotelId: string, input: SetBlocklistInput) =>
    apiFetch<EmployeeBlocklistEntry>(`/employees/hotels/${hotelId}/blocklist`, {
      method: "POST",
      body: input,
    }),
};

/**
 * Consent API matching the backend `/consent/*` routes (SPEC-CONSENT-001@0.2.0
 * FROZEN, ADR-015/ADR-037, GD-17). Every write is self-scoped — worker_id is
 * always the authenticated caller, never a client-supplied field.
 */
export const consentApi = {
  /**
   * Whether the daily gate is enforced for THIS caller. Separate from
   * getStatus because it answers an operational question (is enforcement on?)
   * rather than a consent one, and so the FEATURE_CONSENT_GATE kill switch
   * reaches this screen and not just the API.
   */
  getGateState: () => apiFetch<{ enforced: boolean }>("/consent/gate-state"),

  getStatus: (consentInstance: string) =>
    apiFetch<ConsentStatus>(`/consent/status${toQuery({ consent_instance: consentInstance })}`),

  /** Fetches the current notice to present before a decision (no decision is recorded). */
  requestNotice: (consentInstance: string, language?: string) =>
    apiFetch<ConsentNotice>("/consent/request", {
      method: "POST",
      body: { consent_instance: consentInstance, ...(language ? { language } : {}) },
    }),

  recordDecision: (input: RecordConsentDecisionInput) =>
    apiFetch<ConsentRecord>("/consent/decisions", { method: "POST", body: input }),

  /** Immediately supersedes today's grant — the next status check reads as `absent`. */
  withdraw: (consentInstance: string) =>
    apiFetch<ConsentRecord>("/consent/withdraw", {
      method: "POST",
      body: { consent_instance: consentInstance },
    }),
};

/**
 * Compliance API matching the backend `/compliance/*` routes
 * (SPEC-COMPLIANCE-001@0.1.0 REVIEW). Self-scoped only — no Admin/DPO-on-
 * behalf-of-worker caller class exists for this interface.
 */
export const complianceApi = {
  /** GDPR subject-rights export: the caller's own documents, consent history, and audit trail. */
  exportMyData: () =>
    apiFetch<SubjectRightsBundle>("/compliance/subject-rights-export", {
      method: "POST",
    }),
};

/**
 * Reporting and export (`/reports/*`).
 *
 * TWO EXPORTS EXIST AND THEY ARE NOT THE SAME THING, which matters because
 * both could reasonably be called "export my data":
 *
 *   - `complianceApi.exportMyData()` returns the formal GDPR subject-rights
 *     BUNDLE as JSON: documents, consent history, audit trail. It is the
 *     legal artefact, and it is not readable by a normal person.
 *   - `reportsApi.exportMine()` returns a link to an .xlsx WORKBOOK of the
 *     operational record a person actually recognises -- their shifts,
 *     attendance, absences, rooms logged, and assistant messages.
 *
 * The settings page offers the spreadsheet, because that is what somebody
 * means when they ask for their data. The JSON bundle stays available for a
 * formal request.
 */
export const reportsApi = {
  /**
   * The caller's own data as a spreadsheet. Available to EVERY role including
   * worker and checker -- this is the Article 15/20 right of access and
   * portability, not a management feature.
   *
   * Returns a SHORT-LIVED presigned link rather than bytes: the file is built
   * server-side and stored, so the browser is handed a URL instead of holding
   * a workbook in memory. `url` is null when file storage is unconfigured,
   * which callers must render as "unavailable" rather than as a broken link.
   */
  exportMine: (range?: { from: string; to: string }) =>
    apiFetch<GeneratedReport>("/reports/export/mine", {
      method: "POST",
      body: range ?? {},
    }),
};


/**
 * Room board (ADR-076): backend `/housekeeping/*`. Managers set up rooms and
 * save daily occupancy here; workers and checkers use the mobile apps.
 * Every call is scoped server-side -- an out-of-scope hotel is a 403.
 */
export const housekeepingApi = {
  board: (query: { hotel_id?: string; day?: string; status?: RoomCleaningStatus } = {}) =>
    apiFetch<Board>(`/housekeeping/board${toQuery(query)}`),
  setOccupancy: (input: { hotel_id: string; day?: string; rooms: Array<{ room: string; occupancy: RoomOccupancy }> }) =>
    apiFetch<SetOccupancyResult>("/housekeeping/occupancy", { method: "PUT", body: input }),
  setStatus: (roomId: string, input: { status: RoomCleaningStatus; day?: string; note?: string }) =>
    apiFetch<{ room_day_id: string; cleaning_status: RoomCleaningStatus }>(`/housekeeping/rooms/${encodeURIComponent(roomId)}/status`, { method: "PATCH", body: input }),
  readiness: () => apiFetch<RoomSetupReadiness>("/housekeeping/setup/readiness"),
  todayPrompt: () =>
    apiFetch<{ day: string; hotels: Array<{ id: string; name: string; yesterday_set: boolean }> }>("/housekeeping/today-prompt"),
  setup: (hotelId: string) => apiFetch<RoomSetup>(`/housekeeping/setup${toQuery({ hotel_id: hotelId })}`),
  seedFromHistory: (hotelId: string) =>
    apiFetch<{ hotel_id: string; rooms: string[] }>(`/housekeeping/setup/seed-from-history${toQuery({ hotel_id: hotelId })}`),
  importRooms: (hotelId: string, rooms: Array<{ floor: string; number: string; kind?: RoomKind }>) =>
    apiFetch<ImportRoomsResult>("/housekeeping/setup/rooms", { method: "POST", body: { hotel_id: hotelId, rooms } }),
  updateRoom: (roomId: string, patch: { number?: string; floor?: string; kind?: RoomKind; active?: boolean; ideal_minutes?: number | null }) =>
    apiFetch<{ id: string; number: string; kind: RoomKind; active: boolean; floor_id: string; ideal_minutes?: number | null }>(`/housekeeping/setup/rooms/${encodeURIComponent(roomId)}`, { method: "PATCH", body: patch }),
  // Room assignment and ideal minutes (owner, 2026-12-15). Managers, RMs and
  // admins; the server re-checks scope, shift and that nothing was started.
  assignRooms: (input: { hotel_id: string; day?: string; rooms: string[]; worker_id?: string | null; action?: "assign" | "unassign" }) =>
    apiFetch<AssignRoomsResult>("/housekeeping/assignments", { method: "PUT", body: input }),
  copyAssignments: (input: { hotel_id: string; from_day: string; to_day?: string }) =>
    apiFetch<CopyAssignmentsResult>("/housekeeping/assignments/copy", { method: "POST", body: input }),
  setRoomMinutes: (input: { hotel_id: string; minutes: number; rooms?: string[]; floor?: string; all_rooms?: boolean; as_default?: boolean }) =>
    apiFetch<SetRoomMinutesResult>("/housekeeping/setup/minutes", { method: "PUT", body: input }),
  // Worker-only (server: requireRole('worker')): the web room board.
  startRoom: (roomId: string) =>
    apiFetch<{ room_day_id: string; cleaning_status: RoomCleaningStatus }>(`/housekeeping/rooms/${encodeURIComponent(roomId)}/start`, { method: "POST" }),
  cancelStart: (roomId: string) =>
    apiFetch<{ room_day_id: string; cleaning_status: RoomCleaningStatus }>(`/housekeeping/rooms/${encodeURIComponent(roomId)}/cancel`, { method: "POST" }),
  finishRoom: (roomId: string) =>
    apiFetch<{ room_day_id: string; cleaning_status: RoomCleaningStatus }>(`/housekeeping/rooms/${encodeURIComponent(roomId)}/finish`, { method: "POST" }),
};
