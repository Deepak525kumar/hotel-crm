/**
 * Orla's own sentences, in every language the apps offer (owner decision D24,
 * 2026-12-20: "Orla replies in the user's language for all tools").
 *
 * WHY THIS EXISTS. Tools render their own replies in code (compress(), see
 * templates.ts), which is right for cost and for truth, but every one of those
 * sentences was an English literal. A manager asking "wer arbeitet heute?" got
 * "Anna on 2026-12-20; ..." back (MA-ORLA-1, full-traversal audit). The
 * language was already known in the orchestrator and applied only to dates.
 *
 * HOW IT IS KEPT WHOLE. `en` is the key set. Every other catalogue is typed
 * `Record<ReplyKey, string>`, so a key added to English and forgotten in any
 * language is a COMPILE error, not a silent English fallback in front of a
 * worker. `chatbot-replies-catalogue.test.ts` additionally checks that every
 * translation uses exactly the same {placeholders} as the English.
 *
 * These are server strings: the four-catalogue lockstep test on the apps'
 * locale files does not cover them, and they must not be added there.
 *
 * Dates stay ISO inside these strings; plain-dates.ts turns them into
 * "So., 20. Dez." in the person's language after the transcript is written.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ReplyLanguage } from './reply-language.js';
import { selfService } from './catalogues/selfService.js';
import { planning } from './catalogues/planning.js';
import { housekeeping } from './catalogues/housekeeping.js';
import { people } from './catalogues/people.js';

const core = {
  'team.none': 'No shifts found for your team.',
  'team.noneToday': 'Nobody is scheduled today.',
  'team.row': '{worker} on {day}{time}',
  'team.unnamed': 'unnamed',
  'team.dayUnknown': 'day unknown',
  'list.more': '(+{count} more)',
  'chip.team_today': "Who is working today?",
  'chip.rooms_to_inspect': "Rooms waiting for inspection",
  'chip.open_requests': "Open requests",
  'chip.today_board': "Today's board",
  'chip.team_clocked_in': "Who has clocked in",
  'chip.team_off': "Who's off",
  'chip.my_payslips': "My payslips",
  'chip.my_inspections': "My inspections",
  'chip.my_contract': "My contract",
  'chip.my_documents': "My documents",
  'chip.my_hours': "My hours",
  'chip.my_rooms': "My rooms today",
  'chip.my_notifications': "My messages",
  'chip.my_shifts': "My shifts",
  'chip.my_upcoming_shifts': "Upcoming shifts",
  'board.inspection': "{count} rooms waiting for inspection at {hotel} on {day}: {rooms}.",
  'board.inspectionNone': "No rooms are waiting for inspection at {hotel} on {day}.",
} as const;

// One slice per area, each typed complete in every language (catalogues/types.ts).
const AREAS = [selfService, planning, housekeeping, people] as const;
const merged = <L extends 'de' | 'fr' | 'uk' | 'ar' | 'ur'>(lang: L, own: Record<keyof typeof core, string>) =>
  Object.assign({}, own, ...AREAS.map((a) => a[lang])) as Catalogue;

const en = { ...core, ...selfService.en, ...planning.en, ...housekeeping.en, ...people.en };

export type ReplyKey = keyof typeof en;
type Catalogue = Record<ReplyKey, string>;
type CoreCatalogue = Record<keyof typeof core, string>;

const deCore: CoreCatalogue = {
  'team.none': 'Für dein Team wurden keine Schichten gefunden.',
  'team.noneToday': 'Heute ist niemand eingeteilt.',
  'team.row': '{worker} am {day}{time}',
  'team.unnamed': 'ohne Namen',
  'team.dayUnknown': 'Tag unbekannt',
  'list.more': '(+{count} weitere)',
  'chip.team_today': "Wer arbeitet heute?",
  'chip.rooms_to_inspect': "Zimmer zur Kontrolle",
  'chip.open_requests': "Offene Anfragen",
  'chip.today_board': "Zimmerübersicht heute",
  'chip.team_clocked_in': "Wer ist eingestempelt",
  'chip.team_off': "Wer fehlt",
  'chip.my_payslips': "Meine Lohnabrechnungen",
  'chip.my_inspections': "Meine Kontrollen",
  'chip.my_contract': "Mein Vertrag",
  'chip.my_documents': "Meine Unterlagen",
  'chip.my_hours': "Meine Stunden",
  'chip.my_rooms': "Meine Zimmer heute",
  'chip.my_notifications': "Meine Nachrichten",
  'chip.my_shifts': "Meine Schichten",
  'chip.my_upcoming_shifts': "Kommende Schichten",
  'board.inspection': "{count} Zimmer warten im {hotel} am {day} auf die Kontrolle: {rooms}.",
  'board.inspectionNone': "Im {hotel} warten am {day} keine Zimmer auf die Kontrolle.",
};

const frCore: CoreCatalogue = {
  'team.none': 'Aucun service trouvé pour votre équipe.',
  'team.noneToday': "Personne n'est planifié aujourd'hui.",
  'team.row': '{worker} le {day}{time}',
  'team.unnamed': 'sans nom',
  'team.dayUnknown': 'jour inconnu',
  'list.more': '(+{count} autres)',
  'chip.team_today': "Qui travaille aujourd'hui ?",
  'chip.rooms_to_inspect': "Chambres à contrôler",
  'chip.open_requests': "Demandes ouvertes",
  'chip.today_board': "Tableau du jour",
  'chip.team_clocked_in': "Qui a pointé",
  'chip.team_off': "Qui est absent",
  'chip.my_payslips': "Mes fiches de paie",
  'chip.my_inspections': "Mes contrôles",
  'chip.my_contract': "Mon contrat",
  'chip.my_documents': "Mes documents",
  'chip.my_hours': "Mes heures",
  'chip.my_rooms': "Mes chambres aujourd'hui",
  'chip.my_notifications': "Mes messages",
  'chip.my_shifts': "Mes services",
  'chip.my_upcoming_shifts': "Services à venir",
  'board.inspection': "{count} chambres à contrôler à {hotel} le {day} : {rooms}.",
  'board.inspectionNone': "Aucune chambre à contrôler à {hotel} le {day}.",
};

const ukCore: CoreCatalogue = {
  'team.none': 'Для вашої команди змін не знайдено.',
  'team.noneToday': 'Сьогодні ніхто не запланований.',
  'team.row': '{worker}, {day}{time}',
  'team.unnamed': 'без імені',
  'team.dayUnknown': 'день невідомий',
  'list.more': '(+{count} ще)',
  'chip.team_today': "Хто сьогодні працює?",
  'chip.rooms_to_inspect': "Номери на перевірку",
  'chip.open_requests': "Відкриті запити",
  'chip.today_board': "Дошка на сьогодні",
  'chip.team_clocked_in': "Хто відмітився",
  'chip.team_off': "Хто відсутній",
  'chip.my_payslips': "Мої розрахункові листи",
  'chip.my_inspections': "Мої перевірки",
  'chip.my_contract': "Мій договір",
  'chip.my_documents': "Мої документи",
  'chip.my_hours': "Мої години",
  'chip.my_rooms': "Мої номери сьогодні",
  'chip.my_notifications': "Мої повідомлення",
  'chip.my_shifts': "Мої зміни",
  'chip.my_upcoming_shifts': "Майбутні зміни",
  'board.inspection': "{count} номерів чекають на перевірку в {hotel}, {day}: {rooms}.",
  'board.inspectionNone': "У {hotel}, {day}, жоден номер не чекає на перевірку.",
};

const arCore: CoreCatalogue = {
  'team.none': 'لم يتم العثور على مناوبات لفريقك.',
  'team.noneToday': 'لا أحد مجدول اليوم.',
  'team.row': '{worker} في {day}{time}',
  'team.unnamed': 'بدون اسم',
  'team.dayUnknown': 'اليوم غير معروف',
  'list.more': '(+{count} أخرى)',
  'chip.team_today': "من يعمل اليوم؟",
  'chip.rooms_to_inspect': "غرف بانتظار الفحص",
  'chip.open_requests': "الطلبات المفتوحة",
  'chip.today_board': "لوحة اليوم",
  'chip.team_clocked_in': "من سجّل الحضور",
  'chip.team_off': "من الغائب",
  'chip.my_payslips': "قسائم راتبي",
  'chip.my_inspections': "فحوصاتي",
  'chip.my_contract': "عقدي",
  'chip.my_documents': "مستنداتي",
  'chip.my_hours': "ساعاتي",
  'chip.my_rooms': "غرفي اليوم",
  'chip.my_notifications': "رسائلي",
  'chip.my_shifts': "مناوباتي",
  'chip.my_upcoming_shifts': "المناوبات القادمة",
  'board.inspection': "{count} غرف بانتظار الفحص في {hotel} يوم {day}: {rooms}.",
  'board.inspectionNone': "لا توجد غرف بانتظار الفحص في {hotel} يوم {day}.",
};

const urCore: CoreCatalogue = {
  'team.none': 'آپ کی ٹیم کے لیے کوئی شفٹ نہیں ملی۔',
  'team.noneToday': 'آج کوئی شیڈول نہیں ہے۔',
  'team.row': '{worker}، {day}{time}',
  'team.unnamed': 'بے نام',
  'team.dayUnknown': 'دن نامعلوم',
  'list.more': '(+{count} مزید)',
  'chip.team_today': "آج کون کام کر رہا ہے؟",
  'chip.rooms_to_inspect': "معائنے کے منتظر کمرے",
  'chip.open_requests': "کھلی درخواستیں",
  'chip.today_board': "آج کا بورڈ",
  'chip.team_clocked_in': "کس نے حاضری لگائی",
  'chip.team_off': "کون غیر حاضر ہے",
  'chip.my_payslips': "میری تنخواہ کی پرچیاں",
  'chip.my_inspections': "میرے معائنے",
  'chip.my_contract': "میرا معاہدہ",
  'chip.my_documents': "میری دستاویزات",
  'chip.my_hours': "میرے گھنٹے",
  'chip.my_rooms': "آج میرے کمرے",
  'chip.my_notifications': "میرے پیغامات",
  'chip.my_shifts': "میری شفٹیں",
  'chip.my_upcoming_shifts': "آنے والی شفٹیں",
  'board.inspection': "{hotel} میں {day} کو {count} کمرے معائنے کے منتظر ہیں: {rooms}۔",
  'board.inspectionNone': "{hotel} میں {day} کو کوئی کمرہ معائنے کا منتظر نہیں۔",
};

const de = merged('de', deCore);
const fr = merged('fr', frCore);
const uk = merged('uk', ukCore);
const ar = merged('ar', arCore);
const ur = merged('ur', urCore);

export const REPLY_CATALOGUES: Readonly<Record<ReplyLanguage, Catalogue>> = { en, de, fr, uk, ar, ur };

/**
 * One of Orla's sentences in `lang`, with `{name}` placeholders filled.
 * A placeholder with no value is left visible rather than blanked, so a
 * missing argument shows up in a test instead of as a sentence with a hole.
 */
