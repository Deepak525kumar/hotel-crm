import { z } from 'zod';
import { hrService } from '../../../hr/service.js';
import { toServiceActor } from '../actor.js';
import { registerTool, type ChatRole, type CompactResult } from '../registry.js';
import { asRefusal, refuse } from '../tool-errors.js';
import {
  refuseUnresolved,
  refuseUnresolvedHotel,
  resolveHotelReference,
  resolveWorkerReference,
} from '../worker-reference.js';
import { APPROVED_2026_12_14_TOOL_AUDIT } from '../approvals.js';

/**
 * "ANNA'S PAYSLIP IS SENT" -- the manager's side of a payslip request.
 *
 * Found by the tool audit of 2026-12-14: a worker could ask Orla for a
 * payslip (hr.request_payslip), and the manager who then emailed it had to
 * open the dashboard to mark it sent. Nothing existing could be extended to
 * cover it -- the other payslip tools are the worker's own reads and writes,
 * offered to a different role -- so it is a new tool, approved by name
 * (APPROVED_2026_12_14_TOOL_AUDIT).
 *
 * Marking it sent does not send anything. It records that the manager
 * emailed the payslip, and the worker gets a push saying so -- which is why
 * it is confirmed: the push makes a claim to the worker.
 *
 * Asked with no name ("who is waiting for a payslip?") it changes nothing and
 * lists who is waiting, with a tap-to-mark option for each.
 *
 * AUTHORIZATION. hr:write is the token POST /hr/payroll/:id/fulfil checks,
 * held by admin, manager and regional manager (real ROLE_PERMISSIONS). The
 * service re-checks group scope for every request it fulfils. The person is
 * a NAME resolved inside the caller's own roster; request ids never reach
 * the model.
 */

const MANAGERS: ReadonlyArray<ChatRole> = ['admin', 'manager', 'regional_manager'];
const MAX_LISTED = 10;

const Args = z
  .object({
    worker_name: z.string().trim().min(2).max(80).optional(),
    hotel_name: z.string().trim().min(2).max(120).optional(),
    /** Filled by `prepare` from the open requests; never taken from the model. */
    periods: z.array(z.string().max(40)).max(12).optional(),
  })
  .strict();
type Args = z.infer<typeof Args>;

type Pending = { id: string; worker_id: string; period_start: string; period_end: string };

async function openRequests(actor: Parameters<typeof toServiceActor>[0], workerId?: string): Promise<Pending[]> {
  const { data } = await hrService.listPayroll(
    { ...(workerId ? { worker_id: workerId } : {}), status: 'REQUESTED' as never, page: 1, limit: 50 },
    toServiceActor(actor) as never
  );
  return (data ?? []) as Pending[];
}

const period = (p: Pending) => `${p.period_start.slice(0, 10)} to ${p.period_end.slice(0, 10)}`;

