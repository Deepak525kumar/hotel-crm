import { describe, it, expect, jest } from '@jest/globals';

/**
 * The quick chips: instant, and free of model tokens.
 *
 * TWO DEFECTS, both found on 2026-09-10 by looking at what a MANAGER sees.
 *
 * 1. There were no manager commands at all. All eight were a worker's own
 *    record -- payslips, contract, cleaned rooms -- so a hotel manager
 *    opening the assistant got chips for none of their work, and their three
 *    commonest questions ("who's on today", "who's clocked in", "who's off")
 *    each cost a model call and a second of latency to reach a tool that
 *    takes no arguments.
 *
 * 2. `commandManifest()` returned every command to everyone. That was
 *    harmless only while every command happened to be reachable by every
 *    role. Adding manager chips without filtering would have shown a cleaner
 *    a button whose only possible answer is "You do not have access to that".
 */

// Room board cutover switch (step 6): off, as in production today. The
// registry consults it for retired tools, and this suite loads no env.
jest.mock('../config/feature-flags.js', () => ({
  ...(jest.requireActual('../config/feature-flags.js') as Record<string, unknown>),
  isRoomBoardEnabled: () => false,
}));

import {
  L0_COMMANDS,
  commandManifest,
  l0Args,
  matchL0,
} from '../modules/chatbot/orchestrator/router-l0.js';
import { resolveTool, FORBIDDEN_ARG_KEYS } from '../modules/chatbot/tools/registry.js';
import { actorHasPermission } from '../modules/chatbot/tools/executor.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import type { ActorContext } from '../modules/chatbot/tools/actor.js';
import '../modules/chatbot/service.js';

const as = (role: keyof typeof ROLE_PERMISSIONS): ActorContext =>
  ({
    userId: 'u1',
    role: role.toLowerCase(),
    permissions: ROLE_PERMISSIONS[role] ?? [],
    scope: null,
  }) as unknown as ActorContext;

describe('every command points at a tool that exists', () => {
  it.each(L0_COMMANDS.map((c) => [c.id, c.tool]))(
    '%s -> %s is registered',
    (_id, tool) => {
      expect(resolveTool(tool as string)).toBeDefined();
    }
  );

  /**
   * Arguments are FIXED in the source -- some commands legitimately carry one
   * (`my_upcoming_shifts` pins `status: CONFIRMED`). What matters is that
   * none of them is an authorization input: a chip must not be able to say
   * who it is acting for, any more than a model can.
   */
  it('never carries an argument that names a person, hotel or role', () => {
    for (const command of L0_COMMANDS) {
      // l0Args, not command.args: team_today's are a function of the day, and
      // Object.keys on a function is [] -- the check would pass vacuously.
      for (const key of Object.keys(l0Args(command))) {
        expect({ command: command.id, forbidden: (FORBIDDEN_ARG_KEYS as readonly string[]).includes(key) }).toEqual({
          command: command.id,
          forbidden: false,
        });
      }
    }
  });

  it('validates its fixed arguments against the tool it calls', () => {
    // A chip whose arguments the tool would reject is a button that fails on
    // tap -- and nothing else would catch it, since no user text is involved.
    for (const command of L0_COMMANDS) {
      const tool = resolveTool(command.tool)!;
      expect({ command: command.id, ok: tool.args.safeParse(l0Args(command)).success }).toEqual({
        command: command.id,
        ok: true,
      });
    }
  });
});

