-- Bangladesh DGHS Hospital Directory — initial schema (Cloudflare D1 / SQLite)
-- Apply: wrangler d1 migrations apply dghs-hospital-directory [--local|--remote]

CREATE TABLE IF NOT EXISTS hospitals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,           -- unique internal ID
  dghs_facility_id TEXT,                          -- DGHS/MOHFW facility registry ID
  facility_code TEXT UNIQUE,                      -- DGHS facility code (unique when present)
  name_en TEXT NOT NULL,
  name_bn TEXT,
  head_name TEXT,
  head_designation TEXT,
  head_official_phone TEXT,                       -- official contact of hospital head
  hospital_phone TEXT,                            -- hospital's official phone
  -- Personal contact details are intentionally NOT stored for public display.
  official_email TEXT,
  division TEXT,
  district TEXT,
  upazila TEXT,
  address TEXT,
  category TEXT,                                  -- e.g. Medical College Hospital, District Hospital,
                                                  -- General Hospital, Upazila Health Complex,
                                                  -- Specialized Hospital, Infectious Disease Hospital
  bed_capacity INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  source_url TEXT,                                -- original official source
  verification_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('verified', 'unverified', 'pending_review')),
  last_verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT,
  archived_at TEXT                                -- soft-delete / archive marker
);

CREATE INDEX IF NOT EXISTS idx_hospitals_name_en ON hospitals(name_en);
CREATE INDEX IF NOT EXISTS idx_hospitals_name_bn ON hospitals(name_bn);
CREATE INDEX IF NOT EXISTS idx_hospitals_facility_id ON hospitals(dghs_facility_id);
CREATE INDEX IF NOT EXISTS idx_hospitals_division ON hospitals(division);
CREATE INDEX IF NOT EXISTS idx_hospitals_district ON hospitals(district);
CREATE INDEX IF NOT EXISTS idx_hospitals_upazila ON hospitals(upazila);
CREATE INDEX IF NOT EXISTS idx_hospitals_category ON hospitals(category);
CREATE INDEX IF NOT EXISTS idx_hospitals_active ON hospitals(is_active);
CREATE INDEX IF NOT EXISTS idx_hospitals_head ON hospitals(head_name);
CREATE INDEX IF NOT EXISTS idx_hospitals_updated ON hospitals(updated_at);
CREATE INDEX IF NOT EXISTS idx_hospitals_verification ON hospitals(verification_status);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,                    -- PBKDF2-SHA256, salted (see worker/src/lib/auth.ts)
  role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin', 'editor', 'viewer')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,                -- SHA-256 of the session token (raw token only in cookie)
  csrf_token TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS change_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hospital_id INTEGER NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  field TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  changed_by TEXT,
  changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  source TEXT                                     -- e.g. 'admin-ui', 'csv-import', 'sync-approval'
);
CREATE INDEX IF NOT EXISTS idx_change_hospital ON change_history(hospital_id);
CREATE INDEX IF NOT EXISTS idx_change_at ON change_history(changed_at);

-- Sync / import review queue: proposed changes are NEVER auto-published.
CREATE TABLE IF NOT EXISTS proposed_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hospital_id INTEGER REFERENCES hospitals(id) ON DELETE SET NULL,
  facility_code TEXT,
  field TEXT NOT NULL,                            -- column name, or '__new_record__'
  current_value TEXT,
  proposed_value TEXT,                            -- JSON payload for '__new_record__'
  source TEXT,                                    -- source URL / import batch label
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by TEXT,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_proposed_status ON proposed_changes(status);
CREATE INDEX IF NOT EXISTS idx_proposed_hospital ON proposed_changes(hospital_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT,                                     -- user email or 'system'
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  details TEXT,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor);

CREATE TABLE IF NOT EXISTS import_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT,
  source TEXT,
  total_rows INTEGER NOT NULL DEFAULT 0,
  inserted INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL DEFAULT 0,
  conflicts INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL DEFAULT 0,
  errors TEXT,                                    -- JSON array of row errors
  imported_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
