# Apple App Store review readiness: static check (read-only)

Date: 2026-12-20. Scope: `mobile/worker-app`, `mobile/checker-app`, `mobile/manager-app` at 1.0.5 (build 6). No code changed.
Sources read first: `CLAUDE.md` (Orla section), `docs/09-mobile/APP_REVIEW_SUBMISSION.md`, `docs/09-mobile/APP_STORE_DISTRIBUTION.md`.

Caveat: `ios/` is untracked prebuild output (`mobile/*/.gitignore:42`). The Info.plist and entitlement files read below are local copies. EAS regenerates them from `app.json`, so the shipped IPA must be checked after build. Store listing text, privacy questionnaire answers and support/privacy URLs live in App Store Connect and are not in the repo, so they are marked unverified.

Severity key: high = likely rejection; medium = plausible rejection or reviewer confusion; low = hygiene.

## Findings

APPLE-1 · all three · 5.1.1(v) account deletion · severity: high (manager), medium (worker, checker)
- Evidence: no in-app delete or request-deletion control in any app. The only "delete" strings are for documents, hotels and groups (`mobile/worker-app/src/lib/i18n/locales/en.json:508`, `:1007`, `:1044`). Sign-out is the only account action: `mobile/checker-app/src/app/(app)/profile.tsx:34-37, 139-141`. Worker Settings offers only password reset (`mobile/worker-app/src/app/settings.tsx:43-78`).
- Manager creates accounts for staff from the Team screen (`mobile/manager-app/src/app/team/new.tsx`), so the app does support in-app account creation, though not self-registration. That is the weakest point of the employer-provisioning argument.
- Reviewer sees: sign-in only, no deletion path.
- Note: `APP_REVIEW_SUBMISSION.md` section 1 "ACCOUNTS AND SIGN-IN" argues there is no registration or deletion because the employer provisions accounts. It does not cite the 5.1.1(v) employer-managed exemption explicitly.
- Fix: state the exemption in Notes with the employer-provisioning reasoning. Consider a "Request account deletion" action that opens a support mailto or form, which is the cheapest way to close the gap.

APPLE-2 · all three · 5.1.1(i) in-app privacy policy link · severity: high
- Evidence: no privacy policy or Datenschutz link in any app's source (grep of `mobile/*/src` for privacy/datenschutz/imprint and https links finds none). `app.json` has no privacy field in any of the three apps. The only in-app privacy text is the consent notice (`backend/src/modules/consent/service.ts:47-132`), which is shown only on the daily gate.
- Reviewer sees: no privacy policy reachable from Settings or Profile.
- Store-side Privacy Policy URL and Support URL: not in repo, unverified. `APP_REVIEW_SUBMISSION.md` section 4 says they must load without login.
- Fix: add a "Privacy policy" row in Settings/Profile in each app, opening the deepcleaninghub.de policy page (URL to confirm, it must not be the notice text). Set the same URL in App Store Connect.

APPLE-3 · all three (consent gate applies to worker, checker, manager, RM) · 2.1 placeholder content · severity: high
- Evidence: `backend/src/modules/consent/service.ts:63` reads "Sofern ein Datenschutzbeauftragter bestellt ist: [Name / Funktion], [Anschrift], E-Mail: [datenschutz@…]". This is the known F-001. The same notice has a second contact problem: `service.ts:59` gives `info@deepcleaninghub.com`, not the `.de` domain used elsewhere.
- Also `service.ts:127-128`: the German text is served for all 13 languages. An English-language reviewer sees German legal text on first sign-in.
- The gate is on by default: `backend/src/config/env.ts:236` (`FEATURE_CONSENT_GATE` default true) and `env.ts:243-245` (`CONSENT_GATE_ROLES` default `worker,checker,manager,regional_manager`). Each app mounts it: `mobile/worker-app/src/app/_layout.tsx:89-98`, `mobile/checker-app/src/app/_layout.tsx:93-146`, `mobile/manager-app/src/app/_layout.tsx:102-108`.
- Reviewer sees: a full-screen German legal notice with bracketed placeholders, every day.
- Fix: fill in the DPO line or remove the bracketed clause, and confirm the domain. Translate or present the notice in the app's language before submission.

