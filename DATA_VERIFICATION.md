# Data Verification

## Principles
- Official sources only (see DATA_SOURCES.md); every record keeps its
  `source_url` and `last_verified_at`.
- Unavailable information is stored as NULL and displayed as
  **"Not Available"** — never guessed.
- Only publicly published official institutional contacts are shown.
  Hospital phone, head's official phone are separate fields; personal
  contacts are excluded from storage for public display.
- Automated imports/sync **never silently overwrite verified data**.

## Matching & deduplication
Records are matched by `facility_code` first, then `dghs_facility_id`.
`facility_code` is UNIQUE in the database. Within an import file, duplicate
keys are skipped and reported. The SQL importer
(`scripts/import-hospitals.mjs`) uses `ON CONFLICT(facility_code) DO NOTHING`
and prints a data-quality report (counts + missing values per field).

## Conflict rules (worker/src/lib/conflict.ts)
For an incoming record that matches an existing hospital:
- Identical or empty incoming values → skipped.
- Filling an empty field → applied, recorded in `change_history`.
- Updating an **unverified** record → applied, recorded in `change_history`.
- Differing value on a **verified** record's non-empty field → written to
  `proposed_changes` for admin approve/reject; the live value is unchanged.
Sync-feed diffs are stricter: *all* differing non-empty fields go to review.

## Verification workflow
1. Import HRIS data (`verification_status='unverified'`).
2. Cross-reference head name/designation/phone with the DGHS facility-head
   directory; classification/beds with hospitaldghs.gov.bd.
3. Admin reviews in dashboard (Missing info / Unverified views), corrects
   fields, sets `verification_status='verified'` and `last_verified_at`.
4. Later imports/syncs propose changes against verified records instead of
   overwriting them; approvals are recorded in `change_history` + audit log.

## Known gaps by source
- HRIS registry: no phone, no street address, no head information.
- Bed capacity exists only for bed-named types and classification lists.
- These gaps are expected and reported on the Statistics page
  (missing-information report) rather than filled with guesses.
