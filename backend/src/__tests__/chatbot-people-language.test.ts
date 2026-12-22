import { describe, it, expect, jest } from '@jest/globals';

/**
 * D24 (owner, 2026-12-20): Orla answers in the person's language for every
 * tool. This covers the people/team tools (team management, self-care,
 * reporting, accounts, work summary, payslips, conversation history) and the
 * shared sentences every tool leans on: "which hotel?", "who do you mean?",
 * the confirmation card, "I still need…", and the error lines.
 *
 * Before this, a German turn got these sentences in English. The tools wrote
 * English literals and the turn's language never reached them. The language
 * is set here exactly as the orchestrator sets it, with withReplyLanguage().
 * Outside a turn every sentence stays English, which is what the older
 * suites assert. No database is touched; the real-DB orchestrator check is in
 * chatbot-people-language.db.test.ts.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { withReplyLanguage } from '../modules/chatbot/i18n/replies.js';
import {
  listReviewQueue,
  listMyHotels,
  approveApplication,
} from '../modules/chatbot/tools/definitions/team-management.tools.js';
import { completeMyShift, withdrawMyAbsence, myStats } from '../modules/chatbot/tools/definitions/self-care.tools.js';
import { queryTeamData, exportTeamReport } from '../modules/chatbot/tools/definitions/reporting.tools.js';
import { newAccountLink, updateMyProfile } from '../modules/chatbot/tools/definitions/accounts.tools.js';
import { teamWorkSummary } from '../modules/chatbot/tools/definitions/work-summary.tools.js';
import { markPayslipSent } from '../modules/chatbot/tools/definitions/hr-team.tools.js';
import { recentConversations } from '../modules/chatbot/tools/definitions/conversation-history.tools.js';
import { describeUnresolved, describeUnresolvedHotel } from '../modules/chatbot/tools/worker-reference.js';
import {
  renderConfirmationRequest,
  renderIncompleteRequest,
  renderDenied,
} from '../modules/chatbot/orchestrator/templates.js';
import { classifyToolError, describeToolError } from '../modules/chatbot/tools/tool-errors.js';
import type { ActorContext } from '../modules/chatbot/tools/actor.js';

const de = <T>(fn: () => T): T => withReplyLanguage('de', fn);
const summary = (tool: { compress: (raw: unknown) => { summary: string } }, raw: unknown) =>
  de(() => tool.compress(raw).summary);

const manager = { userId: 'm1', role: 'manager', permissions: [], scope: null } as unknown as ActorContext;

describe('people tools answer a German turn in German (D24)', () => {
  it('team management: the review queue, hotels and an approval', () => {
    expect(summary(listReviewQueue, { queue: [] })).toBe('Niemand wartet auf deine Prüfung.');
    expect(
      summary(listReviewQueue, { queue: [{ user: { first_name: 'Anna', last_name: 'Nowak' }, job_title: null }] })
    ).toBe('1 warten auf Prüfung: Anna Nowak — seit unbekannt.');
    expect(summary(listMyHotels, { hotels: [] })).toBe('Du betreust keine Hotels.');
    expect(summary(listMyHotels, { hotels: [{ name: 'Seehof', city: 'Berlin' }] })).toBe('1 Hotel: Seehof (Berlin).');
    expect(summary(approveApplication, { approved: 'Anna Nowak' })).toBe('Anna Nowak ist freigegeben, das Konto ist aktiv.');
    // Outside a turn: English, unchanged.
    expect(listMyHotels.compress({ hotels: [] }).summary).toBe('You do not cover any hotels.');
  });

  it('self-care: finishing a shift, withdrawing a sick day, my stats', () => {
    expect(summary(completeMyShift, { day: '2026-12-22' })).toBe('Deine Schicht am 2026-12-22 ist als erledigt markiert.');
    // The absence kind is a value from the database (SICK); it is shown in
    // the person's language too, never as the English word.
    expect(summary(withdrawMyAbsence, { withdrawn: '2026-12-22', kind: 'SICK' })).toBe(
      'Dein Eintrag „krank“ am 2026-12-22 ist zurückgenommen.'
    );
    expect(summary(myStats, {})).toBe('Noch keine Statistik: Dir wurden noch keine Schichten zugeteilt.');
    const stats = summary(myStats, {
      completed_assignments: 12,
      total_assignments: 14,
      rooms_completed: 180,
      average_rating: 86,
      rating_tier: null,
      attendance_rate: 92.9,
      current_month: { assignments: 4, completed: 3, average_rating: null },
    });
    expect(stats).toContain('Deine Zahlen:');
    expect(stats).toContain('180 Zimmer gereinigt');
    expect(stats).toContain('bei 93% der Schichten pünktlich oder anwesend');
    expect(stats).toContain('Durchschnittsbewertung 86/100');
    expect(stats).toContain('Diesen Monat: 3 von 4 Schichten erledigt.');
  });

  it('reporting: rows, an empty result, a file', () => {
    expect(summary(queryTeamData, null)).toBe('Keine Daten.');
    expect(
      summary(queryTeamData, { dataset: 'assignments', from: '2026-12-01', to: '2026-12-07', rows: [{}, {}] })
    ).toBe('2 Zeilen assignments vom 2026-12-01 bis 2026-12-07.');
    expect(summary(exportTeamReport, null)).toBe('Es wurde kein Bericht erstellt.');
    expect(summary(exportTeamReport, { filename: 'team.csv', url: 'https://x.invalid/f', rowCount: 3 })).toBe(
      'Dein Bericht ist fertig: team.csv (3 Zeilen). Der Link läuft bald ab.'
    );
  });

  it('accounts: the filled-in form, and a profile change', () => {
    const form = summary(newAccountLink, {
      link: 'https://x.invalid/new',
      name: 'Anna Nowak',
      role: 'Reinigungskraft',
      hotel: 'Seehof',
      missing: [],
    });
    expect(form).toContain('Das Formular „Neuer Benutzer“ ist für Anna Nowak ausgefüllt');
    expect(form).toContain('ein vorläufiges Passwort und ein Profilfoto');
    expect(summary(updateMyProfile, { language: 'de' })).toBe(
      'Erledigt: die App spricht ab dem nächsten Laden Deutsch mit dir.'
    );
    // Refusal built in invoke(): a description given where a name belongs.
    return de(async () => {
      const out = (await newAccountLink.invoke({ first_name: 'neue', last_name: 'Mitarbeiterin' } as never, manager)) as {
        refused?: { message: string };
      };
      expect(out.refused?.message).toMatch(/^Wie heißt die neue Kraft\?/);
    });
  });

  it('work summary: nothing logged, and a day with work', () => {
    const base = {
      from: '2026-12-22', to: '2026-12-22', hotel: null, shifts: 0, finished: 0, cancelled: 0,
      people: 0, hours: 0, earned_hours: 0, late: 0, absent: 0, rooms: null, truncated: false,
    };
    expect(summary(teamWorkSummary, base)).toMatch(/^Am 2026-12-22 in deinen Hotels wurde keine Arbeit erfasst/);
    const busy = summary(teamWorkSummary, { ...base, hotel: 'Seehof', shifts: 3, finished: 2, people: 3, hours: 18 });
    expect(busy).toMatch(/^Am 2026-12-22 im Seehof: /);
    expect(busy).toContain('3 Schichten');
    expect(busy).toContain('gearbeitet von 3 Personen');
    expect(busy).toContain('18 Stunden gestempelt');
  });

  it("payslips: sent, partly sent, and the confirmation card's own footer", () => {
    expect(summary(markPayslipSent, { worker: 'Anna Nowak', sent: 1, of: 1 })).toBe(
      'Die Lohnabrechnung von Anna Nowak ist als verschickt markiert. Die Person wurde benachrichtigt.'
    );
    expect(summary(markPayslipSent, { worker: 'Anna Nowak', sent: 1, of: 2, reasons: ['Already fulfilled.'] })).toBe(
      '1 von 2 Anfragen von Anna Nowak sind als verschickt markiert. Nicht markiert: Already fulfilled.'
    );
    // The footer is a function now, so it is read in the turn, not at import.
    const footer = markPayslipSent.confirmFooter as () => string;
    expect(de(footer)).toMatch(/^Es wurde noch nichts geändert\. Tippe auf Ja/);
    expect(footer()).toMatch(/^Nothing has been changed yet/);
    const decline = markPayslipSent.afterDecline as () => string;
    expect(de(decline)).toBe('Es wurde nichts geändert.');
  });

  it('conversation history: none, and a list with a German date', () => {
    expect(summary(recentConversations, [])).toBe('Aus den letzten 30 Tagen gibt es keine früheren Unterhaltungen.');
    const list = summary(recentConversations, [{ startedAt: '2026-12-01T10:00:00.000Z', opening: 'Hallo' }]);
    expect(list).toMatch(/^Deine letzten Unterhaltungen/);
    expect(list).toContain('Dez'); // de-DE month name, not "Dec"
  });
});

describe('the shared sentences every tool uses are German too (D24)', () => {
  it('which hotel? — no name, a list, not found, ambiguous', () => {
    expect(de(() => describeUnresolvedHotel({ status: 'NEEDS_NAME', choices: ['Seehof', 'Parkhotel', 'Am Ring'] }))).toBe(
      'Welches Hotel meinst du: Seehof, Parkhotel oder Am Ring?'
    );
    expect(de(() => describeUnresolvedHotel({ status: 'NEEDS_NAME', choices: [] }))).toBe(
      'Welches Hotel? Bitte nenn es, du betreust mehr als eins.'
    );
    expect(de(() => describeUnresolvedHotel({ status: 'NOT_FOUND', query: 'Seehoff' }))).toBe(
      'In deinem Bereich passt kein Hotel zu „Seehoff“.'
    );
    expect(de(() => describeUnresolvedHotel({ status: 'AMBIGUOUS', query: 'Park', candidates: ['Parkhotel', 'Park Inn'] }))).toBe(
      'Mehrere Hotels passen zu „Park“: Parkhotel, Park Inn. Bitte sei genauer.'
    );
    expect(describeUnresolvedHotel({ status: 'NEEDS_NAME', choices: [] })).toMatch(/^Which hotel\?/);
  });

  it('who do you mean? — not found, and a manager who cannot be staffed', () => {
    expect(de(() => describeUnresolved({ status: 'NOT_FOUND', query: 'Ana' }))).toBe(
      'Im Team dieses Hotels habe ich niemanden namens „Ana“ gefunden.'
    );
    expect(de(() => describeUnresolved({ status: 'NOT_STAFFABLE', query: 'Mia', fullName: 'Mia Berg', role: 'manager' }))).toMatch(
      /^Mia Berg ist Manager, keine Reinigungskraft/
    );
  });

  it('the confirmation card: labels and footer', () => {
    const card = de(() => renderConfirmationRequest('assignments.cancel_shift', { worker_name: 'Anna', day: '2026-12-22' }));
    expect(card).toContain('Mitarbeiter: Anna');
    expect(card).toContain('Tag: 2026-12-22');
    expect(card).toContain('Es wurde noch nichts geändert. Tippe auf Ja, um es auszuführen, oder auf Nein, um abzubrechen.');
    // A tool's own footer, given as a function, is read in the turn.
    const own = de(() =>
      renderConfirmationRequest('hr.mark_payslip_sent', { worker_name: 'Anna' }, { footer: markPayslipSent.confirmFooter })
    );
    expect(own).toMatch(/um sie als verschickt zu markieren/);
  });

  it('"I still need…", denied, and the error lines', () => {
    expect(de(() => renderIncompleteRequest('assignments.cancel_shift', ['day']))).toMatch(
      /^Ich habe verstanden, was du möchtest: Schichten stornieren\. Dafür brauche ich noch: Tag\./
    );
    expect(de(() => renderDenied())).toBe('Darauf hast du keinen Zugriff.');
    const timeout = de(() => classifyToolError(Object.assign(new Error('x'), { code: 'ETIMEDOUT' })));
    expect(timeout.message).toBe('Der Dienst hat nicht rechtzeitig geantwortet. Bitte versuch es noch einmal.');
    expect(de(() => describeToolError(timeout))).toMatch(/Bitte versuch es gleich noch einmal\.$/);
  });
});
