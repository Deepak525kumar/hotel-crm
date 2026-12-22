import type { SupportedLanguage } from '../types.js';
import type { StructuredNotice } from './types.js';
import { NOTICE_V2_DE } from './de.js';
import { NOTICE_V2_EN } from './en.js';
import { NOTICE_V2_FR } from './fr.js';
import { NOTICE_V2_UK } from './uk.js';
import { NOTICE_V2_AR } from './ar.js';
import { NOTICE_V2_UR } from './ur.js';

/**
 * Notice v2 by language: the six UI languages (owner D20). German is binding;
 * the five translations were made from it on 2026-12-23 and each says so.
 * Every other supported language is served the German (service.requestConsent).
 */
export const NOTICES_V2: Partial<Record<SupportedLanguage, StructuredNotice>> = {
  de: NOTICE_V2_DE,
  en: NOTICE_V2_EN,
  fr: NOTICE_V2_FR,
  uk: NOTICE_V2_UK,
  ar: NOTICE_V2_AR,
  ur: NOTICE_V2_UR,
};
