# Admin Guide

Open `/#/admin` on the site and log in. Roles:
- **admin** — everything, including archive/delete and creating users.
- **editor** — add/edit/import/export, approve/reject proposed changes.
- **viewer** — read-only admin views.

## First admin
Created by the owner with `scripts/create-admin.mjs` (see DEPLOYMENT_GUIDE).
Additional users: `POST /api/admin/users` (admin only) with
`{email, password (min 10 chars), role}` — or re-run the script with
`ADMIN_ROLE=editor|viewer`. There is no public registration.

## Hospitals tab
Views: All / Missing info / Unverified / Recently modified / Archived, plus
search. **+ Add hospital** opens the full form (name EN required; category
from the DGHS type list; status Active/Inactive; verification status).
Edit updates head, phones, email, classification, status etc. — every change
is recorded in change history with previous values.
Archive (soft-delete, restorable) and Delete (permanent) ask for confirmation
in the UI and require `{"confirm":true}` in the API; admin role only.

## Import / Export tab
- Import CSV, Excel (.xlsx/.xls) or JSON. Column names must match database
  fields (`name_en`, `name_bn`, `facility_code`, `dghs_facility_id`,
  `head_name`, `head_designation`, `head_official_phone`, `hospital_phone`,
  `official_email`, `division`, `district`, `upazila`, `address`, `category`,
  `bed_capacity`, `is_active`, `source_url`, `verification_status`,
  `last_verified_at`). Max 5,000 rows per batch.
- Matching by facility_code, then DGHS Facility ID. New records are inserted;
  empty fields are filled; **differing values on verified records go to the
  Sync Review Queue instead of overwriting**. The import report shows
  inserted/updated/conflicts/skipped + row errors.
- Export downloads the full directory as CSV or Excel. Data changes are live
  immediately — no redeployment needed.

## Sync Review Queue tab
Proposed changes from imports and the scheduled sync (including proposed new
records and deactivations). Review current vs proposed value and source, then
Approve (applies + records history) or Reject. Nothing is published before
approval.

## Audit Log tab
Logins (including failures), creates/updates/archives, imports, exports,
review decisions and sync checks, with actor and timestamp.

## Data quality routine
Work the Missing info and Unverified views; verify against official sources;
set verification status + last-verified date. Never enter personal phone
numbers/emails — official institutional contacts only.
