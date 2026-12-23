# Data Sources

Official sources only. No fabricated records. The bundled dataset
(`data/hospitals-enriched.csv` / `.json`, 676 hospitals, collected
2026-12-23) comes from sources 1 and 4 below; `seed/test-fixtures.sql` is
clearly marked TEST data for local development only.

## 1. MOHFW HRIS Facility Registry (primary)
- Public grid: https://hris.mohfw.gov.bd/public/facility-registry
  Columns: ID, Name, Name (Bangla), Code, Email, Agency, Type, Primary
  Ownership, Division, District, City Corporation, Upazila, Active.
  **No phone, no street address, no export**; filters are not in the URL;
  detail profiles require login (**not bypassed**).
- Public report endpoint used by `scripts/fetch-hris-registry.mjs`:
  `https://hris.mohfw.gov.bd/public/facility-registry/reports/organization-list?submit=Run&is_active=1&columns_csv=id,name,name_bn,code,email_1,facility_agency_name,facility_type_name,division_name,district_name,city_corporation_name,upazila_name,paurasava_name,union_name,is_private&alias_columns_csv=Id,Name,Name+Bangla,Code,Email,Agency,Type,Division,District,City+Corporation,Upazila,Paurasava,Union,Private&page=N`
  (50 rows/page; verified responding 2026-12-23; total registry 39,455).
- Importer behaviour: identifiable User-Agent, sequential requests with
  1.5 s default delay, on-disk page cache (`data/cache/hris/`), resumable,
  stops on HTTP errors. Applies the inclusion rule per row (README) and
  emits `data/hris-hospitals.csv` / `.json` + `data/hris-quality-report.json`.
- Field mapping: Id→`dghs_facility_id`, Code→`facility_code`, Name→`name_en`,
  Name Bangla→`name_bn`, Email→`official_email` (invalid emails dropped),
  Type→`category`, Division/District/Upazila as-is, `is_active=1` (endpoint
  queried with `is_active=1`), `source_url` = registry URL,
  `verification_status='unverified'` until reviewed.
- Address: constructed **only** from union/paurasava/upazila/district/division
  and labelled `(administrative location)` — never a fabricated street address.
- Bed capacity: derived **only** where the type name states it
  (10/20/25/30/31/50-bed Hospital) or from classification lists; else NULL.

## 2. DGHS Facility Head Contact Information
https://old.dghs.gov.bd/dghs_website/facilityHeadContactInformation.php
**Unreachable on 2026-12-23** (host-wide connection resets from multiple
browsers; no CAPTCHA/login bypass attempted). Head information therefore
comes from source 4. Retry this source when the host responds; only
official institutional contacts may be published — personal emails/phones
are excluded (the page is known to mix in personal Gmail/mobiles).

## 4. Public facility profiles (hrm.dghs.gov.bd) — enrichment
`https://hrm.dghs.gov.bd/public/facility-registry/facilities/{id}/profile`
and `?tab=detailed-information` serve the same registry profiles publicly
(the hris.mohfw.gov.bd mirror redirects profiles to login).
`scripts/enrich-profiles.mjs` (polite, cached, resumable) adds per hospital:
head name + designation, facility mobile / official contact and land phone
(→ `hospital_phone`), mailing address, latest/approved bed count, and the
profile last-updated date (→ `last_verified_at`). Personal emails are never
imported; `official_email` only from the registry or `@*.dghs.gov.bd` /
`@*.gov.bd` addresses. `head_official_phone` stays NULL unless a source
explicitly labels a number as the head's official contact.
2026-12-23 run: 676/676 enriched — head 676, phone 626, mailing address
597 (79 administrative-location only), beds 430, email 648.

## 3. DGHS Hospital Classification
https://hospitaldghs.gov.bd/list-of-2ndary-tertiary-level-hospital/
15 PDF lists inspected 2026-12-23: bed-capacity lists (10-bed 17, 20-bed
32, 31-bed 266, 50-bed 158, 100-bed 31, 150-bed 1, 200-bed 1, 250-300-bed
26, 500-bed General 2, 500-bed MC 11, 1500-bed old MC 7; fields name/
division/district/upazila/beds, 2020 uploads), District Hospital PDF
(68 entries) and Tertiary PDF (25) with facility code + official email +
phone/mobile (2019 uploads — cross-check only, marked unverified), and
Bangla medical-college (25 rows) / district-sadar (62 rows) name lists
updated 2024-06-09.

## Scheduled sync (honest scope)
The Worker cron (daily 03:00 UTC, `wrangler.toml`) checks reachability of the
three URLs above and logs to `audit_logs`. If `DGHS_SYNC_FEED_URL` is set to a
structured JSON/CSV feed (same columns as CSV import), it diffs records by
facility code/ID and writes **proposed_changes** for admin review — new
records, changed fields and deactivations alike. It never auto-publishes
contact changes and never bypasses CAPTCHA/login. With no feed configured it
logs and no-ops safely. The HRIS HTML report is pulled by the Node importer
script (above), not by the cron, because a full polite crawl is ~hundreds of
pages and belongs in a resumable batch job, not a Worker invocation.
