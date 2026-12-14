import type { CompactResult } from '../tools/registry.js';

/**
 * Deterministic response rendering.
 *
 * For a structured read, a second model call to write prose is strictly worse
 * on all three axes: it doubles tokens and latency, and it adds a surface
 * where the model can describe a shift that is not in the result set. The
 * tool already returned exactly the facts; rendering them is string work.
 *
 * Free-text synthesis is reserved for L3, where the question genuinely needs
 * reasoning over multiple results.
 */

export function renderToolResult(result: CompactResult): string {
  return result.summary;
}

/**
 * NAME WHAT THE PERSON CAN SEE.
 *
 * These three messages used to point at "the checklist" and "the quick
 * commands". Neither phrase appears anywhere in any client: what is actually
 * on screen is a row of buttons, labelled with the thing they do. Being told
 * to use something that does not exist by that name is worse than being told
 * nothing -- the person looks for it, does not find it, and concludes the app
 * is broken.
 */
const USE_THE_BUTTONS = 'You can still use the buttons below.';

/**
 * When a chat cannot go on. Rewritten 2026-12-09.
 *
 * Every one of these used to end "You can still use the buttons below." The
 * buttons are only on an EMPTY chat; by the time a cap is reached the person
 * is many messages in and there are none on screen -- the same "name what is
 * not there" mistake the note above describes, at the worst possible moment.
 * The clients now put a "Start new chat" button under a full chat (keyed on
 * `fallbackReason`, not on this text), so the message says to use THAT, and
 * says plainly that nothing is lost.
 *
 * Deliberately does not blame the person or expose a cap's value.
 */
export function renderBudgetFallback(reason: string): string {
  switch (reason) {
    case 'conversation-cap-exhausted':
    case 'turn-limit':
      return 'This chat is full. Tap "Start new chat" and I will carry on where we left off.';
    case 'daily-user-cap-exhausted':
      return 'You have used all of today\'s assistant time. It comes back tomorrow. Everything else in the app works as normal.';
    case 'monthly-cap-exhausted':
      return 'The assistant has reached its limit for this month. Everything else in the app works as normal.';
    case 'provider-unavailable':
      return 'I cannot answer right now. Tap "Start new chat" to try again in a minute; I will carry on where we left off.';
    default:
      return 'I am not available right now. Everything else in the app works as normal.';
  }
}

export function renderProviderUnavailable(): string {
  return `I cannot answer typed questions right now. ${USE_THE_BUTTONS}`;
}

/**
 * A conversation that has already finished.
 *
 * Kept SEPARATE from renderDenied() on purpose. Merging the two is what
 * produced the 2026-09-12 report where "hello" was answered "You do not have
 * access to that." -- a permission message for a condition that has nothing
 * to do with permissions, offered to someone whose only remedy is to start
 * again. Says the remedy, and does not blame the person for a cap they never
 * saw.
 */
export function renderConversationClosed(): string {
  return 'This chat has finished. Tap "Start new chat" and I will carry on where we left off.';
}

export function renderDenied(): string {
  // One message for every denial reason: which specific gate refused is not
  // something the caller should be able to probe for.
  return 'You do not have access to that.';
}

/**
 * The last resort, and the one a person is most likely to see when they are
 * already frustrated. "I did not understand that" tells them nothing about
 * what WOULD work, so it invites the same message again, reworded.
 */
export function renderUnrecognized(): string {
  return (
    'Sorry, I did not catch that. Try telling me in a few plain words -- for ' +
    'example "what are my shifts this week", "I am sick tomorrow", or "who is ' +
    'working today". You can also tap one of the buttons below.'
  );
}


/**
 * What the user is asked to approve.
 *
 * Rendered DETERMINISTICALLY from the same parsed arguments the confirmation
 * token hashes -- never phrased by a second model call. That equality is
 * what makes the confirmation meaningful: whatever a person reads here is
 * exactly what the token authorises, so an argument cannot change between
 * the sentence they approved and the call that runs.
 *
 * Arguments are listed rather than summarised in prose. A prose summary
 * would have to omit something to stay readable, and the omitted field is
 * precisely where a substituted value would hide.
 */
