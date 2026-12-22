/**
 * Consent notice v2 (A1, owner D3/D20, approved 2026-12-23).
 *
 * v1 was one long German block served to every language, and its section 2
 * shipped the literal placeholder "[Name / Funktion], [Anschrift], E-Mail:
 * [datenschutz@…]" to every user (F-001 / APPLE-3, 2026-12-20 traversal).
 * v2 is structured so the 1.0.6 apps can show a summary with collapsible
 * sections. It is translated from the binding German into the five other UI
 * languages, and each translation says the German is binding.
 *
 * Plain text only: no markdown, no HTML, and never a square bracket. The
 * apps render it verbatim, and `consent-notice-v2.test.ts` fails on a `[`
 * anywhere, which is the exact shape of the v1 defect.
 */
export interface NoticeSection {
  heading: string;
  /** Plain text. Lines starting with "• " are list items; "\n" separates lines. */
  body: string;
}

export interface StructuredNotice {
  title: string;
  /** One paragraph, shown above the sections. */
  summary: string;
  sections: NoticeSection[];
  /** Company, place, "Stand" and version. */
  footer: string;
  /** null in German; every translation says only the German is binding. */
  binding_note: string | null;
}

/**
 * The same notice as one plain-text block, for `notice_content`. The 1.0.5
 * apps render that field verbatim and know nothing of the structure, so they
 * keep working and simply show v2's text in the person's language.
 */
export function flattenNotice(n: StructuredNotice): string {
  const parts = [n.title, n.summary, ...n.sections.map((s) => `${s.heading}\n${s.body}`), n.footer];
  if (n.binding_note) parts.push(n.binding_note);
  return parts.join('\n\n');
}