export const markPayslipSent = registerTool<Args>({
  name: 'hr.mark_payslip_sent',
  description:
    "Records that a team member's requested payslip has been emailed to them, and tells them so. Asked " +
    'with no name, it lists who is waiting for a payslip and changes nothing. Use when a manager says a ' +
    'payslip was sent, or asks who is waiting for one. Examples: ' +
    '"I sent Anna her payslip" -> worker_name="Anna"; "mark Tomasz\'s payslip as sent" -> worker_name="Tomasz"; ' +
    '"who is waiting for a payslip?" -> no arguments; "Lohnabrechnung an Anna geschickt" -> worker_name="Anna". ' +
    'It does not send the payslip itself. For your OWN payslips use hr.my_payslips or hr.request_payslip.',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,
  audience: MANAGERS,

  interfaceRef:
    'IF-HR-FulfilPayslipRequest (hr/service.ts fulfilPayslipRequest(), per open request) + IF-HR-ListPayroll (listPayroll())',
  approvalRef: APPROVED_2026_12_14_TOOL_AUDIT,

  args: Args,
  permission: 'hr:write',
  scopeCheck: 'none',

  confirmFooter: 'Nothing has been changed yet. Tap Yes to mark it sent, or No to leave it.',
  afterDecline: 'Nothing was changed.',

  prepare: async (args, actor) => {
    if (!args.worker_name) {
      const waiting = await openRequests(actor);
      if (waiting.length === 0) return refuse('NOT_FOUND', 'Nobody on your team is waiting for a payslip.');
      const names = new Map<string, number>();
      // Names through the roster read, never ids: listPayroll returns ids.
      const { getPrisma } = await import('../../../../lib/db.js');
      const people = await getPrisma().user.findMany({
        where: { id: { in: [...new Set(waiting.map((w) => w.worker_id))] } },
        select: { id: true, first_name: true, last_name: true },
      });
      const nameOf = new Map(people.map((u) => [u.id, `${u.first_name} ${u.last_name}`.trim()]));
      for (const w of waiting) {
        const n = nameOf.get(w.worker_id) ?? 'Someone';
        names.set(n, (names.get(n) ?? 0) + 1);
      }
      const list = [...names.entries()].slice(0, MAX_LISTED);
      return {
        ...refuse(
          'NEEDS_INPUT',
          `Waiting for a payslip: ${list.map(([n, c]) => (c > 1 ? `${n} (${c})` : n)).join(', ')}. ` +
            'Tell me whose you have sent.'
        ),
        options: list.slice(0, 4).map(([n]) => `I sent ${n} the payslip`.slice(0, 60)),
      };
    }

    const hotel = await resolveHotelReference(args.hotel_name, actor);
    if (hotel.status !== 'RESOLVED') return refuseUnresolvedHotel(hotel);
    const worker = await resolveWorkerReference(args.worker_name, actor, hotel.hotelId);
    if (worker.status !== 'RESOLVED') return refuseUnresolved(worker);
    const pending = await openRequests(actor, worker.workerId);
    if (pending.length === 0) {
      return refuse('ALREADY_DONE', `${worker.fullName} has no payslip request waiting.`);
    }
    return { args: { worker_name: worker.fullName, periods: pending.map(period) } };
  },

  invoke: async (args, actor) => {
    if (!args.worker_name) return refuse('NEEDS_INPUT', 'Tell me whose payslip you have sent.');
    // Found again at Yes: the request may have been marked from the dashboard
    // while the confirmation was on screen.
    const hotel = await resolveHotelReference(args.hotel_name, actor);
    if (hotel.status !== 'RESOLVED') return refuseUnresolvedHotel(hotel);
    const worker = await resolveWorkerReference(args.worker_name, actor, hotel.hotelId);
    if (worker.status !== 'RESOLVED') return refuseUnresolved(worker);
    const pending = await openRequests(actor, worker.workerId);
    if (pending.length === 0) return refuse('ALREADY_DONE', `${worker.fullName} has no payslip request waiting.`);

    const serviceActor = toServiceActor(actor);
    let sent = 0;
    const reasons: string[] = [];
    for (const request of pending) {
      try {
        await hrService.fulfilPayslipRequest(request.id, serviceActor.userId, serviceActor.role, serviceActor.scope);
        sent += 1;
      } catch (error) {
        // Fulfilled meanwhile, or outside scope: the service said no. Its
        // reason is passed on, never swallowed -- a silent "0 of 1" is how
        // the first version of this tool hid a real refusal (2026-12-14).
        reasons.push(error instanceof Error ? error.message : 'could not be marked');
      }
    }
    return { worker: worker.fullName, sent, of: pending.length, reasons };
  },

  compress: (raw: unknown): CompactResult => {
    const refusal = asRefusal(raw);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };
    const r = raw as { worker: string; sent: number; of: number; reasons?: string[] };
    const what = r.sent === 1 ? 'payslip' : `${r.sent} payslips`;
    return {
      summary:
        r.sent === r.of
          ? `Marked ${r.worker}'s ${what} as sent. They have been told.`
          : `Marked ${r.sent} of ${r.of} of ${r.worker}'s payslip requests as sent.` +
            (r.reasons?.length ? ` Not marked: ${[...new Set(r.reasons)].map((m) => m.replace(/\.+$/, '')).join('; ')}.` : ''),
      data: { worker: r.worker, sent: r.sent },
    };
  },
  maxResultTokens: 120,
});
