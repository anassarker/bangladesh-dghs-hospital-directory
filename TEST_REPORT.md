# Test Report

Environment: Node v24.22.1, npm 10.9.4, local Cloudflare D1 + `wrangler dev`.
Date: 2026-12-23. Only results actually run are listed; anything not run is
marked NOT TESTED.

## Automated unit tests — PASS
`npm test` (vitest): **22/22 tests passed** (`tests/core.test.ts` 19 +
`tests/enrich.test.ts` 3 profile-parser tests):
- Validation: name_en required, unknown fields dropped, bad email/phone/
  beds/status/source_url rejected, is_active normalisation, partial updates.
- Auth: PBKDF2 hash/verify, wrong password rejected, salts differ, token
  randomness, CSRF constant-time compare.
- CSV: quoted commas/newlines, BOM, Bangla round-trip, formula-injection
  neutralisation, `+880…` phone numbers preserved on export.
- Search query builder: parameterized (injection string never enters SQL),
  all searchable fields, pagination clamping, sort allowlist, archived excluded.
- Import conflicts: verified-field differences → propose (never overwrite),
  empty-field fills and unverified updates → apply, identical/empty → skip,
  dedupe key prefers facility_code.
- Inclusion rule: DGHS/non-private/active hospital types included; private,
  non-DGHS (DGFP/MCWC), inactive, Community Clinic, Combined Military
  Hospital, Private Hospital/Clinic excluded; bed derivation from type name
  only; administrative address labelling.

## TypeScript + build — PASS
- `npm run typecheck` (frontend + worker tsconfigs): exit 0.
- `npm run build` (tsc + vite): success. Main bundle 240 kB (74.6 kB gzip);
  admin (xlsx) code-split into a separate 439 kB chunk loaded on demand.

## HRIS importer (offline fixture) — PASS
`node scripts/fetch-hris-registry.mjs --offline` against a cached 4-row HTML
fixture table: 2 included (Upazila Health Complex; 20-bed Hospital with
bed_capacity=20 derived), 2 excluded (Community Clinic; private Other
Hospital), invalid email dropped, administrative address labelled, quality
report + CSV/JSON emitted. `scripts/import-hospitals.mjs` on that CSV:
2 accepted, missing-field report correct, `ON CONFLICT(facility_code)
DO NOTHING` SQL generated.
**Live HRIS crawl: PASS (2026-12-23).** Full registry read: 790 pages,
39,455 rows, **676 included, 0 duplicates**. By category: Upazila Health
Complex 434, District/General 60, 20-bed 43, Medical College Hospital 37,
10-bed 15, Trauma Center 14, Specialized 13, Chest Disease 13,
Postgraduate Institute & Hospital 10, 31-bed 8, General (non-district) 6,
Infectious Disease 5, Leprosy 4, 30-bed 3, 50-bed 3, Specialized Health
Center 3, Dental College 2, Alternative Medicine 2, 25-bed 1. Excluded
types verified non-DGHS/private per-row (Other Hospital = No Agency;
Special Purpose Hospital mostly private). All 8 divisions, all 64
districts. Missing after registry only: email 28, upazila 18.

## Profile enrichment (live) — PASS
`scripts/enrich-profiles.mjs` against public hrm.dghs.gov.bd profiles:
676/676 enriched, 0 failures — head name 676, hospital phone 626, mailing
address 597, bed capacity 430, official email 648, profile verification
date 676. A parser bug found on real profiles (table-cell layout) was
fixed and re-verified before the full run. Known source-data issues kept
as-is and flagged: 4 placeholder phones `01700000000`, 1 short landline.

## End-to-end API (wrangler dev + local D1, TEST fixtures) — PASS
Migrations applied (27 commands), `seed/test-fixtures.sql` loaded (3 TEST
rows), admin created via `scripts/create-admin.mjs`. Verified with curl:
- `GET /api/stats` totals/division/district/category/bed/missing counts correct.
- Search (`?q=Alpha`), inactive filter, detail by facility_code.
- Unauthenticated admin access → 401; wrong password → 401.
- Login succeeds (httpOnly cookie + CSRF token); mutation without CSRF → 403.
- Create hospital → id returned; invalid payload → 422.
- CSV import: new record inserted (1), differing phone on a **verified**
  record → conflict queued (1), live phone unchanged until approval;
  approve → phone updated, change_history row written with source
  `sync-approval`.
- Edit (head + verification status); archive without confirmation → 400;
  with confirmation → archived and excluded from public search.
- CSV export downloads with correct headers/rows; missing-info view counts.
- Audit log contains login/login_failed/create/import/approve/update/
  archive/export entries.
- Homepage HTML served by the Worker static assets.

## NOT TESTED / limitations
- **Deployment**: not deployed (no GitHub/Cloudflare accounts used in this
  phase); GitHub Actions workflows are written but unrun.
- **Real data in local D1: PASS.** Fresh local D1: migration applied,
  676 INSERTs loaded, verified COUNT=676 / 64 districts / 8 divisions /
  50 missing phone. `wrangler dev` with real data: `/api/stats` totals
  correct (676 total, missing phone 50, email 28, beds 246), search and
  division+category filter return real records, homepage 200,
  unauthenticated admin 401, admin login + CSV export 200 (677 lines).
- Excel import/export is implemented in the browser (SheetJS) and typechecks/
  builds, but was not exercised in a real browser in this phase; CSV path was
  tested end-to-end.
- Mobile responsiveness: responsive Tailwind layout implemented, not visually
  verified in a browser in this phase.
- Scheduled sync: handler + cron trigger implemented; not run against live
  DGHS URLs in this phase (no feed configured → safe no-op by design).
- Rate limiting is per-Worker-isolate; production should add Cloudflare
  WAF/rate-limit rules (see DEPLOYMENT_GUIDE).
- Search uses SQL `LIKE` (parameterized) — fine at ~700 rows; revisit FTS5
  if the dataset grows by orders of magnitude.

## Deployment record (2026-12-23)
- GitHub repository (public): https://github.com/anassarker/bangladesh-dghs-hospital-directory
- Live site: https://bangladesh-dghs-hospital-directory.anassarker500.workers.dev
- Cloudflare D1 database: dghs-hospital-directory (id in wrangler.toml; not a secret)
- Migrations applied to remote D1; 676 hospitals loaded (changes: 676).
- Worker deployed with Wrangler; daily cron trigger 0 3 * * * active.
- Auto-deploy: Cloudflare Workers Builds connected to the GitHub repo, branch main,
  build `npm run build`, deploy `npx wrangler deploy`. Pushes to main deploy automatically.
- Live verification 2026-12-23: homepage HTTP 200; /api/stats total 676, active 676,
  missing phone 50, missing email 26, missing head name 50, missing beds 246.
