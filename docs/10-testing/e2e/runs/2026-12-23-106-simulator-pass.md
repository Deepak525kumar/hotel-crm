# 2026-12-23: 1.0.6 (7) cold-install pass on the simulator, all three apps

**What ran:** Release builds of FHM Worker, FHM Checker and FHM Manager 1.0.6 (7) at `19347a32`, each
deleted, privacy-reset and installed fresh on an iPhone 18 Pro Max simulator (iOS 27.3), driven with
Maestro against **production** as seeded `@demo-20261220.invalid` users. Every write is in
`2026-12-20-full-traversal/write-ledger.md`. Device checks (TestFlight) are still to do.

## Found and fixed in this pass

**The consent notice came in German while the app was in English** (worker, checker, manager). A user
with no saved language preference got the server's default (German) because the gate did not send
the app's language. Two causes, fixed together in `19347a32`:

1. `ConsentGate` now sends `i18n.language` when the user has no `preferred_language`. With a saved
   preference it sends nothing, so the server's choice stands.
2. The locale reconcile in `_layout.tsx` ran once per launch, so a sign-in after a signed-out start
   never applied the new user's preference. Moved into `useLocaleReconcile`, which runs again per user id.

Tests that fail on the old code: `consent-notice-language.test.tsx` and
`locale-reconcile-on-sign-in.test.tsx` in each app (4 of 6 fail against the previous code).

## Results

| Check | Worker | Checker | Manager |
|---|---|---|---|
| Branded splash, no blank screen (cold launch, nothing compiling) | yes (timed under build load) | ~3 s | ~4 s |
| Name on login | FHM Worker / FHM Hotel Services | FHM Checker / FHM Hotel Services | FHM Manager / "Sign in to FHM Manager" |
| No notification prompt before sign-in (APPLE-16) | PASS | PASS (none shown on login) | PASS: prompt after consent, as "FHM Manager" |
| Consent v2 in the app's language, 14 sections, binding note, Grant/Decline pinned | PASS | PASS | PASS |
| Sign Out reachable from the gate | PASS | PASS | PASS |
| Sign-out on Profile, clear of Orla | PASS | PASS | Labelled "Log out"; Orla covers its right end at the bottom of the scroll (nit) |
| Privacy policy opens deepcleaninghub.de/privacy | PASS (Settings) | PASS (Settings) | PASS (Profile) |
| Delete account present | PASS, flow run end to end | present | present |
| Reinstall opens signed out (APPLE-K1) | PASS | not repeated | not repeated |

**Delete account, worker (w1202), read back in Postgres:** `is_active=false`, `deleted_at` null (the
request awaits a manager, as designed), `token_generation` 0→1, `AccountDeletionRequest` REQUESTED at
09:11:39Z; sign-in answers 403. Left REQUESTED for teardown.

**Store binaries:** all three archives exported for App Store Connect, signed `Apple Distribution
(D2H3R3L4Z9)` with App Store profiles, `aps-environment=production`, 1.0.6 (7), built after the fix.
Export logged "No provider associated with App Store Connect user": the signed-in Apple ID can sign
but may not be able to upload.

## Notes, not defects

- The privacy page opens in German whatever the app language; English is one tap away. Could pass
  `?lang=` from the app later.
- Manager login has no "FHM Hotel Services" subtitle, unlike worker and checker.
- Manager Profile shows the export description styled like a button.
- chk121's v2 grant at 13:39:35Z was not made by the automation (see ledger).
