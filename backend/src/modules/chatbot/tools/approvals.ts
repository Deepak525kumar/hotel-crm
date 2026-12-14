/**
 * TOOL APPROVALS under `ADR-053` item 4.
 *
 * The ADR approves the registry ARCHITECTURE and explicitly not any specific
 * tool: "each tool integration is its own explicit future approval".
 * `OD-CHAT-013` assigns that authority to the commissioning human.
 *
 * Constants live here rather than being restated per file so the wording of an
 * approval cannot drift between tool families, and so the scope limits below
 * are stated once and apply everywhere they are cited.
 *
 * SCOPE OF ANY APPROVAL HERE, stated precisely because a blanket reading would
 * hollow out the control it satisfies:
 *
 *   - It covers the tools that carried it ON THE DATE GIVEN, and the capability
 *     each wrapped at that time.
 *   - It is NOT standing authority for tools added afterwards. Those register
 *     as PENDING and need their own decision, which is the whole point of
 *     item 4.
 *   - It does NOT survive a change to what an approved tool does. Widening a
 *     tool's scope, risk tier or permission makes it a different capability
 *     from the one approved, and returns it to PENDING.
 *
 * `assertAllToolsApproved()` refuses to boot with any PENDING tool registered
 * while `FEATURE_CHATBOT` is on, so this is enforced rather than remembered.
 */

/** The first batch: the thirteen tools registered on 2026-09-08. */
export const APPROVED_2026_09_08 =
  'APPROVED 2026-09-08 by the commissioning human under ADR-053 item 4. ' +
  'Covers this tool as registered on that date; a later change to its scope, ' +
  'risk tier or permission requires re-approval.';

/**
 * The second batch, 2026-09-09: the shift, reporting, broadcast, team-management
 * and self-care tools.
 *
 * Granted after the registry had grown from thirteen to thirty-one, and after
 * the tool-design rules (descriptions, least privilege, deterministic
 * enforcement, capability boundaries, semantic validation, structured failures
 * and refusals, ambiguity) were made mechanical rather than conventional --
 * every tool below passes that suite, which is what made a batch approval
 * defensible rather than a leap.
 */
export const APPROVED_2026_09_09 =
  'APPROVED 2026-09-09 by the commissioning human under ADR-053 item 4. ' +
  'Covers this tool as registered on that date, after it passed the full ' +
  'tool-design rule suite; a later change to its scope, risk tier or ' +
  'permission requires re-approval.';

/**
 * The third batch, 2026-09-09: the planning tools.
 *
 * Commissioned in the same instruction that approved them -- "fix the genuine
 * gaps. and build tools from the absent list that you think are worth
 * building" -- after a route-by-route gap analysis of all 88 platform routes
 * against the then-31-tool registry was put to the commissioning human.
 *
 * The selection was delegated; the SCOPE limits above are not. Each of the
 * four wraps a read or a draft-only write inside the caller's existing scope,
 * which is what was described when the delegation was given. None of them
 * relaxes one of the capabilities that analysis recorded as deliberately
 * refused -- credentials, role and identity mutation, consent, subject-rights
 * exports, org-structure surgery, bulk import, the leaderboard's known
 * authorization gap, the audit log, operator internals, location history, or
 * manager timesheet correction. Those stay refused, and adding any of them
 * would need its own decision rather than this one.
 */
export const APPROVED_2026_09_09_PLANNING =
  'APPROVED 2026-09-09 by the commissioning human under ADR-053 item 4, as the ' +
  'planning batch (availability, staffing broadcasts, team attendance, team roster). ' +
  'Covers this tool as registered on that date; a later change to its scope, ' +
  'risk tier or permission requires re-approval.';