APPLE-4 · all three (sign-in for review) · 2.1 / demo walls · severity: medium
- Consent gate: see APPLE-3. `APP_REVIEW_SUBMISSION.md` section 3 says only "If the data-consent screen appears, answer it" in the worker recording steps. It does not cover checker or manager, and it does not say the gate repeats daily.
- Onboarding gate (worker): `mobile/worker-app/src/components/AuthGuard.tsx:49-60` (via `lib/onboarding-gate-decision.ts`) redirects any worker whose `employment_status` is not ACTIVE to the onboarding screen. A demo worker that is not ACTIVE will not reach the shift screen. The demo-tenant checklist (`APP_REVIEW_SUBMISSION.md` section 1) does not mention this.
- Location: check-in does not require location. `mobile/worker-app/src/app/shift/[id].tsx:90-97` enforces the geofence only where configured, and `mobile/worker-app/src/lib/optional-location.ts` tolerates denial. The doc's "location denied still checks in" claim is consistent with this code.
- No email verification, MFA or TOTP was found in the three apps.
- Fix: add to Notes that the demo accounts are ACTIVE and have consent pre-accepted for the review window, and that a German consent notice appears daily with an Accept button.

APPLE-5 · all three · 2.3.1 Orla disclosure in store listing · severity: medium (unverified)
- In-app disclosure is present: "AI assistant · can make mistakes" at `mobile/worker-app/src/app/assistant.tsx:171`, `mobile/checker-app/src/app/assistant.tsx:171`, `mobile/manager-app/src/app/assistant.tsx:180`.
- Orla is reachable from all three: `mobile/worker-app/src/components/ChatLauncher.tsx:69`, `mobile/checker-app/src/components/ChatLauncher.tsx:69`, `mobile/manager-app/src/components/ChatLauncher.tsx:88, :110`. The accessibility label is `t('chatbot.title', 'Orla')`.
- Store description is not in the repo (no fastlane, store.config or metadata file found). The paragraph template in `APP_REVIEW_SUBMISSION.md` section 4 must be pasted into App Store Connect for each app. Unverified.
- Zelle: no user-facing occurrence. Matches are code comments only (`ChatLauncher.tsx:82-83` worker/checker, `:123-124` manager). "Zielzelle" in `de.json:702` is a false positive. No Zelle in any Info.plist or app.json.
- Fix: confirm the App Store description contains the Orla paragraph in all three listings before submission.

APPLE-6 · worker · purpose string names a control that does not exist · severity: medium
- Evidence: `mobile/worker-app/app.json:67` and `mobile/worker-app/ios/HotelCRMWorker/Info.plist:70-71`: "Used only when you press Verify Location, to check whether you're at the hotel." No Verify Location step exists: `mobile/worker-app/src/app/shift/[id].tsx:90-91` says "there is no separate 'Verify Location' step". Location is requested during check-in.
- Reviewer sees: a permission prompt that refers to a button they cannot find.
- Fix: "Used only when you check in to your shift, to confirm you are at the hotel." (mirror the checker wording, `checker-app/app.json:68`).

APPLE-7 · worker, checker · photo and camera purpose strings too narrow · severity: low
- `mobile/worker-app/app.json:79-80` says "to show that rework is done". `mobile/checker-app/app.json:80-81` says "photo evidence to a room inspection". Both apps also upload documents through `UploadDocumentCard` (`mobile/worker-app/src/app/documents.tsx`, `mobile/checker-app/src/app/documents.tsx:64`), so the camera and library are used for employment documents too. The plist copies are at worker `Info.plist:60-61, 76-77`.
- Fix: list documents in the strings, for example "to attach a photo to a document or a room record".

APPLE-8 · manager · location keys for a permission the app does not use · severity: medium
- `mobile/manager-app/ios/HotelCRMManager/Info.plist:66-71` contains NSLocation keys with generic text "Allow $(PRODUCT_NAME) to access your location". `mobile/manager-app/app.json` has no expo-location plugin and no location string. `mobile/manager-app/package.json:38` still lists expo-location, and grep finds no `expo-location` import in `mobile/manager-app/src` (only a test allowlist at `src/__tests__/native-module-imports.test.ts:33`).
- Reviewer sees: a location prompt for a manager screen that has no location feature.
- Fix: remove expo-location from manager-app/package.json if unused, then confirm on the built IPA that the NSLocation keys are gone.

