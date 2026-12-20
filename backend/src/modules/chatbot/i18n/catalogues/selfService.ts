import type { Translations } from './types.js';

// Keys are prefixed with the area, e.g. 'selfService.<tool>.<sentence>'.
const en = {} as const;

export const selfService: Translations<typeof en> = { en, de: {}, fr: {}, uk: {}, ar: {}, ur: {} };
