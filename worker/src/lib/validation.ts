// Shared hospital field definitions + input validation (pure, unit-tested).

export const HOSPITAL_FIELDS = [
  'dghs_facility_id', 'facility_code', 'name_en', 'name_bn',
  'head_name', 'head_designation', 'head_official_phone', 'hospital_phone',
  'official_email', 'division', 'district', 'upazila', 'address',
  'category', 'bed_capacity', 'is_active', 'source_url',
  'verification_status', 'last_verified_at',
] as const;
export type HospitalField = (typeof HOSPITAL_FIELDS)[number];
export type HospitalInput = Partial<Record<HospitalField, string | number | null>>;

export const CATEGORIES = [
  'Medical College Hospital', 'District/General Hospital',
  'General Hospital (Non District Hospital)', 'Upazila Health Complex',
  'Specialized Hospital', 'Infectious Disease Hospital', '10-bed Hospital',
  '20-bed Hospital', '25-bed Hospital', '30-bed Hospital', '31-bed Hospital',
  '50-bed Hospital', 'Chest Disease Hospital', 'Dental College Hospital',
  'Leprosy Hospital', 'Postgraduate Institute & Hospital',
  'Special Purpose Hospital', 'Trauma Center', 'Specialized Health Center',
  'Hospital of Alternative Medicine', 'Other Hospital',
] as const;

export const VERIFICATION_STATUSES = ['verified', 'unverified', 'pending_review'] as const;

const MAX_LEN: Partial<Record<HospitalField, number>> = {
  name_en: 300, name_bn: 300, address: 600, source_url: 600,
  head_name: 200, head_designation: 200, official_email: 200,
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+0-9][0-9\s\-()]{4,24}$/;

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  value: Record<string, string | number | null>;
}

/** Validate + normalise a hospital payload. Unknown fields are dropped. */
export function validateHospital(input: unknown, opts: { partial?: boolean } = {}): ValidationResult {
  const errors: string[] = [];
  const value: Record<string, string | number | null> = {};
  if (!input || typeof input !== 'object') return { ok: false, errors: ['Body must be an object'], value };
  const obj = input as Record<string, unknown>;

  for (const field of HOSPITAL_FIELDS) {
    if (!(field in obj)) continue;
    let v = obj[field];
    if (v === '' || v === undefined) v = null;
    if (v !== null && typeof v === 'string') v = v.trim() || null;

    if (field === 'bed_capacity') {
      if (v !== null) {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 0 || n > 100000) errors.push('bed_capacity must be a non-negative integer');
        else value[field] = n;
      } else value[field] = null;
      continue;
    }
    if (field === 'is_active') {
      if (v === null) continue;
      const n = v === true || v === 1 || v === '1' || v === 'true' || v === 'active' ? 1
        : v === false || v === 0 || v === '0' || v === 'false' || v === 'inactive' ? 0 : NaN;
      if (Number.isNaN(n)) errors.push('is_active must be boolean/0/1');
      else value[field] = n;
      continue;
    }
    if (v !== null && typeof v !== 'string') { errors.push(`${field} must be a string`); continue; }
    const s = v as string | null;
    const max = MAX_LEN[field] ?? 200;
    if (s && s.length > max) errors.push(`${field} exceeds ${max} characters`);
    if (field === 'official_email' && s && !EMAIL_RE.test(s)) errors.push('official_email is not a valid email');
    if ((field === 'hospital_phone' || field === 'head_official_phone') && s && !PHONE_RE.test(s))
      errors.push(`${field} is not a valid phone number`);
    if (field === 'source_url' && s && !/^https?:\/\//i.test(s)) errors.push('source_url must start with http(s)://');
    if (field === 'verification_status' && s && !(VERIFICATION_STATUSES as readonly string[]).includes(s))
      errors.push(`verification_status must be one of ${VERIFICATION_STATUSES.join(', ')}`);
    if (field === 'last_verified_at' && s && Number.isNaN(Date.parse(s)))
      errors.push('last_verified_at must be a valid date');
    value[field] = s;
  }

  if (!opts.partial && !value.name_en) errors.push('name_en is required');
  if (opts.partial && 'name_en' in value && !value.name_en) errors.push('name_en cannot be empty');
  return { ok: errors.length === 0, errors, value };
}

export function validateEmail(email: unknown): email is string {
  return typeof email === 'string' && EMAIL_RE.test(email) && email.length <= 200;
}
export function validatePassword(pw: unknown): pw is string {
  return typeof pw === 'string' && pw.length >= 10 && pw.length <= 200;
}