export function reply(lang: ReplyLanguage, key: ReplyKey, vars: Record<string, string | number> = {}): string {
  const template = REPLY_CATALOGUES[lang]?.[key] ?? en[key];
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole
  );
}

/**
 * THE LANGUAGE OF THE TURN BEING ANSWERED, ambient.
 *
 * A tool's sentences are not all written in compress(): refusals are built
 * in invoke(), confirmation questions in prepare(), "which hotel?" in shared
 * helpers like worker-reference.ts -- none of which receive a language, and
 * threading one through every signature would touch every tool and every
 * helper for a value that never changes within a turn. So the orchestrator
 * (and the executor, for direct tool calls) runs the turn inside
 * withReplyLanguage(), and any sentence anywhere below it calls t().
 *
 * Outside a turn (a unit test calling compress() directly, a job) it is
 * English, which is what every existing test asserts.
 */
const turnLanguage = new AsyncLocalStorage<ReplyLanguage>();

export function withReplyLanguage<T>(lang: ReplyLanguage, fn: () => T): T {
  return turnLanguage.run(lang, fn);
}

/** The current turn's language, or undefined outside a turn. */
export function ambientReplyLanguage(): ReplyLanguage | undefined {
  return turnLanguage.getStore();
}

/** One of Orla's sentences in the current turn's language (English outside a turn). */
export function t(key: ReplyKey, vars: Record<string, string | number> = {}): string {
  return reply(turnLanguage.getStore() ?? 'en', key, vars);
}
