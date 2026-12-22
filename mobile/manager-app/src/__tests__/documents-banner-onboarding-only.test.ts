import { describe, expect, it } from '@jest/globals';
import { asksForMissingDocuments } from '@/lib/document-formatting';

/**
 * C10 (2026-12-20 traversal, W-R1 / MA-27): an ACTIVE housekeeper and an
 * ACTIVE manager were told "Please upload the following missing documents"
 * with six identity documents listed. The checklist gates onboarding only.
 */
const incomplete = { is_complete: false, missing_categories: ['TAX_NUMBER', 'ID_CARD', 'PASSPORT'] };

describe('missing-documents banner', () => {
  it('asks while onboarding (PENDING) and something is missing', () => {
    expect(asksForMissingDocuments('PENDING', incomplete)).toBe(true);
  });

  it('never asks an ACTIVE employee, or an account with no employment record (a manager)', () => {
    expect(asksForMissingDocuments('ACTIVE', incomplete)).toBe(false);
    expect(asksForMissingDocuments(null, incomplete)).toBe(false);
    expect(asksForMissingDocuments(undefined, incomplete)).toBe(false);
    expect(asksForMissingDocuments('DEACTIVATED', incomplete)).toBe(false);
  });

  it('says nothing once the list is complete', () => {
    expect(asksForMissingDocuments('PENDING', { is_complete: true, missing_categories: [] })).toBe(false);
    expect(asksForMissingDocuments('PENDING', null)).toBe(false);
  });
});