/**
 * THE DAILY SHIFT SUMMARY, approved 2026-09-12 on a direct instruction.
 *
 * Two transcripts were supplied with the request -- an admin's and a
 * manager's -- both refusing the same sentence ("we have 90 rooms to clean
 * ... and 10 blibe"), and the instruction was: "fix it and build their tools
 * and integrate properly." That is an explicit approval of THESE two
 * capabilities, and of nothing beyond them.
 *
 * WHAT IT COVERS. Reading and writing one hotel-day's `DailyShiftSummary`:
 * the four counts and the note the calendar's day view already edits through
 * `ShiftSummaryPanel`, for the same three roles the route has always allowed
 * (admin, regional_manager, manager) over the same hotels each of them
 * already covers. No new data, no new audience, no widened scope -- the
 * assistant is being given a surface the web app has had since 2026-08.
 *
 * WHY THE WRITE IS UNCONFIRMED, which is the only judgment call in it. It
 * changes four integers and a note on a single hotel-day; it notifies nobody,
 * pays nobody, and is corrected by saying the right number. The one way it
 * could destroy work -- a partial sentence writing zeros over counts it was
 * not told about, which the route's all-fields-required body invites -- is
 * closed in the tool itself by merging into the stored row. A confirmation
 * step would have made the assistant slower than the form it exists to
 * replace, for a write that is cheaper to fix than to confirm.
 *
 * NOT COVERED, and unchanged by this: the summary is the day's PLAN. Nothing
 * here places a worker, alters attendance, or marks a room cleaned, and a
 * later change to either tool's scope, risk tier or permission needs its own
 * approval rather than this one.
 */
/**
 * THE FIELD REPORT OF 2026-09-15, approved on a direct instruction.
 *
 * The commissioning human tried the assistant on real work, collected every
 * conversation that failed, and asked for all of them to work: "if you need to
 * build more tools build it ... you can build tools yourself though", with one
 * limit stated in the same sentence -- "ask me first before giving or changing
 * permissions". That is an explicit approval of the tools built for THOSE
 * conversations, and of nothing beyond them.
 *
 * WHAT IT COVERS. Cancelling a team member's shift, recording the rooms a
 * worker cleaned on a completed shift, a one-answer team work summary over a
 * date range, a link to the New user form with a new employee's details
 * filled in, and listing the caller's own recent conversations.
 *
 * WHAT IT DOES NOT: no role gained a permission. Every one of these declares a
 * token its role already held on 2026-09-15 (`staffing:write`,
 * `reports:read-team`, `users:write`), or is self-scoped and token-less by the
 * registry's own narrow rule. Two owner decisions taken alongside it are
 * recorded where they bind: managers stay off the cleaning calendar
 * (worker-reference.ts), and accounts are still created on the form because a
 * profile photo is mandatory (accounts.tools.ts). A later change to any of
 * these tools' scope, tier or permission needs its own approval.
 */
export const APPROVED_2026_09_15_FIELD_REPORT =
  'APPROVED 2026-09-15 by the commissioning human under ADR-053 item 4, on the ' +
  'field report of conversations that failed in real use. Covers this tool as ' +
  'registered on that date, using only permissions its roles already held; a ' +
  'later change to scope, risk tier or permission requires re-approval.';

/**
 * THE ROTA TOOLS, approved 2026-09-15 on a second direct instruction in the
 * same session: "build the tools that you think should and build the tools
 * worth", given after the field-report tools were delivered and a shortlist
 * of next tools was put to the commissioning human.
 *
 * WHAT IT COVERS. Giving an existing shift to a different in-scope worker
 * (the service's atomic reassign), and applying a dictated plan -- placements
 * and sick/vacation days together -- in one confirmed call. Both are things a
 * manager already does by hand through routes that enforce the same tokens.
 *
 * NO ROLE GAINED A PERMISSION: `staffing:write` and
 * `calendar:absence:write-team` are both held by admin, manager and regional
 * manager and by no worker or checker, as they were before this date.
 */
export const APPROVED_2026_09_15_ROTA =
  'APPROVED 2026-09-15 by the commissioning human under ADR-053 item 4, as the rota ' +
  'batch (swap a shift, apply a dictated plan). Covers this tool as registered on that ' +
  'date, using only permissions its roles already held; a later change to scope, risk ' +
  'tier or permission requires re-approval.';

/**
 * THE EVERYDAY GAPS, approved 2026-09-15 on a third instruction in the same
 * session: "build the tools ... to use that are needed". Chosen by mapping
 * every platform route against the registry and keeping only daily tasks with
 * no tool: fixing a mis-logged room, the team's rooms today, withdrawing a
 * worker's absence, and listing and cancelling staffing requests.
 *
 * NO ROLE GAINED A PERMISSION. Every token declared was already held by the
 * roles each tool serves. The one daily gap that WOULD have needed a new token
 * -- a person changing their own phone or language (`PUT /auth/profile`
 * enforces none) -- was left unbuilt, because the owner reserved permission
 * changes for their own decision.
 */
