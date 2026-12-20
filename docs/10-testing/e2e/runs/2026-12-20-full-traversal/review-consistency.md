# Phase 3: consistency review (consistency-reviewer, Haiku; code-verified, read-only), 2026-12-20

Condensed by the orchestrator. Integrity check: 0 new blocking (103 total, 95 orphan warnings baselined).

## Headline: the consent notice (CR-3, CR-15), High
- Served German-only for all 13 languages (consent/service.ts:41-46, :127-129), contradicting **ADR-068** (owner: "put notice in the language selected be it any language"). ADR-068 §1/§4 and register **SIR-CONSENT-012** (governance register :348, :363) still call it a latent placeholder, but commit 6b6e95de (2026-08-24) made it live German text. The docs are stale (append a new dated entry; don't rewrite).
- §2 placeholder still present (service.ts:63). The notice says info@deepcleaninghub**.com**, the web footer info@fhm-hotelservice.de; "Berner Str." vs "Berner Straße".
- ConsentRecord stores no notice language, so an audit can't show which text was shown.
- **DPO decisions:** which text is binding; translation source (not the machine-translated catalogues); whether to bump CURRENT_NOTICE_VERSION (service.ts:37) to v2 to force re-acceptance; what happens to v1 grants given to text with placeholders. Engineering: per-language copy, an explicit "German legal text" fallback label, an expand-only migration adding notice_language, and a release-gate test that the notice contains no "[" placeholders.

## Items
| CR | Orig | Verdict · sev | Root cause / evidence | Fix approach |
|---|---|---|---|---|
| CR-1 | WSTAFF-8, WM-4, W-R3, W-R30 | AGREE · **High** | ~16 distinct formats. Web lib/format.ts:11,41 use browser locale, no tz, seconds; calendar.ts:146-155 hard-codes "en"; manager assignment-format.ts uses "YYYY-MM-DD HH:mm"; several mobile files hard-code 'en-US'; worker shifts.tsx not UTC-pinned (off-by-one west of Greenwich). No shared mobile date module | One formatter per platform: dayShort "Sun, 20 Dec", dayLong "10 Feb 2027", dayLongWeekday, dateTime "10 Feb 2027, 05:02", time "05:02"; Berlin, 24h, app language; static guard test against bare toLocale*String(), 'en-US', toISOString().slice(0,10) |
| CR-2 | WSTAFF-10, WM-5, W-R27 | AGREE · Medium | Raw position enum rendered (marketplace.tsx:31, job/[id]:55, requests/page.tsx:50…); RoleBadge.tsx:4-9 and ThemeToggle.tsx:8-12 hard-coded English; settings/page.tsx:78-80 sentence; roles.housekeeper/supervisor missing | positionLabel(t); t(`roles.${role}`); keys in all 4 catalogues. **Conflict:** web-only keys must be dead keys in mobile catalogues (forbidden), so the Lead Architect must decide |
| CR-4 | W-R8 | AGREE · Low/Med | Same BackLink; screen-shell padding differs (settings/profile-details vs documents/hr/consent) | One shared screen shell |
| CR-5 | W-R9 | AGREE · Medium | No BackLink on notifications, marketplace, leaderboard | Add a BackLink, or make them roots with an active tab |
| CR-6 | W-R4–7 | AGREE · Medium | UploadDocumentCard.tsx:76-85 bypasses the shared Button/PhotoPickerRow; only the camera button is filled | Use shared Button (primary + secondary); measure contrast first |
| CR-7 | W-R33 | AGREE · Low | SectionHeader uses JS toUpperCase (locale-blind) | Choose a heading-case rule; drop toUpperCase |
| CR-8 | W-R34, W-R20, W-R10, WSTAFF-11 | AGREE · Medium | Three ChatLauncher implementations, no bottom inset token | One launcher plus an inset token used by all screens |
| CR-9 | WSTAFF-7 | AGREE · Low | No shared refusal component; 6 different refusal keys; payslips/inspections render blank for workers | RoleRefusal component + common.notAllowedForRole |
| CR-10 | APPLE-13, UI-1 | AGREE · Medium ⚖ | Mobile "Hotel CRM Worker/Checker/Manager", login "Hotel CRM", subtitle "Worker Portal"; web "FHM Hotelservice"; daiwi "Hotel CRM Version Control" | Owner: one product name; legal entity only in imprint, notice and footer |
| CR-11 | WM-12 | AGREE · Low ⚖ | Work request / Job request / Calendar plan / Assignment / Job Marketplace | Proposed: Shift, "Open to all eligible workers", Placement, Assignment, "Open shifts" (UI only) |
| CR-12 | new | Low | "Rooms" vs "Room board" | "Room board" (manager), "My rooms" (worker) |
| CR-13 | F-003 | PARTIAL DISAGREE · **Medium** | Two different exports, same label: settings = .xlsx work history; profile = GDPR JSON | One card with two named actions (owner/DPO labels) |
| CR-14 | new | Low | 9 byte-identical worker/checker files; worker and checker import 0 from mobile/shared, manager 94 | Move to shared (dependency review) or parity tests |
| CR-16 | new | Medium | Hermes timeZone: a comment says unreliable, but other files use it | Device check |
| CR-17 | new | Medium ⚖ | 'en' → en-US (month-first, AM/PM) is the source of "12/20/26" | Owner: English as en-GB? Arabic digits? |
| CR-18 | new | Medium | Calendar month and weekday names English in every locale | Pass the locale |
| CR-19 | new | Low | Raw ISO date on the web worker dashboard (WorkerUpcomingSchedule.tsx:73) | Use the formatter |
| CR-20 | new | Low (verify) | housekeeping "today" via toISOString().slice(0,10) on web and manager | Berlin day key |
| CR-21 | new | Low | t(key, 'English default') fallbacks mask missing keys | Remove; guard test |
| CR-22 | new | Medium ⚖ | Some screens use hotel.timezone, others Berlin, for "today" | Owner: one rule |

## Escalations
1. DPO: consent notice language, binding text, version bump, v1 grants (CR-3/15). Highest.
2. Owner: product and store name (CR-10). 3. Owner: en-GB vs en-US, Arabic digits (CR-17). 4. Owner/DPO: export labels (CR-13). 5. Owner + Lead Architect: terminology (CR-11/12). 6. Owner: display timezone (CR-22). 7. Lead Architect: web-only keys vs locales parity test. 8. Dependency review: shared mobile formatter/UI kit (CR-14). 9. Testing: Hermes timeZone (CR-16).