/**
 * Human labels for the argument keys a confirmation shows.
 *
 * The keys are internal names; the person approving is a hotel manager on a
 * phone. `worker_name` and `day` mean nothing to them, and the production
 * screen of 2026-09-10 showed exactly that, under the heading
 * `This will run: assignments.place_worker`.
 *
 * Anything not listed falls back to the key with underscores removed, so a
 * new argument degrades to something readable rather than disappearing --
 * which matters, because EVERY argument must stay visible (see below).
 */
const ARG_LABELS: Record<string, string> = {
  worker_name: 'Staff member',
  staff_name: 'Staff member',
  hotel_name: 'Hotel',
  day: 'Day',
  from: 'From',
  to: 'To',
  kind: 'Type',
  reason: 'Reason',
  status: 'Status',
  position: 'Position',
  workers_needed: 'Workers needed',
  shift_date: 'Date',
  shift_start_time: 'Starts',
  shift_end_time: 'Ends',
  room_number: 'Room',
  note: 'Note',
  notes: 'Note',
  dataset: 'Data',
  format: 'Format',
  staff_type: 'Staff type',
  count: 'Count',
  rooms: 'Rooms',
  placements: 'Shifts',
  absences: 'Away',
  new_worker_name: 'Give it to',
  new_room_number: 'Change it to',
  worker: 'Worker',
  skill: 'Skill',
  picked: 'Picked (free that day)',
  cancel_these: 'Shifts to cancel',
  periods: 'Payslip periods',
  worker_names: 'Staff members',
  changes: 'Rooms',
  except: 'Except',
  occupancy: 'Occupancy',
  // Room assignment and minutes (2026-12-15).
  summary: 'In short',
  action: 'Action',
  copy_previous_day: 'Copy the day before',
  duration: 'Time per room',
  all_rooms: 'All rooms',
  as_default: 'Hotel default',
};

/**
 * What each tool is about to do, in the words of the person approving it.
 *
 * A tool NAME is not an answer to "what am I agreeing to". Anything missing
 * from this map falls back to a plain sentence built from the tool's own
 * name, so an unmapped tool still never prints a dotted identifier.
 */
const TOOL_ACTIONS: Record<string, string> = {
  'assignments.place_worker': 'Put a worker on the schedule',
  'assignments.place_many': 'Put several workers on the schedule',
  'assignments.fill_with_free_staff': 'Pick free staff and put them on the schedule',
  'assignments.complete_my_shift': 'Mark your shift complete',
  'calendar.mark_worker_absence': 'Record a worker as away',
  'calendar.mark_my_absence': 'Record you as away',
  'calendar.withdraw_my_absence': 'Cancel your day off',
  'quality.assign_rework': 'Send a room back for rework',
  'employees.approve_application': 'Approve a job application',
  'employees.reject_application': 'Reject a job application',
  'employees.assign_to_hotel': "Change someone's main hotel",
  'job_requests.accept': 'Accept an open shift',
  'job_requests.create_broadcast': 'Raise a job request',
  'reports.export_team': 'Export a team report',
  'reports.export_my_data': 'Export your own data',
  'attendance.check_in': 'Clock you in',
  'attendance.check_out': 'Clock you out',
  'rooms.log_cleaned': 'Log a room as cleaned',
  'hr.request_payslip': 'Request your payslip',
  'notifications.mark_read': 'Mark a message as read',
  'assignments.cancel_shift': 'Cancel shifts',
  'assignments.move_shift': 'Move a shift to another day',
  'rooms.record_worker_count': "Record a worker's rooms cleaned",
  'assignments.swap_worker': 'Give a shift to someone else',
  'calendar.apply_plan': 'Apply this plan to the calendar',
  'rooms.fix_my_room': 'Change or remove a room in your log',
  'calendar.withdraw_worker_absence': "Withdraw a worker's day off",
  'job_requests.cancel_request': 'Cancel a job request',
  'users.update_my_profile': 'Update your phone or language',
  'housekeeping.set_occupancy': "Save the rooms' occupancy",
  'housekeeping.copy_occupancy': "Copy the previous day's occupancy",
  'housekeeping.set_room_status': 'Change the status of rooms',
  'housekeeping.assign_rooms': 'Give rooms to a cleaner',
  'housekeeping.set_room_minutes': 'Set how long rooms take to clean',
  'housekeeping.finish_room': 'Finish this room (it then waits for a check)',
  'hr.mark_payslip_sent': 'Mark a payslip as sent',
};

