import type { Translations } from './types.js';

// Keys are prefixed with the area, e.g. 'people.<tool>.<sentence>'.
const en = {} as const;

export const people: Translations<typeof en> = { en, de: {}, fr: {}, uk: {}, ar: {}, ur: {} };
