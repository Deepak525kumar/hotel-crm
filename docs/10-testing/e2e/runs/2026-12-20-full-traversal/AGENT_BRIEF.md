# Traversal agent brief (shared by every Phase 1 agent)

## Goal
Exercise every screen and every interactive element in your assigned slice. Record what's wrong: bugs, inconsistencies, broken or confusing flows, copy/i18n problems, accessibility gaps, and security issues. **Do not fix anything, and don't edit any file outside your own output files.**

## Environment
- Production: web `https://deepcleaninghub.de`, API `https://deepcleaninghub.de/api/v1`. Auth is by cookie (access_token).
- Simulator: iPhone 18 Pro Max, id `39409ADE-44D1-4C26-9EDE-0684FA139716`. Apps: `com.fhmhotelservices.workerapp`, `.checkerapp`, `.managerapp`, all 1.0.5 (6), pointed at production.
- Seeded fictional tenant, tag `demo-20261220`. Logins are listed in `/private/tmp/claude-501/s/125770755489/scratchpad/demo-logins.json`; one shared password is in `/private/tmp/claude-501/s/125770755489/scratchpad/demo-seed-password.txt`. **Never write the password into any file or report.**
- Groups: Demo Nord (Hamburg: Hafenblick (geofenced), Alsterhof, Förde Kiel), Demo Süd (München: Isartor, Englischer Garten; Augsburg: Fuggerstadt), Demo West (Köln: Domblick; Düsseldorf: Rheinufer), Demo Ost (leer), which is empty.
- Static inventory to tick off: `docs/10-testing/e2e/runs/2026-12-20-full-traversal/inventory.md`. Known defects and pass criteria: `docs/10-testing/e2e/README.md` and `scenarios/`. Don't re-report a defect listed there as new; mark it "known: <scenario>".

## Hard rules (production)
- Use only `@demo-20261220.invalid` accounts. **Never use the admin account.** Never touch a hotel or person whose name doesn't start with "Demo".
- **No email:** don't create or invite users, don't use forgot/reset password, and don't fulfil payslips or anything else that emails. Record each as "not exercised: sends email".
- Don't change enhancement rating, and don't upload real personal documents (a blank test image is fine).
- Don't load-test or brute-force. At most 1 request per second when probing.
- List every write you make (check-in, request, room action, absence, etc.) in your output under "Writes", with the screen and record.

## Maestro (simulator agents)
Binary: `~/.maestro-dl/maestro/bin/maestro`. Always export `MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true` and pass `--device 39409ADE-44D1-4C26-9EDE-0684FA139716`.
- See the screen: `maestro hierarchy > /tmp/h.json` (slow, ~30–60 s), or a screenshot with `xcrun simctl io 39409ADE-44D1-4C26-9EDE-0684FA139716 screenshot <file>.png`, then Read the png.
- Act: write a flow yaml (`appId: com.fhmhotelservices.workerapp` / `---` / steps such as `- launchApp`, `- tapOn: "Sign in"`, `- tapOn: {id: "..."}`, `- inputText: "..."`, `- scrollUntilVisible: {element: "...", direction: DOWN}`, `- back`, `- takeScreenshot: name`) and run `maestro test flow.yaml`. Keep flows short and incremental.
- Fresh state: `xcrun simctl terminate <dev> <bundle>`; to sign out, use the app's own logout button.
- Save screenshots under `docs/10-testing/e2e/runs/2026-12-20-full-traversal/shots/<agent>/` with descriptive names.

## Playwright (web agents)
`frontend` has Playwright 1.62. Write throwaway scripts in `/private/tmp/claude-501/s/125770755489/scratchpad/pw-<agent>/`, run them headless with node from the `frontend` dir (`node /path/script.mjs`), and screenshot each page into the shots folder.

## Output (one file per agent)
`docs/10-testing/e2e/runs/2026-12-20-full-traversal/agent-<name>.md` with:
1. **Coverage:** every inventory screen in your slice, marked visited, partial or not reached (with the reason).
2. **Element map:** per screen, the visible elements and what each one did.
3. **Findings**, each as: `id (<NAME>-n) · screen · element · severity (blocker/high/medium/low) · category (bug|inconsistency|flow|security|copy|i18n|a11y|apple-review)`, then repro steps, expected vs actual, and the screenshot path.
4. **Writes** you made.
5. **Not exercised**, and why.

Your final reply to the orchestrator: counts (screens visited, findings by severity) and your top 5 findings, under 250 words.
