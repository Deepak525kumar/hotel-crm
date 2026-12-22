import { describe, it, expect, jest } from '@jest/globals';

/**
 * D24 (owner, 2026-12-20): Orla answers in the person's language for every
 * tool. The planning tools' sentences -- answers, refusals and confirmation
 * lines -- come from i18n/catalogues/planning.ts through t(), which reads the
 * turn's language. Outside a turn they stay English, which every older test
 * in this suite asserts; inside a German turn they must be German.
 *
 * Pure: compress() and the confirmation hooks need no database, and the one
 * refusal exercised (a day in the past) is decided before any lookup.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import type { Request } from 'express';
import { withReplyLanguage } from '../modules/chatbot/i18n/replies.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import { actorFromRequest } from '../modules/chatbot/tools/actor.js';
import { applyPlan } from '../modules/chatbot/tools/definitions/plan.tools.js';
import { fillWithFreeStaff, jobRequestChoice } from '../modules/chatbot/tools/definitions/free-staff.tools.js';
import { listOpenShifts, acceptOpenShift } from '../modules/chatbot/tools/definitions/broadcast.tools.js';
import { daySummary } from '../modules/chatbot/tools/definitions/shift-summary.tools.js';
import { cancelShift, swapWorker } from '../modules/chatbot/tools/definitions/shift-changes.tools.js';
import { teamAbsences, moveShift, createBroadcast } from '../modules/chatbot/tools/definitions/planning.tools.js';

const de = <T>(fn: () => T): T => withReplyLanguage('de', fn);
const manager = actorFromRequest({
  auth: { userId: 'm1', role: 'manager', permissions: ROLE_PERMISSIONS.MANAGER ?? [], scope: { type: 'hotel', hotel_id: 'h1' } },
} as unknown as Request);

describe('planning tools answer in the turn language (D24)', () => {
  it('apply_plan: German counts, English outside a turn', () => {
    const raw = {
      hotel: 'Adler',
      absences: [{ worker: 'Anna Braun', day: '2026-12-21', kind: 'SICK', ok: true }],
      placements: [{ worker: 'Ben Ode', day: '2026-12-22', ok: true }, { worker: 'Cem Y', day: '2026-12-22', ok: false, error: 'x' }],
    };
    expect(applyPlan.compress(raw).summary).toContain('recorded 1 absence and scheduled 1 shift');
    const text = de(() => applyPlan.compress(raw).summary);
    expect(text).toContain('1 Abwesenheit eingetragen und 1 Schicht eingeplant');
    expect(text).toContain('Nicht erledigt: Cem Y am 2026-12-22');
  });

  it('fill_with_free_staff: refusal, job-request button and confirmation footer in German', async () => {
    const refused = (await de(() => fillWithFreeStaff.prepare!({ day: '2020-01-01', count: 1 }, manager))) as {
      refused: { message: string };
    };
    expect(refused.refused.message).toContain('liegt in der Vergangenheit');
    expect(de(() => jobRequestChoice({ day: '2026-12-22', count: 2, hotel_name: 'Adler' }))).toBe(
      'Anfrage für 2 Mitarbeiter im Adler am 2026-12-22 öffnen'
    );
    expect(de(() => (fillWithFreeStaff.confirmFooter as () => string)())).toMatch(/^Noch ist nichts geändert/);
    expect((fillWithFreeStaff.confirmFooter as () => string)()).toMatch(/^Nothing has been changed yet/);
  });

  it('open shifts and accepting one, in German', () => {
    const list = de(() => listOpenShifts.compress({ shifts: [{ shift_date: '2026-12-22', hotel: { name: 'Adler' } }] }).summary);
    expect(list).toBe('1 offene Schicht: 2026-12-22 im Adler.');
    expect(de(() => acceptOpenShift.compress({ day: '2026-12-22', hotel: 'Adler', result: {} }).summary)).toBe(
      'Du bist am 2026-12-22 im Adler eingeplant.'
    );
    expect(de(() => acceptOpenShift.compress({ result: { status: 'REQUIREMENT_FULFILLED' } }).summary)).toMatch(/^Jemand anderes/);
  });

  it('daily summary in German', () => {
    const raw = {
      hotel: 'Adler',
      day: '2026-12-01',
      summary: { total_rooms: 40, stay_over_rooms: 10, checkout_rooms: 20, total_people_working: 5, notes: null, rooms_source: 'manual' },
    };
    expect(de(() => daySummary.compress(raw).summary)).toBe(
      'Adler am 2026-12-01: 40 Zimmer, 10 Bleiber, 20 Abreisen, 5 im Einsatz (Personen aus den Schichten). (Bleiber und Abreisen ergeben 30, nicht 40 – bitte prüfen.)'
    );
  });

  it('cancelling and swapping, in German', () => {
    expect(
      de(() => cancelShift.compress({ day: '2026-12-22', cancelled: [{ worker: 'Ben Ode', hotel: 'Adler' }], skipped: [] }).summary)
    ).toMatch(/^Die Schicht von Ben Ode im Adler am 2026-12-22 ist storniert/);
    expect(de(() => swapWorker.compress({ from: 'Ben Ode', to: 'Anna Braun', day: '2026-12-22', hotel: 'Adler' }).summary)).toBe(
      'Anna Braun hat jetzt die Schicht im Adler am 2026-12-22, statt Ben Ode.'
    );
    expect(de(() => (cancelShift.confirmFooter as () => string)())).toMatch(/^Noch ist nichts geändert/);
  });

  it('planning reads and writes, in German', () => {
    expect(
      de(() => teamAbsences.compress({ from: '2026-12-22', to: '2026-12-22', total: 1, rows: [{ worker_name: 'Anna Braun', kind: 'VACATION' }] }).summary)
    ).toBe('1 abwesend am 2026-12-22: Anna Braun (Urlaub).');
    expect(
      de(() => moveShift.compress({ worker: 'Ben Ode', hotel: 'Adler', from_day: '2026-12-22', to_day: '2026-12-23' }).summary)
    ).toMatch(/vom 2026-12-22 auf den 2026-12-23 verschoben/);
    const raised = de(
      () =>
        createBroadcast.compress({
          hotel: 'Adler',
          shift_date: '2026-12-22',
          shift_start_time: '08:00',
          shift_end_time: '16:00',
          skills: [{ skill: 'cleaner', count: 2 }],
        }).summary
    );
    expect(raised).toMatch(/^Anfrage für 2 Reinigungskräfte im Adler am 2026-12-22, 08:00–16:00, geöffnet/);
  });
});