export const APPROVED_2026_09_15_EVERYDAY =
  'APPROVED 2026-09-15 by the commissioning human under ADR-053 item 4, as the everyday ' +
  'batch (room fixes, team rooms today, withdrawing a worker absence, staffing requests). ' +
  'Covers this tool as registered on that date, using only permissions its roles already ' +
  'held; a later change to scope, risk tier or permission requires re-approval.';

/**
 * THE OWN-PROFILE TOOL AND ITS TOKEN, approved 2026-09-15 ("approval for the
 * decisions"). This is the one change in the session that ADDED a permission,
 * and it was asked for before it was built: `users:profile:write-own` is held
 * by every role and denies nobody, exactly like `calendar:absence:write-own`,
 * and `PUT /auth/profile` now enforces it. Covers the caller's own phone
 * number and app language only.
 */
export const APPROVED_2026_09_15_PROFILE =
  'APPROVED 2026-09-15 by the commissioning human under ADR-053 item 4, together with ' +
  'the new users:profile:write-own token (held by every role). Covers changing the ' +
  "caller's own phone number and app language as registered on that date; a later " +
  'change to scope, risk tier or permission requires re-approval.';

export const APPROVED_2026_09_12_SHIFT_SUMMARY =
  'APPROVED 2026-09-12 by the commissioning human under ADR-053 item 4, on the ' +
  'transcripts showing both an admin and a manager refused when asked to record ' +
  "the day's room counts. Covers reading and writing one hotel-day's daily shift " +
  'summary, for the roles and hotels the existing route already allows; a later ' +
  'change to scope, risk tier or permission requires re-approval.';

export const APPROVED_2026_12_09_ORLA_TOOL_FIXES =
  'APPROVED 2026-12-09 by the commissioning human under ADR-053 item 4, by approving ' +
  'the Orla overhaul plan after the 2026-12-08 production failures (a dozen failed ' +
  'placements, a stray request, a false "has been assigned"). Covers, as registered on ' +
  'that date: job_requests.create_broadcast raising the app\'s skill-slot job request ' +
  '(raiseBroadcast) for workers or checkers; employees.assign_to_hotel resolving ' +
  'approved staff rather than applicants; quality.my_inspections narrowed to ' +
  'quality:write. A later change to scope, risk tier or permission requires re-approval.';

/**
 * The verbatim-replay fixes from 2026-09-15, ported 2026-12-11. They were
 * written on fix/zelle-field-conversations and never reached main although the
 * run log describing them did. Each one makes a tool REFUSE more, never do
 * more: no scope, risk tier or permission changes. Recorded anyway because the
 * rule here is that a tool's behaviour does not change unapproved.
 */
export const APPROVED_2026_12_11_VERBATIM_FIXES =
  'APPROVED 2026-12-11 by the commissioning human under ADR-053 item 4 ("port the ' +
  'chatbot conversation fixes"). Covers, as registered on that date: ' +
  'assignments.place_worker and a shifts-only calendar.apply_plan refusing before ' +
  'confirmation when the shift already exists; accounts.new_account_link refusing a ' +
  'description ("next employee") as a name. Each only refuses more; a later change to ' +
  'scope, risk tier or permission requires re-approval.';

/**
 * Picking free staff for a manager who gives a number and no names.
 * Requested by the owner 2026-12-11 ("suppose I say 3 cleaners at a hotel
 * ... the system should automatically check if there are any free workers in
 * the hotel group which are not on leave that day"). New tool, so its own
 * approval (ADR-053 approves the architecture, never a tool). It adds no
 * permission: `staffing:write`, which only manager, regional_manager and
 * admin hold, the same as assignments.place_many.
 */
export const APPROVED_2026_12_11_FILL_WITH_FREE_STAFF =
  'APPROVED 2026-12-11 by the commissioning human under ADR-053 item 4, as a direct request. ' +
  'Covers assignments.fill_with_free_staff as registered on that date: for one hotel-day, ' +
  "pick up to 10 free, eligible staff of the requested kind from the hotel's own group, show " +
  'them in the confirmation, and place them through assignments.place_many on Yes. A later ' +
  'change to scope, risk tier or permission requires re-approval.';

