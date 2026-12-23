# Database Schema (Cloudflare D1 / SQLite)

Migration: `migrations/0001_init.sql` — apply with
`wrangler d1 migrations apply dghs-hospital-directory [--local|--remote]`.

## hospitals
| Column | Notes |
|---|---|
| `id` | INTEGER PK, unique internal ID |
| `dghs_facility_id` | DGHS/MOHFW registry ID (indexed) |
| `facility_code` | DGHS facility code, UNIQUE when present |
| `name_en` | required |
| `name_bn` | Bangla name |
| `head_name`, `head_designation` | hospital head |
| `head_official_phone` | head's official contact |
| `hospital_phone` | hospital official phone |
| `official_email` | official DGHS email |
| `division`, `district`, `upazila`, `address` | address may be an administrative location, labelled as such |
| `category` | facility type (see inclusion list in README) |
| `bed_capacity` | only when verified / stated by type name |
| `is_active` | 0/1 |
| `source_url` | original official source |
| `verification_status` | `verified` / `unverified` / `pending_review` |
| `last_verified_at` | date |
| `created_at`, `updated_at`, `updated_by` | bookkeeping |
| `archived_at` | soft-delete marker (NULL = live) |

Personal contact details are intentionally **not stored** for public display.
Indexes: name_en, name_bn, dghs_facility_id, division, district, upazila,
category, is_active, head_name, updated_at, verification_status.

## users / sessions
`users(id, email UNIQUE, password_hash, role admin|editor|viewer, is_active,
created_at, updated_at)` — password hash is PBKDF2-SHA256, 100k iterations,
16-byte salt, format `pbkdf2$100000$<salt_b64>$<hash_b64>`.
`sessions(id, user_id FK, token_hash UNIQUE, csrf_token, expires_at,
created_at)` — only the SHA-256 of the session token is stored; the raw token
lives in an httpOnly cookie.

## change_history
`(id, hospital_id FK, field, old_value, new_value, changed_by, changed_at,
source)` — every admin edit, import-applied update and sync approval records
per-field previous values. Source examples: `admin-ui`, `admin-import`,
`sync-approval`.

## proposed_changes (review queue)
`(id, hospital_id FK nullable, facility_code, field, current_value,
proposed_value, source, status pending|approved|rejected, created_at,
reviewed_by, reviewed_at)`. `field = '__new_record__'` means a proposed new
hospital, with the full record as JSON in `proposed_value`. Nothing in this
table is public until approved.

## audit_logs / import_batches
`audit_logs(id, actor, action, entity, entity_id, details, ip, created_at)` —
logins (incl. failures), CRUD, imports, exports, reviews, sync checks.
`import_batches(id, filename, source, total_rows, inserted, updated,
conflicts, skipped, errors JSON, imported_by, created_at)`.
