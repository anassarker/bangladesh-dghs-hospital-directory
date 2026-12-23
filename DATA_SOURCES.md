# Data Sources

Official sources only. No fabricated records are bundled with this codebase
(`seed/seed.sql` is intentionally empty; `seed/test-fixtures.sql` is clearly
marked TEST data for local development only).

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
Cross-reference for `head_name`, `head_designation`, `head_official_phone`.
Match by facility code/ID where possible; unmatched rows are reviewed
manually. Only official institutional contacts are published — personal
emails/phones are excluded.

## 3. DGHS Hospital Classification
https://hospitaldghs.gov.bd/list-of-2ndary-tertiary-level-hospital/
Secondary/tertiary classification + bed capacity where listed.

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
