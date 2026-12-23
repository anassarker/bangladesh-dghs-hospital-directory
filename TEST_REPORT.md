# Test Report

Environment: Node v24.22.1, npm 10.9.4, local Cloudflare D1 + `wrangler dev`.
Date: 2026-12-23. Only results actually run are listed; anything not run is
marked NOT TESTED.

## Automated unit tests — PASS
`npm test` (vitest): **19/19 tests passed** in `tests/core.test.ts`:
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
**Live HRIS crawl: NOT RUN** in this build phase (data collection is a
separate step; the endpoint's existence/shape comes from verified research).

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
- **Real data**: no real hospital records imported; counts/quality of the
  ~700-record dataset are unknown until the HRIS pull + verification run.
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
