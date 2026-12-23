# Bangladesh DGHS Hospital Directory

Searchable, database-driven directory of hospitals under Bangladesh's
Directorate General of Health Services (DGHS), built from official
DGHS/MOHFW sources. Missing information is shown as **"Not Available"** —
never fabricated. Only publicly published official institutional contact
information is displayed; personal contacts are excluded.

**Status:** application complete and tested locally with the real dataset
(see [TEST_REPORT.md](TEST_REPORT.md)). **676 DGHS hospitals** imported
2026-12-23 from the official registry (all 8 divisions, all 64 districts)
and enriched from public facility profiles; dataset in `data/`
(`hospitals-enriched.csv` / `.json`). **Not yet deployed** — deployment
requires the project owner's GitHub/Cloudflare accounts
(see [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)).

## Stack

- Frontend: React + TypeScript + Vite + Tailwind CSS (hash routing, code-split admin)
- Backend: Cloudflare Worker (`worker/src/index.ts`) serving `/api/*` + static assets
- Database: Cloudflare D1 (SQLite), migrations in `migrations/`
- CI/CD: GitHub Actions (`.github/workflows/ci.yml`, `deploy.yml`)

## Features

**Public (read-only):** homepage with totals + division/district/category
statistics + recently updated + search; searchable/filterable directory
(name, Bangla name, facility code, head, phone, email; division/district/
upazila/type/active filters; server-side pagination); hospital profile pages
(all fields, source URL, last verified); statistics page including
bed-capacity breakdown and missing-information report.

**Admin (login required, roles admin/editor/viewer):** add/edit/archive/
delete (confirmation required, archive is soft-delete with restore), CSV +
Excel (.xlsx) + JSON import with conflict detection (differing values on
verified records go to a review queue — never silently overwritten), CSV +
Excel export, missing-info / unverified / recently-modified / archived views,
sync review queue (approve/reject), audit log, user creation (admin only).

**Sync:** daily Worker cron checks the three official DGHS source URLs and,
only if `DGHS_SYNC_FEED_URL` is configured with a structured JSON/CSV feed,
diffs it into the review queue. It never auto-publishes and never bypasses
CAPTCHA/login. See [DATA_SOURCES.md](DATA_SOURCES.md).

## Inclusion rule (user-approved 2026-12-23)

Agency = DGHS AND non-private AND active AND facility type in: Medical
College Hospital, District/General Hospital, General Hospital (Non District
Hospital), Upazila Health Complex, Specialized Hospital, Infectious Disease
Hospital, 10/20/25/30/31/50-bed Hospital, Chest Disease Hospital, Dental
College Hospital, Leprosy Hospital, Postgraduate Institute & Hospital,
Special Purpose Hospital, Trauma Center, Specialized Health Center, Hospital
of Alternative Medicine, Other Hospital (DGHS/non-private rows only) — roughly
700 records. Excluded: Community Clinic, UH&FWC, Union Health Center/Sub
Center, Urban Dispensary/PHC, NGO types, Private Hospital/Clinic, Combined
Military Hospital, Jail Hospital, City Corporation/Municipality Hospital
(unless agency = DGHS), MCWC (DGFP), offices/colleges without a hospital.
Implemented in `worker/src/lib/inclusion.ts` and `scripts/fetch-hris-registry.mjs`.

## Local development

```bash
npm install
npm run db:migrate:local                 # create local D1 schema
npx wrangler d1 execute dghs-hospital-directory --local --file seed/test-fixtures.sql  # TEST data only
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-password' node scripts/create-admin.mjs > /tmp/admin.sql
npx wrangler d1 execute dghs-hospital-directory --local --file /tmp/admin.sql
echo 'COOKIE_SECURE=false' > .dev.vars   # local http only
npm run build && npx wrangler dev        # http://localhost:8787
# or frontend-only dev with API proxy: npm run dev (needs wrangler dev running)
npm test && npm run typecheck
```

## Data import

```bash
node scripts/fetch-hris-registry.mjs     # polite, cached, resumable HRIS pull -> data/
node scripts/import-hospitals.mjs data/hris-hospitals.csv   # -> seed/generated-import.sql + quality report
```
…or use Admin → Import / Export in the browser. See
[DATA_VERIFICATION.md](DATA_VERIFICATION.md).

## Docs

[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) · [DATA_SOURCES.md](DATA_SOURCES.md) ·
[DATA_VERIFICATION.md](DATA_VERIFICATION.md) ·
[DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) · [ADMIN_GUIDE.md](ADMIN_GUIDE.md) ·
[TEST_REPORT.md](TEST_REPORT.md)

**Live site:** https://bangladesh-dghs-hospital-directory.anassarker500.workers.dev

**Repository:** https://github.com/anassarker/bangladesh-dghs-hospital-directory
