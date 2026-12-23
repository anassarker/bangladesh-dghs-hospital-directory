import { describe, it, expect } from 'vitest';
import { validateHospital, validateEmail, validatePassword } from '../worker/src/lib/validation';
import { hashPassword, verifyPassword, randomToken, sha256Hex, timingSafeEqual } from '../worker/src/lib/auth';
import { parseCsv, toCsv } from '../worker/src/lib/csv';
import { buildHospitalQuery } from '../worker/src/lib/query';
import { diffHospital, dedupeKey } from '../worker/src/lib/conflict';

describe('validation', () => {
  it('requires name_en and drops unknown fields', () => {
    expect(validateHospital({}).ok).toBe(false);
    const r = validateHospital({ name_en: ' X Hospital ', hacker: 'drop me', official_email: 'a@b.gov.bd' });
    expect(r.ok).toBe(true);
    expect(r.value.name_en).toBe('X Hospital');
    expect('hacker' in r.value).toBe(false);
  });
  it('rejects bad email, phone, beds, status, source_url', () => {
    const r = validateHospital({ name_en: 'X', official_email: 'nope', hospital_phone: 'abc!',
      bed_capacity: -5, verification_status: 'sure', source_url: 'ftp://x' });
    expect(r.ok).toBe(false);
    expect(r.errors.length).toBeGreaterThanOrEqual(5);
  });
  it('normalises is_active and empty strings to null', () => {
    const r = validateHospital({ name_en: 'X', is_active: 'inactive', name_bn: '  ' });
    expect(r.value.is_active).toBe(0);
    expect(r.value.name_bn).toBeNull();
  });
  it('partial update allows missing name_en but not empty', () => {
    expect(validateHospital({ district: 'Dhaka' }, { partial: true }).ok).toBe(true);
    expect(validateHospital({ name_en: '' }, { partial: true }).ok).toBe(false);
  });
  it('email/password validators', () => {
    expect(validateEmail('a@b.com')).toBe(true);
    expect(validateEmail('a@b')).toBe(false);
    expect(validatePassword('short')).toBe(false);
    expect(validatePassword('long-enough-password')).toBe(true);
  });
});

