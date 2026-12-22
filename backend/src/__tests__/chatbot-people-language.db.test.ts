import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * D24 (owner, 2026-12-20), checked through the real orchestrator against real
 * Postgres: a German turn gets the orchestrator's own sentences in German, and
 * a tool refusal built from a real database read comes back in German.
 *
 * The orchestrator sets the turn language once, in runTurn(), from the
 * person's saved language or the words they typed. Its own replies ("nothing
 * is waiting to be confirmed", "that is already done") were English literals
 * until this change. The confirm path below spends nothing with the model
 * provider. Fictional tagged data, deleted afterwards.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import type { Request } from 'express';
import { loadEnv } from '../config/env.js';
import { getPrisma } from '../lib/db.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import { actorFromRequest, type ActorContext } from '../modules/chatbot/tools/actor.js';
import { chatbotService } from '../modules/chatbot/service.js';
import { withReplyLanguage } from '../modules/chatbot/i18n/replies.js';
import { markPayslipSent } from '../modules/chatbot/tools/definitions/hr-team.tools.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `cpl${Date.now()}`;
const ids = { group: '', hotel: '', mgr: '' };
let mgr: ActorContext;

beforeAll(async () => {
  loadEnv();
  ids.group = (await p.hotelGroup.create({ data: { name: `${tag} Group` } })).id;
  ids.mgr = (
    await p.user.create({
      data: { email: `${tag}-mia@example.invalid`, password_hash: 'x', first_name: 'Mia', last_name: tag, role: 'MANAGER' },
    })
  ).id;
  ids.hotel = (
    await p.hotel.create({
      data: { name: `${tag} Hotel`, city: 'Berlin', address: 'Teststr. 1', hotel_group_id: ids.group, manager_user_id: ids.mgr },
    })
  ).id;
  mgr = actorFromRequest({
    auth: { userId: ids.mgr, role: 'manager', permissions: ROLE_PERMISSIONS.MANAGER ?? [], scope: { type: 'hotel', hotel_id: ids.hotel } },
  } as unknown as Request);
});

afterAll(async () => {
  await p.auditLog.deleteMany({ where: { actor_id: ids.mgr } });
  await p.chatbotConversation.deleteMany({ where: { worker_id: ids.mgr } });
  await p.hotel.deleteMany({ where: { id: ids.hotel } });
  await p.hotelGroup.deleteMany({ where: { id: ids.group } });
  await p.user.deleteMany({ where: { id: ids.mgr } });
});

describe("the orchestrator's own replies follow the turn language (D24)", () => {
  it('a German-speaking manager tapping Yes with nothing waiting is told so in German', async () => {
    await p.user.update({ where: { id: ids.mgr }, data: { preferred_language: 'de' } });
    const conversation = await chatbotService.startConversation(mgr);
    const result = await chatbotService.exchangeMessage(conversation.id, mgr, { confirmToken: 'nothing-pending' });
    expect(result.reply).toBe('Es wartet nichts auf eine Bestätigung.');
  });

  it('the same tap from an English-speaking manager stays English', async () => {
    await p.user.update({ where: { id: ids.mgr }, data: { preferred_language: 'en' } });
    const conversation = await chatbotService.startConversation(mgr);
    const result = await chatbotService.exchangeMessage(conversation.id, mgr, { confirmToken: 'nothing-pending' });
    expect(result.reply).toBe('There is nothing waiting to be confirmed.');
  });
});

describe('a refusal built from a real read is German in a German turn (D24)', () => {
  it('"mark payslip sent" with nobody waiting, read from the real payroll queue', async () => {
    const out = (await withReplyLanguage('de', () => markPayslipSent.prepare!({} as never, mgr))) as {
      refused?: { code: string; message: string };
    };
    expect(out.refused?.code).toBe('NOT_FOUND');
    expect(out.refused?.message).toBe('In deinem Team wartet niemand auf eine Lohnabrechnung.');
  });
});
