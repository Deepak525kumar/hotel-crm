# 2026-12-23 — Consent notice v2 and privacy page, production verification

- **Build:** `9010bc87` (backend deployed by hand over SSM, `deploy.sh`, no migrations; web by Vercel on push)
- **When:** 2026-12-22, about 22:20 Berlin (outside shift start)
- **Who:** seeded worker `w1201` (tag `demo-20261220`), never admin. At most one request per second.
- **Writes:** in `runs/2026-12-20-full-traversal/write-ledger.md`

## What was checked, and how

| Check | Path | Result |
|---|---|---|
| Notice per language | `POST /consent/request {consent_instance: daily-access-gate, language}` for en, de, fr, uk, ar, ur | PASS: each answers `notice_version v2` with `language` equal to the one asked, `notice` with 14 sections, ar and ur `rtl: true`, en/fr/uk/ar/ur carry the binding note, de does not |
| No placeholders | every string in `notice` plus `notice_content`, per language | PASS: no `[` or `]` in any string (F-001's `[Name / Funktion]` is gone) |
| Old apps get v2 | `notice_content` per language | PASS: 7.7k–10.8k characters of flattened v2 in the language asked (1.0.5 apps render this field) |
| Acceptance at v2 | `POST /consent/decisions GRANTED v2` | PASS: 201; `ConsentRecord` row `v2 GRANTED 2026-12-22 21:20:26` read back in Postgres |
| Stale version refused | `POST /consent/decisions GRANTED v1` after the bump | PASS: 422 "superseded notice version", no row written (Postgres shows only the v2 row at that time) |
| Status | `GET /consent/status` | PASS: `granted`, `notice_version v2` |
| Privacy page public | `GET https://deepcleaninghub.de/privacy`, no cookies | PASS: 200; contains "FHM Hotelservice GmbH", "Datenschutz", "Privacy policy", "Data Privacy Framework" |
| Link from sign-in | `GET /login` | PASS: `href="/privacy"` present |

A first pass of the bracket check reported `[` everywhere. That was the probe serialising the whole
notice to JSON, where `sections` is an array. Re-run over string values only: clean.

## Knowingly untested

- The structured consent screen and the Settings/Profile privacy links on a device: component tests
  only until the 1.0.6 build (`apple-reviewer-path.md` pass).
- The fr, uk, ar and ur wording has had no external review (owner choice, D20); the notice states
  that German is binding.
- Real users who accepted v1 earlier this evening (6 rows in the 30 minutes before the deploy) are
  asked again at their next gate. Expected (RULE-CONSENT-02), not observed.