/**
 * Room board, manager tools (ROOM_BOARD_PLAN step 3, ADR-076). Approved by
 * name after the four tools were described to the owner (GD-19 §2b: the
 * plan's approval did not grant tools).
 */
export const APPROVED_2026_12_13_ROOM_BOARD_MANAGER =
  'APPROVED 2026-12-13 by the commissioning human under ADR-053 item 4 ("approve all four"). Covers, ' +
  'as registered on that date: housekeeping.set_occupancy, housekeeping.copy_occupancy (exact copy of ' +
  'the day before), housekeeping.set_room_status (at most 50 rooms) -- HIGH_RISK_WRITE, confirmed, ' +
  'rooms:write + staffing:write -- and housekeeping.board_summary (READ_ONLY, rooms:read + ' +
  'staffing:read); offered to admin, manager and regional manager only. No role gained a permission. ' +
  'A later change to scope, risk tier or permission requires re-approval.';

export const APPROVED_2026_12_13_ROOM_BOARD_WORKER =
  'APPROVED 2026-12-13 by the commissioning human under ADR-053 item 4 ("approve the three Orla worker ' +
  'tools"). Covers, as registered on that date: housekeeping.my_rooms_today (READ_ONLY, rooms:read), ' +
  'housekeeping.start_room (LOW_RISK_WRITE, unconfirmed -- undone by cancelling the start) and ' +
  'housekeeping.finish_room (LOW_RISK_WRITE, confirmed -- writes the room log and sends the room to ' +
  'inspection), rooms:write; offered to the worker role only, on their own checked-in shift. No role ' +
  'gained a permission. A later change to scope, risk tier or permission requires re-approval.';

export const APPROVED_2026_12_13_ROOM_BOARD_CHECKER =
  'APPROVED 2026-12-13 by the commissioning human under ADR-053 item 4 ("yes" to the Orla "rooms to ' +
  'check" tool). Covers, as registered on that date: housekeeping.rooms_to_check (READ_ONLY, rooms:read + ' +
  'quality:write -- held by CHECKER and ADMIN; `audience` is what limits it to checkers), offered to the checker role only, for the hotel of ' +
  'their own checked-in shift. No role gained a permission. A later change to scope, risk tier or ' +
  'permission requires re-approval.';

/**
 * The tool audit of 2026-12-14. The owner approved, in order, the merges,
 * description fixes, extensions and new tools proposed from it ("yes go
 * ahead in that order"). The one new tool it adds is named here.
 */
export const APPROVED_2026_12_14_TOOL_AUDIT =
  'APPROVED 2026-12-14 by the commissioning human under ADR-053 item 4 ("yes go ahead in that order", ' +
  'after the tool-audit report). Covers, as registered on that date: hr.mark_payslip_sent ' +
  '(HIGH_RISK_WRITE, confirmed, hr:write -- held by admin, manager and regional manager; offered to those ' +
  'roles only): marks a team member\'s open payslip requests as sent through ' +
  'hrService.fulfilPayslipRequest, which re-checks group scope per request and notifies the worker. ' +
  'No role gained a permission. A later change to scope, risk tier or permission requires re-approval.';

/**
 * Room assignment and ideal cleaning minutes (owner, 2026-12-15): "Approve
 * both" in the session that built the feature.
 */
export const APPROVED_2026_12_15_ROOM_ASSIGNMENT =
  'APPROVED 2026-12-15 by the commissioning human under ADR-053 item 4 ("Approve both"). Covers, as ' +
  'registered on that date: housekeeping.assign_rooms (assign, move, unassign or copy the previous ' +
  "day's room assignments to a cleaner on shift) and housekeeping.set_room_minutes (ideal cleaning " +
  'minutes for rooms, a floor, all rooms or the hotel default) -- HIGH_RISK_WRITE, confirmed with an ' +
  'exact preview, rooms:write + staffing:write, offered to admin, manager and regional manager only. ' +
  'Also extends board_summary, my_rooms_today, attendance.my_hours and reports.work_summary with ' +
  'assignment, minutes and earned time (reads only). No role gained a permission. A later change to ' +
  'scope, risk tier or permission requires re-approval.';