APPLE-9 · all three · generic or unused usage keys in the generated plist · severity: low
- Keys with generic text and no matching code: NSLocationAlwaysUsageDescription and NSLocationAlwaysAndWhenInUseUsageDescription, "Allow $(PRODUCT_NAME) to access your location" (worker `Info.plist:66-69`, checker same). Always is never requested (`optional-location.ts` uses foreground only).
- NSFaceIDUsageDescription (`Info.plist:62-63`) and NSMotionUsageDescription (`:74-75`): no LocalAuthentication or motion API in `mobile/*/src`.
- NSLocalNetworkUsageDescription (worker `Info.plist:64-65`) is dev-launcher text, and expo-dev-client is a production dependency.
- Background location: none requested. Pass for 5.1.1 / 2.5.4. No UIBackgroundModes key in any plist.
- Fix: turn off the Always keys in the expo-location plugin config, remove unused plugins, and rebuild.

APPLE-10 · all three · privacy manifest collected-data types empty · severity: low
- `mobile/*/ios/*/PrivacyInfo.xcprivacy` has NSPrivacyTracking false (pass) but no NSPrivacyCollectedDataTypes entries. The App Store Connect questionnaire must declare contact info, user content (photos, documents, assistant messages), and location for worker and checker, per `APP_REVIEW_SUBMISSION.md` section 4. Unverified.

APPLE-11 · all three · 2.3.1 / network hygiene · severity: low
- `http://maps.apple.com` at `mobile/worker-app/src/lib/map-link.ts:43, :49` and `mobile/checker-app/src/lib/map-link.ts:43, :49`. Not an ATS exception, but change to https.

APPLE-12 · all three · speech disclosure · severity: low
- `mobile/*/src/hooks/use-speech-input.ts:191` sets `requiresOnDeviceRecognition: false`, so dictated audio may go to Apple's servers. The NSSpeechRecognitionUsageDescription strings (`app.json` line 26 worker/checker, line 27 manager) do not say so, and the review doc says only "Apple's Speech framework".
- Fix: state in the disclosure that speech may be processed by Apple.

APPLE-13 · all three · app name consistency · severity: medium
- Login title is "Hotel CRM" (`mobile/worker-app/src/app/(auth)/login.tsx:90`, `checker-app/src/app/(auth)/login.tsx:86`) with subtitle `APP_NAME` = "Worker Portal" (`mobile/worker-app/src/constants/app-config.ts:3`) and "Checker Portal" (`mobile/checker-app/src/constants/app-config.ts:3`). Manager subtitle is "Hotel CRM Manager" (`manager-app/src/constants/app-config.ts:3`).
- Home-screen name is "Hotel CRM Worker/Checker/Manager" (`CFBundleDisplayName`, `app.json` line 3). `APP_REVIEW_SUBMISSION.md` names the apps "FHM Worker/Manager/Checker". The store name is not in the repo, unverified.
- Fix: decide the store name and align `app.json` name, login text and APP_NAME.

APPLE-14 · all three · version and build · pass
- `app.json` version 1.0.5 and buildNumber "6" in all three (`app.json` lines 5 and 23). Info.plist CFBundleShortVersionString 1.0.5 and CFBundleVersion 6 match. Android `versionCode` is 1 in all three, which is not an iOS issue but should be checked against EAS autoIncrement.

APPLE-15 · all three · ATS and private APIs · pass
- `NSAllowsArbitraryLoads` is false in all three plists (`Info.plist:51-52`). No private-API or swizzling calls in `mobile/*/src` or `plugins/` (Pods not inspected). API base URLs are https (`eas.json` per app).
- `aps-environment` is "development" in local `*.entitlements`. EAS production signing sets it; confirm on the IPA.

## Passes (checked, no finding)
- Camera, photo library and microphone keys exist wherever the code uses them (worker, checker, manager).
- Orla microphone string names Orla, not Zelle.
- Version and build match across app.json and Info.plist.
- No background modes, no background location, ATS not relaxed.

## Top 5 rejection risks
1. APPLE-2 · no in-app privacy policy link (5.1.1(i)) · high.
2. APPLE-3 · bracketed placeholders in the consent notice shown on sign-in (2.1) · high.
3. APPLE-1 · no account deletion path, manager creates staff accounts (5.1.1(v)) · high.
4. APPLE-4 · daily consent gate and onboarding gate not covered in demo Notes (2.1) · medium.
5. APPLE-6 · location prompt names a "Verify Location" control that does not exist (5.1.1 clarity) · medium.

Unverified, must check in App Store Connect: store description Orla paragraph (APPLE-5), support and privacy URLs (APPLE-2), privacy questionnaire (APPLE-10), store display name (APPLE-13).
