import { describe, it, expect } from '@jest/globals';
import { ConsentService, currentNoticeVersion } from '../modules/consent/service.js';
import { NOTICES_V2 } from '../modules/consent/notice-v2/index.js';
import { flattenNotice, type StructuredNotice } from '../modules/consent/notice-v2/types.js';

/**
 * A1 (owner-approved 2026-12-23). What the 2026-12-20 traversal found in v1:
 * - F-001 / APPLE-3: section 2 carried the literal "[Name / Funktion],
 *   [Anschrift], E-Mail: [datenschutz@…]" to every user, every day;
 * - WSTAFF-2 / CK-5: every language got the German text, and an English
 *   request was answered `language: "en"` with German content.
 * And the owner's Q3 answer: closing an account is a soft-delete (D21), so
 * no language may promise erasure.
 */
const service = new ConsentService();
const LANGS = ['de', 'en', 'fr', 'uk', 'ar', 'ur'] as const;

function strings(n: StructuredNotice): string[] {
  return [n.title, n.summary, n.footer, n.binding_note ?? '', ...n.sections.flatMap((s) => [s.heading, s.body])];
}

describe('consent notice v2', () => {
  it('is the current version', () => {
    expect(currentNoticeVersion()).toBe('v2');
  });

  it.each(LANGS)('serves %s in that language, structured and flattened alike', async (lang) => {
    const r = await service.requestConsent('daily-access-gate', lang);
    expect(r.notice_version).toBe('v2');
    expect(r.language).toBe(lang);
    expect(r.notice).toBe(NOTICES_V2[lang]);
    expect(r.notice?.sections).toHaveLength(14);
    // The 1.0.5 apps render only notice_content: it must be this same notice.
    expect(r.notice_content).toBe(flattenNotice(r.notice as StructuredNotice));
    expect(r.rtl).toBe(lang === 'ar' || lang === 'ur');
  });

  it.each(LANGS)('has no square bracket anywhere in %s (the v1 placeholder defect)', async (lang) => {
    const r = await service.requestConsent('daily-access-gate', lang);
    expect(r.notice_content).not.toMatch(/[[\]]/);
    for (const s of strings(r.notice as StructuredNotice)) expect(s).not.toMatch(/[[\]]/);
  });

  it('German is binding: no binding note in German, one in every translation', () => {
    expect(NOTICES_V2.de?.binding_note).toBeNull();
    for (const lang of LANGS.filter((l) => l !== 'de')) {
      expect(NOTICES_V2[lang]?.binding_note?.length).toBeGreaterThan(10);
    }
  });

  it('every translation keeps the German section structure, line for line', () => {
    const shape = (n: StructuredNotice) =>
      n.sections.map((s) => `${s.body.split('\n').length}/${(s.body.match(/^• /gm) ?? []).length}`).join(',');
    const de = shape(NOTICES_V2.de as StructuredNotice);
    for (const lang of LANGS) expect(shape(NOTICES_V2[lang] as StructuredNotice)).toBe(de);
  });

  it('names the controller and its contact in every language', () => {
    for (const lang of LANGS) {
      const text = flattenNotice(NOTICES_V2[lang] as StructuredNotice);
      expect(text).toContain('FHM Hotelservice GmbH');
      expect(text).toContain('info@deepcleaninghub.com');
      expect(text).toContain('+49 160 97044182');
    }
  });

  it('says in German that closing an account does not delete the data at once (Q3, D21)', () => {
    const storage = NOTICES_V2.de?.sections[8];
    expect(storage?.heading).toBe('9. Dauer der Speicherung');
    expect(storage?.body).toContain('Ihre Daten werden dadurch nicht sofort gelöscht');
  });

  it('serves the binding German, and says so, for a supported language with no translation', async () => {
    const r = await service.requestConsent('daily-access-gate', 'ru');
    expect(r.language).toBe('de');
    expect(r.notice).toBe(NOTICES_V2.de);
    expect(r.rtl).toBe(false);
  });
});
