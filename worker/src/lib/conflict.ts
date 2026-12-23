// Import/sync conflict detection (pure, unit-tested).
// Rule: NEVER silently overwrite a verified record's non-empty field with a
// different incoming value — that becomes a proposed_change for admin review.
// Filling an empty field, or updating an unverified record, applies directly
// (and is still recorded in change_history by the caller).
import { HOSPITAL_FIELDS } from './validation';

export interface FieldDecision {
  field: string;
  action: 'apply' | 'propose' | 'skip';
  current: string | null;
  proposed: string | null;
}

const norm = (v: unknown): string | null =>
  v === null || v === undefined || v === '' ? null : String(v).trim() || null;

export function diffHospital(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
): FieldDecision[] {
  const verified = existing.verification_status === 'verified';
  const decisions: FieldDecision[] = [];
  for (const field of HOSPITAL_FIELDS) {
    if (!(field in incoming)) continue;
    if (field === 'facility_code' || field === 'dghs_facility_id') continue; // identity keys
    const current = norm(existing[field]);
    const proposed = norm(incoming[field]);
    if (proposed === null || proposed === current) {
      decisions.push({ field, action: 'skip', current, proposed });
    } else if (verified && current !== null) {
      decisions.push({ field, action: 'propose', current, proposed });
    } else {
      decisions.push({ field, action: 'apply', current, proposed });
    }
  }
  return decisions;
}

/** Dedupe key: facility_code first, then DGHS facility id. */
export function dedupeKey(row: Record<string, unknown>): string | null {
  const code = norm(row.facility_code);
  if (code) return `code:${code}`;
  const id = norm(row.dghs_facility_id);
  if (id) return `id:${id}`;
  return null;
}