/**
 * One list entry, as a person reads it: "Anna Braun, 2026-09-21, sick".
 *
 * A plan used to be shown as raw JSON -- `[{"worker_name":"Anna Braun",...}]`
 * -- on the one screen whose entire purpose is to be checked by a manager on a
 * phone. Every VALUE is still shown; only the braces and internal keys go.
 */
function describeListEntry(entry: unknown): string {
  if (!entry || typeof entry !== 'object') return String(entry);
  return Object.values(entry as Record<string, unknown>)
    .filter((v) => v !== undefined && v !== null && v !== '')
    .map((v) => (typeof v === 'string' ? v : JSON.stringify(v)))
    // Enum values read as words: "sick", not "SICK".
    .map((v) => (/^(SICK|VACATION)$/.test(v) ? v.toLowerCase() : v))
    .join(', ');
}

/**
 * A write the model understood but could not fully fill in.
 *
 * Kept apart from renderUnrecognized(): "I did not catch that" is true when
 * nothing was understood, and false -- and costly, because it makes the
 * person start over -- when the action was clear and one detail was missing.
 * Only the argument LABELS are named, never a value the model produced.
 */
export function renderIncompleteRequest(toolName: string, argKeys: string[]): string {
  const labels = [...new Set(argKeys.filter(Boolean))].map(
    (key) => (ARG_LABELS[key] ?? key.replace(/_/g, ' ')).toLowerCase()
  );
  // Only a MAPPED action reads as a verb phrase. The fallback built from a
  // tool name does not -- the live run of 2026-09-15 produced "you want to new
  // account link" -- so an unmapped tool gets a sentence with no action in it.
  const mapped = TOOL_ACTIONS[toolName] ?? READ_ACTIONS[toolName];
  const understood = mapped ? `I understood that you want to ${mapped.toLowerCase()}, but` : 'To do that';
  if (labels.length === 0) {
    return `${understood} something in the request did not fit. Could you say it again with the name and the date?`;
  }
  // The date hint only when a DATE is what is missing. Replaying the owner's
  // words (2026-09-15), "I still need: first name. Dates can be written like
  // ..." answered a question about a new employee with advice about dates.
  const needsDate = argKeys.some((key) => /(^|_)(day|days|date|from|to|start|end)$/.test(key));
  return `${understood} I still need: ${labels.join(', ')}.${needsDate ? ' Dates can be written like "16 September" or "tomorrow".' : ''}`;
}

/** Verb phrases for READ tools, used only by renderIncompleteRequest. */
const READ_ACTIONS: Record<string, string> = {
  'users.new_account_link': 'prepare an account for a new employee',
  'reports.work_summary': 'see how much work was done',
  'reports.query_team': 'see team data',
  'rooms.team_today': "see the team's rooms",
  'calendar.check_availability': 'check whether someone is free',
  'calendar.team_absences': 'see who is off',
  'assignments.list_for_my_team': "see the team's shifts",
  'job_requests.list_for_my_team': 'see the open job requests',
};

/**
 * A CLAIM OF A CHANGE THAT NOTHING MADE.
 *
 * Live end-to-end run, 2026-09-15. After "manger not worker", Orla answered in
 * prose: "Harvir Singh has been placed on the schedule as a manager for 16, 17
 * and 18 September." No tool ran and nothing was written. A manager reading
 * that would believe the rota was covered.
 *
 * The prompt already says to answer only from what a tool returns; a prompt is
 * a request, not a control, and adding another rule there costs routing
 * accuracy (measured). This is the control, and it is narrow on purpose: it is
 * applied ONLY to a prose answer in a turn where no write ran -- writes end the
 * turn with their own summary, so on that path any completed-change claim is
 * unbacked by construction -- and not when the PREVIOUS turn really did
 * complete an action ("yes, I scheduled her" after a confirmed placement is
 * true). It matches first-person and "has been put on the schedule" claims,
 * not a report of what the data shows ("3 shifts were cancelled last week").
 */
