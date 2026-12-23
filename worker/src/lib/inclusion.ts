// DGHS hospital inclusion rule (user-approved 2026-12-23; registry chart
// counts that day, total registry 39,455). Pure + unit-tested; the Node
// importer script mirrors this list (scripts/fetch-hris-registry.mjs).
export const INCLUDED_FACILITY_TYPES = [
  'Medical College Hospital',            // 37
  'District/General Hospital',           // 60
  'General Hospital (Non District Hospital)', // 6
  'Upazila Health Complex',              // 434
  'Specialized Hospital',                // 15
  'Infectious Disease Hospital',         // 5
  '10-bed Hospital',                     // 15
  '20-bed Hospital',                     // 43
  '25-bed Hospital',                     // 1
  '30-bed Hospital',                     // 3
  '31-bed Hospital',                     // 8
  '50-bed Hospital',                     // 5
  'Chest Disease Hospital',              // 13
  'Dental College Hospital',             // 2
  'Leprosy Hospital',                    // 4
  'Postgraduate Institute & Hospital',   // 12
  'Special Purpose Hospital',            // 32
  'Trauma Center',                       // 14
  'Specialized Health Center',           // 4
  'Hospital of Alternative Medicine',    // 2
  'Other Hospital',                      // 33 total; only DGHS/non-private rows pass below
] as const;

// Explicitly excluded even if names look hospital-like: Community Clinic,
// UH&FWC, Union Health Center/Sub Center, Urban Dispensary/PHC, NGO types,
// Private Hospital/Clinic, Combined Military Hospital, Jail Hospital,
// City Corporation/Municipality Hospital (unless agency=DGHS — the agency
// check below handles that), MCWC (DGFP), offices/colleges without hospital.
export interface RegistryRow {
  agency?: string; is_private?: string | number | boolean;
  active?: string | number | boolean; type?: string;
  [k: string]: unknown;
}

const truthy = (v: unknown) =>
  v === 1 || v === true || /^(1|yes|true|y)$/i.test(String(v ?? '').trim());

export function isIncludedFacility(row: RegistryRow): boolean {
  const agency = String(row.agency ?? '').trim().toUpperCase();
  if (agency !== 'DGHS') return false;
  if (truthy(row.is_private)) return false;
  if (row.active !== undefined && !truthy(row.active)) return false;
  const type = String(row.type ?? '').trim();
  return (INCLUDED_FACILITY_TYPES as readonly string[]).includes(type);
}

/** Bed capacity only where the type name itself states it; otherwise null. */
export function bedCapacityFromType(type: string | null | undefined): number | null {
  const m = String(type ?? '').match(/^(\d+)-bed Hospital$/);
  return m ? Number(m[1]) : null;
}

/**
 * Administrative location built only from registry geography fields.
 * This is NOT a street address and must be labelled as such in the UI/data.
 */
export function administrativeAddress(parts: {
  union?: string; paurasava?: string; upazila?: string;
  district?: string; division?: string;
}): string | null {
  const vals = [parts.union, parts.paurasava, parts.upazila, parts.district, parts.division]
    .map((v) => String(v ?? '').trim()).filter(Boolean);
  const deduped = vals.filter((v, i) => vals.indexOf(v) === i);
  return deduped.length ? `${deduped.join(', ')} (administrative location)` : null;
}