describe('the manifest offers only what the caller can use', () => {
  /**
   * D15 (owner, 2026-12-20), MA-23 / RM-A11: a manager and an RM were shown
   * My payslips, My contract, My documents, My hours and My messages --
   * permitted, because self-service tools are offered to every role, and
   * useless at a front desk. Their chips are exactly these four, in order.
   */
  it.each(['MANAGER', 'REGIONAL_MANAGER', 'ADMIN'] as const)('shows a %s exactly the four D15 chips', (role) => {
    const ids = commandManifest(as(role)).map((c) => c.id);
    expect(ids).toEqual(['team_today', 'rooms_to_inspect', 'open_requests', 'today_board']);
  });

  it('labels the chips in the language it is given', () => {
    const de = commandManifest(as('MANAGER'), 'de').map((c) => c.label);
    expect(de).toEqual(['Wer arbeitet heute?', 'Zimmer zur Kontrolle', 'Offene Anfragen', 'Zimmerübersicht heute']);
    const en = commandManifest(as('MANAGER')).map((c) => c.label);
    expect(en[0]).toBe('Who is working today?');
  });

  it('has a chip label in every language for every command', () => {
    for (const lang of ['en', 'de', 'fr', 'uk', 'ar', 'ur'] as const) {
      for (const entry of commandManifest(as('ADMIN'), lang).concat(commandManifest(as('WORKER'), lang), commandManifest(as('CHECKER'), lang))) {
        // reply() leaves an unknown key visible as itself.
        expect({ lang, id: entry.id, raw: entry.label.startsWith('chip.') }).toEqual({ lang, id: entry.id, raw: false });
      }
    }
  });

  it('still answers a manager who TYPES a worker phrase', () => {
    // chipFor decides buttons only, never what is understood.
    expect(matchL0('my payslips')?.id).toBe('my_payslips');
    expect(matchL0('who is off today')?.id).toBe('team_off');
  });

  /**
   * THE POINT OF THE FILTER. A cleaner must not be shown a button that can
   * only refuse them.
   */
  it('hides every manager chip from a worker', () => {
    const ids = commandManifest(as('WORKER')).map((c) => c.id);
    expect(ids).not.toContain('team_today');
    expect(ids).not.toContain('team_clocked_in');
    expect(ids).not.toContain('team_off');
  });

  it('still gives a worker their own chips, including hours', () => {
    const ids = commandManifest(as('WORKER')).map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['my_shifts', 'my_hours', 'my_payslips']));
    expect(ids).not.toContain('rooms_to_inspect');
    expect(ids).not.toContain('open_requests');
    expect(ids).not.toContain('today_board');
  });

  /**
   * The filter must agree with the executor. If a chip is offered, the call
   * behind it has to pass the same permission check -- otherwise the button
   * and the boundary drift apart and the person meets the difference.
   */
  it('offers no chip whose tool the caller could not call', () => {
    for (const role of ['WORKER', 'CHECKER', 'MANAGER', 'ADMIN'] as const) {
      const actor = as(role);
      for (const entry of commandManifest(actor)) {
        const tool = resolveTool(entry.tool)!;
        // `actorHasPermission` is the executor's own check; using it here is
        // the point -- a different check could agree today and drift later.
        const allowed = tool.permission === null || actorHasPermission(actor, tool.permission);
        expect({ role, chip: entry.id, allowed }).toEqual({ role, chip: entry.id, allowed: true });
      }
    }
  });

  it('returns everything when no actor is given, as before', () => {
    expect(commandManifest().length).toBe(L0_COMMANDS.length);
  });
});

describe('the manager phrases resolve without a model', () => {
  it.each([
    ['who is working today', 'team_today'],
    ['wer arbeitet heute', 'team_today'],
    ['who has clocked in', 'team_clocked_in'],
    ['wer ist heute da', 'team_clocked_in'],
    ['who called in sick', 'team_off'],
    ['wer ist heute krank', 'team_off'],
    ['rooms waiting for inspection', 'rooms_to_inspect'],
    ['Welche Zimmer warten auf die Kontrolle?', 'rooms_to_inspect'],
    ['open requests', 'open_requests'],
    ['Welche Anfragen sind noch offen?', 'open_requests'],
    ["Today's board", 'today_board'],
    ['Zimmerübersicht heute', 'today_board'],
    ['my hours', 'my_hours'],
    ['wie viele stunden habe ich gearbeitet', 'my_hours'],
  ])('"%s" resolves to %s', (phrase, id) => {
    expect(matchL0(phrase as string)?.id).toBe(id);
  });

  it('matches regardless of case and punctuation', () => {
    expect(matchL0('Who has clocked in?')?.id).toBe('team_clocked_in');
    expect(matchL0('  WER IST HEUTE KRANK  ')?.id).toBe('team_off');
  });

  /**
   * Conservative by design: a near-miss falls through to L1 rather than
   * answering a question nobody asked. "who is off on friday" is NOT
   * "who is off" -- it names a day this chip cannot honour.
   */
  it('falls through rather than guessing at a phrase with more in it', () => {
    expect(matchL0('who is off on friday')).toBeUndefined();
    expect(matchL0('who is working next week')).toBeUndefined();
  });
});
