import { describe, it, expect } from '@jest/globals';
import { REPLY_CATALOGUES, reply } from '../modules/chatbot/i18n/replies.js';
import { REPLY_LANGUAGES } from '../modules/chatbot/i18n/reply-language.js';

/**
 * Orla's server-side sentences (D24, 2026-12-20). The type system already
 * refuses a key missing from any language; this guards what it cannot see:
 * a translation that drops or renames a {placeholder} (the sentence would
 * print "{count}" or lose the worker's name), an empty string, or a language
 * the apps offer with no catalogue at all.
 */
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('Orla reply catalogue', () => {
  it('has a catalogue for every language the apps offer', () => {
    expect(Object.keys(REPLY_CATALOGUES).sort()).toEqual([...REPLY_LANGUAGES].sort());
  });

  it('every translation carries exactly the English placeholders, and none is empty', () => {
    const en = REPLY_CATALOGUES.en;
    for (const lang of REPLY_LANGUAGES) {
      for (const key of Object.keys(en) as (keyof typeof en)[]) {
        const text = REPLY_CATALOGUES[lang][key];
        expect({ lang, key, empty: text.trim().length === 0 }).toEqual({ lang, key, empty: false });
        expect({ lang, key, vars: placeholders(text) }).toEqual({ lang, key, vars: placeholders(en[key]) });
      }
    }
  });

  it('fills placeholders, and leaves a missing one visible rather than blank', () => {
    expect(reply('de', 'list.more', { count: 3 })).toBe('(+3 weitere)');
    expect(reply('en', 'team.row', { worker: 'Anna' })).toBe('Anna on {day}{time}');
  });
});
