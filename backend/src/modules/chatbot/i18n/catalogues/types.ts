/**
 * Shape of one area's slice of Orla's reply catalogue (D24, 2026-12-20).
 *
 * Split by area so the catalogue can grow without one 3,000-line file, and
 * typed so every language must carry every key of the English: a key added
 * to `en` and forgotten in `ur` is a compile error, not an English sentence
 * in front of an Urdu speaker.
 */
export type OtherLanguage = 'de' | 'fr' | 'uk' | 'ar' | 'ur';

export type Translations<E extends Record<string, string>> = { en: E } & Record<OtherLanguage, Record<keyof E, string>>;
