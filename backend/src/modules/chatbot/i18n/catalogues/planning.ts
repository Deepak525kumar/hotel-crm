import type { Translations } from './types.js';

// Keys are prefixed with the area, e.g. 'planning.<tool>.<sentence>'.
const en = {} as const;

export const planning: Translations<typeof en> = { en, de: {}, fr: {}, uk: {}, ar: {}, ur: {} };
