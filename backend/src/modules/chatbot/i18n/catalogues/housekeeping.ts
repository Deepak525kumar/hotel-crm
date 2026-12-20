import type { Translations } from './types.js';

// Keys are prefixed with the area, e.g. 'housekeeping.<tool>.<sentence>'.
const en = {} as const;

export const housekeeping: Translations<typeof en> = { en, de: {}, fr: {}, uk: {}, ar: {}, ur: {} };
