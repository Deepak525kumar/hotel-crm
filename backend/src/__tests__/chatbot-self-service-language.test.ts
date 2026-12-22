import { describe, it, expect, jest } from '@jest/globals';

/**
 * D24 (owner, 2026-12-20): Orla answers in the person's language for every
 * tool. The self-service and staffing tools (self-service.tools.ts) wrote
 * English literals; a German turn now gets German, and a call outside a turn
 * stays English, which is what every older test in this suite asserts.
 *
 * The turn language is set exactly as the orchestrator sets it, with
 * withReplyLanguage(); no database is touched.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import type { ActorContext } from '../modules/chatbot/tools/actor.js';
import { withReplyLanguage } from '../modules/chatbot/i18n/replies.js';
import {
  assignReworkTool,
  compressInspections,
  describeMissingDocuments,
  getMyContract,
  getMyDocumentStatus,
  listMyAssignments,
  listMyNotifications,
  listMyPayslips,
  markMyAbsence,
  markMyNotificationRead,
  markWorkerAbsence,
  placeManyOnCalendar,
} from '../modules/chatbot/tools/definitions/self-service.tools.js';

const de = <T>(fn: () => T): T => withReplyLanguage('de', fn);
const worker = { userId: 'w1', role: 'worker', permissions: ['hr:contract:read-own'], scope: null } as unknown as ActorContext;

describe('self-service tools answer a German turn in German (D24)', () => {
  it('my shifts, with the hotel and an unset time', () => {
    const raw = [{ day: '2026-12-21', shift_start_time: null, shift_end_time: null, hotel: { name: 'Adlon' }, status: 'CONFIRMED' }];
    expect(de(() => listMyAssignments.compress(raw).summary)).toBe('2026-12-21 Uhrzeit nicht festgelegt im Adlon');
    expect(de(() => listMyAssignments.compress([]).summary)).toBe('Für diesen Zeitraum wurden keine Schichten gefunden.');
    // Outside a turn: unchanged English.
    expect(listMyAssignments.compress(raw).summary).toBe('2026-12-21 time not set at Adlon');
  });

  it('notifications, payslips and inspections, singular and plural', () => {
    const n = (read: boolean) => ({ type: 'X', title: 't', message: 'm', read_at: read ? new Date() : null, created_at: new Date('2026-12-20') });
    expect(de(() => listMyNotifications.compress([n(false)]).summary)).toBe('1 Benachrichtigung, 1 ungelesen.');
    expect(de(() => listMyNotifications.compress([n(false), n(true)]).summary)).toBe('2 Benachrichtigungen, 1 ungelesen.');
    const p = { period_start: '2026-11-01', period_end: '2026-11-30', status: 'REQUESTED', fulfilled_at: null, created_at: '2026-12-01' };
    expect(de(() => listMyPayslips.compress({ data: [p] }).summary)).toBe('1 Anfrage für eine Lohnabrechnung, 1 noch offen.');
    expect(de(() => compressInspections({ checks: [{ rework_required: true }, { status: 'PASSED' }] }).summary)).toBe(
      '2 Kontrollen, 1 zur Nacharbeit zurückgeschickt.'
    );
  });

  it("a contract's status and end date, own and a team member's", () => {
    const c = { position: 'Cleaner', start_date: '2026-01-01', end_date: '2026-12-31', status: 'ACTIVE', employment_type: 'FULL_TIME' };
    expect(de(() => getMyContract.compress(c).summary)).toBe('Vertrag aktiv, endet am 2026-12-31.');
    expect(de(() => getMyContract.compress({ ...c, end_date: null, status: 'PERMANENT', of: 'Anna Braun' }).summary)).toBe(
      'Vertrag von Anna Braun: unbefristet, kein Enddatum (unbefristet).'
    );
    expect(getMyContract.compress(c).summary).toBe('Contract active, ends 2026-12-31.');
  });

  it('writes: rework, read, absences', () => {
    expect(de(() => assignReworkTool.compress({ room_number: '214' }).summary)).toBe('Zimmer 214 wurde zur Nacharbeit zurückgeschickt.');
    expect(de(() => markMyNotificationRead.compress({ marked: 'Lohnabrechnung' }).summary)).toBe('Als gelesen markiert: Lohnabrechnung.');
    expect(de(() => markMyAbsence.compress({ day: '2026-12-22', kind: 'SICK' }).summary)).toBe('Krankmeldung für 2026-12-22 eingetragen.');
    expect(de(() => markWorkerAbsence.compress({ worker: 'Anna', absence: { day: '2026-12-22', kind: 'VACATION' } }).summary)).toBe(
      'Urlaub für Anna am 2026-12-22 eingetragen.'
    );
  });

  it('a week placed, with one person not placed', () => {
    const raw = { placed: [{ worker: 'Anna', day: '2026-12-22', ok: true }, { worker: 'Ben', day: '2026-12-22', ok: false }] };
    expect(de(() => placeManyOnCalendar.compress(raw).summary)).toBe(
      'Eingeplant: Anna (2026-12-22). Nicht eingeplant: Ben (2026-12-22): konnte nicht eingeplant werden.'
    );
    const footer = placeManyOnCalendar.confirmFooter as () => string;
    expect(de(footer)).toMatch(/^Noch wurde nichts geändert\. Tippe auf Ja/);
    expect(footer()).toBe('Nothing has been changed yet. Tap Yes to put them on, or No to change it.');
  });

  it('documents: the labels and the verdict', () => {
    expect(de(() => describeMissingDocuments(['ID_CARD', 'PASSPORT', 'TAX_NUMBER']))).toEqual(['Personalausweis oder Reisepass', 'Steuernummer']);
    expect(de(() => getMyDocumentStatus.compress({ complete: true, missing: [], provided: 5 }).summary)).toBe(
      'Alle nötigen Unterlagen liegen vor (5 hochgeladen).'
    );
    expect(describeMissingDocuments(['ID_CARD', 'PASSPORT'])).toEqual(['ID card or passport']);
  });
});

describe('refusals built in invoke()/prepare() are German too (D24)', () => {
  it('a worker naming someone else gets the contract refusal in German', async () => {
    const out = (await withReplyLanguage('de', () => getMyContract.invoke({ worker_name: 'Anna' } as never, worker))) as { refused: { message: string } };
    expect(out.refused.message).toBe('Du kannst nur deinen eigenen Vertrag sehen.');
  });

  it('place_many with neither names nor a number asks in German', async () => {
    const out = (await withReplyLanguage('de', () => placeManyOnCalendar.prepare!({} as never, worker))) as { refused: { message: string } };
    expect(out.refused.message).toBe('Sag mir, wen ich einplanen soll – oder wie viele Leute – und an welchem Tag.');
  });
});