describe('auth hashing/session primitives', () => {
  it('hashes and verifies, rejects wrong password, salts differ', async () => {
    const h1 = await hashPassword('correct horse battery');
    const h2 = await hashPassword('correct horse battery');
    expect(h1).toMatch(/^pbkdf2\$100000\$/);
    expect(h1).not.toBe(h2);
    expect(await verifyPassword('correct horse battery', h1)).toBe(true);
    expect(await verifyPassword('wrong password', h1)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });
  it('tokens are random and hashable; csrf compare is exact', async () => {
    expect(randomToken()).not.toBe(randomToken());
    expect(await sha256Hex('abc')).toHaveLength(64);
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('csv parse/export', () => {
  it('parses quoted commas, newlines, BOM, Bangla', () => {
    const rows = parseCsv('\uFEFFname_en,name_bn,address\r\n"Test, Hospital","টেস্ট","Line1\nLine2"\r\nSecond,,Dhaka\r\n');
    expect(rows).toHaveLength(2);
    expect(rows[0].name_en).toBe('Test, Hospital');
    expect(rows[0].name_bn).toBe('টেস্ট');
    expect(rows[0].address).toBe('Line1\nLine2');
  });
  it('round-trips and neutralises formula injection', () => {
    const csv = toCsv([{ name_en: '=HYPERLINK("x")', district: 'Dhaka, North' }], ['name_en', 'district']);
    const rows = parseCsv(csv);
    expect(rows[0].name_en).toBe(`'=HYPERLINK("x")`);
    expect(rows[0].district).toBe('Dhaka, North');
    expect(parseCsv(toCsv([{ p: '+8802000000001' }], ['p']))[0].p).toBe('+8802000000001');
  });
});

describe('search/filter query building', () => {
  it('parameterizes search across all searchable fields', () => {
    const q = buildHospitalQuery({ q: "x%' OR 1=1 --", division: 'Dhaka', active: '1', page: 2, pageSize: 10 });
    expect(q.where).not.toContain('OR 1=1');
    expect(q.where).toContain('name_bn LIKE ?');
    expect(q.where).toContain('facility_code LIKE ?');
    expect(q.where).toContain('head_name LIKE ?');
    expect(q.where).toContain('official_email LIKE ?');
    expect(q.binds).toContain('Dhaka');
    expect(q.binds).toContain(1);
    expect(q.offset).toBe(10);
    expect(q.limit).toBe(10);
  });
  it('clamps pagination and rejects unknown sort', () => {
    const q = buildHospitalQuery({ page: -3, pageSize: 99999, sort: 'id; DROP TABLE hospitals' });
    expect(q.page).toBe(1);
    expect(q.pageSize).toBe(200);
    expect(q.orderBy).toBe('name_en ASC');
  });
  it('excludes archived by default', () => {
    expect(buildHospitalQuery({}).where).toContain('archived_at IS NULL');
    expect(buildHospitalQuery({ includeArchived: true }).where).toBe('');
  });
});

describe('import conflict detection', () => {
  const verified = { verification_status: 'verified', hospital_phone: '111', official_email: null, district: 'Dhaka' };
  it('proposes (never overwrites) differing verified fields', () => {
    const d = diffHospital(verified, { hospital_phone: '222' });
    expect(d.find((x) => x.field === 'hospital_phone')?.action).toBe('propose');
  });
  it('applies fills of empty fields and updates to unverified records', () => {
    expect(diffHospital(verified, { official_email: 'a@b.gov.bd' })[0].action).toBe('apply');
    const unverified = { ...verified, verification_status: 'unverified' };
    expect(diffHospital(unverified, { hospital_phone: '222' })[0].action).toBe('apply');
  });
  it('skips identical/empty incoming values and identity keys', () => {
    const d = diffHospital(verified, { district: 'Dhaka', facility_code: 'NEW', head_name: '' });
    expect(d.every((x) => x.action === 'skip')).toBe(true);
    expect(d.some((x) => x.field === 'facility_code')).toBe(false);
  });
  it('dedupe key prefers facility_code', () => {
    expect(dedupeKey({ facility_code: 'C1', dghs_facility_id: '9' })).toBe('code:C1');
    expect(dedupeKey({ dghs_facility_id: '9' })).toBe('id:9');
    expect(dedupeKey({})).toBeNull();
  });
});

import { isIncludedFacility, bedCapacityFromType, administrativeAddress } from '../worker/src/lib/inclusion';
describe('DGHS inclusion rule', () => {
  const base = { agency: 'DGHS', is_private: 0, active: 1, type: 'Upazila Health Complex' };
  it('includes DGHS non-private active hospital types', () => {
    expect(isIncludedFacility(base)).toBe(true);
    expect(isIncludedFacility({ ...base, type: 'Other Hospital' })).toBe(true);
    expect(isIncludedFacility({ ...base, type: '20-bed Hospital' })).toBe(true);
  });
  it('excludes private, non-DGHS, inactive and non-hospital types', () => {
    expect(isIncludedFacility({ ...base, is_private: 1 })).toBe(false);
    expect(isIncludedFacility({ ...base, agency: 'DGFP', type: 'MCWC' })).toBe(false);
    expect(isIncludedFacility({ ...base, active: 0 })).toBe(false);
    expect(isIncludedFacility({ ...base, type: 'Community Clinic' })).toBe(false);
    expect(isIncludedFacility({ ...base, type: 'Combined Military Hospital', agency: 'DGHS' })).toBe(false);
    expect(isIncludedFacility({ ...base, type: 'Private Hospital/Clinic' })).toBe(false);
  });
  it('derives beds only from type name; address is administrative only', () => {
    expect(bedCapacityFromType('31-bed Hospital')).toBe(31);
    expect(bedCapacityFromType('District/General Hospital')).toBeNull();
    expect(administrativeAddress({ upazila: 'Sadar', district: 'Dhaka', division: 'Dhaka' }))
      .toBe('Sadar, Dhaka (administrative location)');
    expect(administrativeAddress({})).toBeNull();
  });
});