const UNBACKED_CLAIM = [
  /\b(i|we)(['’]ve| have| had)?\s+(now\s+|just\s+|successfully\s+|also\s+)?(placed|scheduled|booked|cancell?ed|recorded|created|added|removed|moved|assigned|marked|updated|changed|approved|rejected|withdrawn|swapped)\b/i,
  /\b(has|have)\s+been\s+(placed|put|added|scheduled|booked|assigned|moved|cancell?ed|recorded|withdrawn)\s+(on|onto|to|for|from|in)\b/i,
  /\b(ich habe|wir haben)\b[^.]*\b(eingetragen|eingeplant|storniert|angelegt|gebucht|gespeichert|verschoben|zugewiesen)\b/i,
  /\b(wurde|wurden)\b[^.]*\b(eingetragen|eingeplant|storniert|angelegt|gebucht|verschoben|zugewiesen)\b/i,
  // Added 2026-12-09. Each of these is a shape a claim took, or would have
  // taken, with none of the patterns above matching it: a sentence that
  // simply ENDS at the verb ("Tahirullah has been assigned."), "is now on the
  // schedule", "successfully placed", and the German equivalents.
  /\b(has|have)\s+been\s+(successfully\s+)?(placed|put|added|scheduled|booked|assigned|moved|cancell?ed|recorded|withdrawn|created)\s*[.!]/i,
  /\b(is|are)\s+now\s+(scheduled|assigned|placed|booked|on\s+the\s+(schedule|calendar|plan|rota))\b/i,
  /\bsuccessfully\s+(placed|scheduled|assigned|booked|created|added|moved|cancell?ed|recorded)\b/i,
  /\b(ist|sind)\s+(jetzt|nun)\s+(eingeteilt|eingeplant|eingetragen|zugewiesen)\b/i,
  /\berfolgreich\s+(eingetragen|eingeplant|zugewiesen|erstellt|angelegt|gebucht|storniert)\b/i,
  // A LINK NOBODY MADE. Replaying the owner's words (2026-09-15): the account
  // tool had only asked for the name, then "yes create id" got "I already
  // created a link to make the new employee's account" and "make me that chat
  // copy" got "I provided a link to set up a new user account". There was no
  // link. A real one is the tool's own reply, returned verbatim, never prose.
  /\bI\b[^.]*\b(created|provided|sent|made|generated|shared|gave you)\b[^.]*\blink\b/i,
  /\b(ich habe|hier ist)\b[^.]*\blink\b/i,
];

export function isUnbackedActionClaim(text: string): boolean {
  return UNBACKED_CLAIM.some((pattern) => pattern.test(text));
}

export function renderUnbackedClaim(): string {
  return (
    'I have not changed anything yet. Tell me what to do -- for example "put Anna on Monday" -- ' +
    'and I will ask you to confirm before anything changes.'
  );
}

/** "assignments.place_worker" -> "Place worker", as a last resort. */
function describeToolAction(toolName: string): string {
  const mapped = TOOL_ACTIONS[toolName];
  if (mapped) return mapped;
  const tail = toolName.includes('.') ? toolName.slice(toolName.indexOf('.') + 1) : toolName;
  const words = tail.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * What the user is asked to approve.
 *
 * Rendered DETERMINISTICALLY from the same parsed arguments the confirmation
 * token hashes -- never phrased by a second model call. That equality is
 * what makes the confirmation meaningful: whatever a person reads here is
 * exactly what the token authorises, so an argument cannot change between
 * the sentence they approved and the call that runs.
 *
 * EVERY ARGUMENT IS STILL LISTED, and that has not changed. A prose summary
 * would have to omit something to stay readable, and the omitted field is
 * precisely where a substituted value would hide. What changed on
 * 2026-09-10 is only the WORDS AROUND the values: a manager was shown
 *
 *     This will run: assignments.place_worker
 *       worker_name: worker 1
 *       day: 2023-04-10
 *
 * which names an internal tool, uses internal keys, and reads like a stack
 * trace. The values are identical in both versions; only the labels differ,
 * so the property above is untouched while the screen becomes something a
 * person on a phone can actually check.
 */
export function renderConfirmationRequest(
  toolName: string,
  args: unknown,
  extra: { hotelInterpreted?: { typed: string; name: string }; footer?: string } = {}
): string {
  const entries =
    args && typeof args === 'object' && !Array.isArray(args)
      ? Object.entries(args as Record<string, unknown>)
      : [];

  const lines = entries
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => {
      const label = ARG_LABELS[key] ?? key.replace(/_/g, ' ');
      if (Array.isArray(value)) {
        return [`  ${label}:`, ...value.map((entry) => `    - ${describeListEntry(entry)}`)].join('\n');
      }
      const shown = typeof value === 'string' ? value : JSON.stringify(value);
      return `  ${label}: ${shown}`;
    });

  return [
    // "assign to east" (owner request, 2026-12-11): a partial hotel name is
    // stated as an interpretation the person is confirming, not slipped into
    // the list as if they had typed it.
    ...(extra.hotelInterpreted
      ? [`By "${extra.hotelInterpreted.typed}" I take it you mean ${extra.hotelInterpreted.name}.`, '']
      : []),
    `${describeToolAction(toolName)}:`,
    ...(lines.length > 0 ? lines : ['  (nothing to change)']),
    '',
    extra.footer ?? 'Nothing has been changed yet. Tap Yes to do it, or No to stop.',
  ].join('\n');
}

/**
 * Strip anything that names the internal tool surface out of free model text.
 *
 * FOUND IN PRODUCTION 2026-09-10. Asked "what are the options", the assistant
 * answered a hotel manager with a numbered list of `assignments.list_for_my_team`,
 * `attendance.team_status` and `calendar.check_availability` -- identifiers the
 * person cannot type, does not recognise, and was never meant to see.
 *
 * The system prompt now tells the model not to do this, but a prompt is a
 * cooperation aid, not a control (`router-l1.ts` says so about its own
 * authorization rules, for the same reason). This is the control: it runs on
 * the model's text regardless of what the model intended, so a leak requires
 * the redaction to fail rather than the model to behave.
 *
 * IT SUBSTITUTES MEANING, NOT A PLACEHOLDER. The first version replaced each
 * name with the word "that", on the reasoning that inventing a replacement
 * would put words in the model's mouth. In production that produced this,
 * when a manager asked what the assistant could do:
 *
 *     - Schedule a worker or checker: Use the name and today's date with that.
 *     - Check availability: Use that to see if someone is free today.
 *     - See who's already scheduled: Use that for today.
 *
 * Three different capabilities, all called "that". The caution was right in
 * principle and produced something worse than the leak it prevented.
 *
 * `TOOL_ACTIONS` already maps every tool to what it DOES, in the words a
 * person uses -- it was written for the confirmation screen. Reusing it here
 * puts no words in the model's mouth that the platform does not already
 * stand behind: the phrase describes the capability, not the answer, and an
 * unmapped tool still falls back to a plain sentence built from its own name
 * rather than an identifier.
 */
export function redactToolNames(text: string, toolNames: readonly string[]): string {
  if (!text) return text;

  let out = text;
  for (const name of toolNames) {
    // Escaped: tool names contain dots, which are regex wildcards -- and a
    // wildcard here would match far more than the name.
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Optional surrounding backticks: the model formats them as code, and
    // leaving an empty `` pair behind looks like a rendering bug.
    out = out.replace(new RegExp('`?' + escaped + '`?', 'g'), describeToolAction(name).toLowerCase());
  }

  return out.replace(/[ \t]{2,}/g, ' ').trim();
}
