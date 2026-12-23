import { describe, it, expect } from 'vitest';
// @ts-expect-error plain JS module
import { parseAtAGlance, parseDetailed, mergeEnrichment } from '../scripts/enrich-profiles.mjs';

const GLANCE = `<html><body><ul>
<li>Organization Name Madhupur Upazila Health Complex Division Name Dhaka</li>
<li>Facility Email Address modhupur@uhfpo.dghs.gov.bd City Corporation Name Upazilas of Tangail</li>
<li>Facility Mobile Number 01710853397 Upazilla Name Madhupur</li>
<li>Facility Head Information MD. LUTFOR RAHMAN AZAD , Upazila Health &amp; Family Planning Officer (UH&amp;FPO) Union Name Urban Ward No-02</li>
<li>Last updated on 2026-12-22 12:33:43</li></ul></body></html>`;

const DETAILED = `<html><body><table>
<tr><td>Mailing Address</td><td>Village- Gopalnagar Bazer, Upazila- Faridpur, District- Pabna.</td>
<td>Land Phone Number 1</td><td>+0732564014</td></tr>
<tr><td>Mobile Phone Number 1</td><td>01701248677</td></tr>
<tr><td>Official Contact No</td><td>01701248677</td><td>Email Address 1</td><td>faridpur@uhfpo.dghs.gov.bd</td></tr>
<tr><td>Latest Bed Count (Paid)</td><td>3</td></tr>
<tr><td>Latest Bed Count</td><td>50</td><td>Latest Single Cabin Count</td><td></td></tr>
<tr><td>Approved Bed Number</td><td>50</td><td>Revenue Bed Number</td><td>50</td></tr>
</table></body></html>`;

describe('profile enrichment parser', () => {
  it('parses head, designation, mobile, email, updated date', () => {
    const g = parseAtAGlance(GLANCE);
    expect(g.head_name).toBe('MD. LUTFOR RAHMAN AZAD');
    expect(g.head_designation).toContain('UH&FPO');
    expect(g.facility_mobile).toBe('01710853397');
    expect(g.profile_email).toBe('modhupur@uhfpo.dghs.gov.bd');
    expect(g.profile_updated_at).toContain('2026-12-22');
  });
  it('parses address, phones and bed count (not paid-bed count)', () => {
    const d = parseDetailed(DETAILED);
    expect(d.mailing_address).toContain('Gopalnagar');
    expect(d.land_phone).toBe('+0732564014');
    expect(d.official_contact).toBe('01701248677');
    expect(d.latest_bed_count).toBe(50);
    expect(d.approved_bed_number).toBe(50);
  });
  it('merges without importing personal email', () => {
    const base = { dghs_facility_id: '624', name_en: 'Madhupur UHC', official_email: null,
      hospital_phone: null, address: 'Madhupur (administrative location)', bed_capacity: null };
    const m = mergeEnrichment(base, parseAtAGlance(GLANCE), parseDetailed(DETAILED));
    expect(m.head_name).toBe('MD. LUTFOR RAHMAN AZAD');
    expect(m.hospital_phone).toContain('01701248677');
    expect(m.bed_capacity).toBe(50);
    expect(m.last_verified_at).toBe('2026-12-22');
    expect(m.source_url).toContain('/facilities/624/profile');
    const personal = mergeEnrichment({ ...base, official_email: null },
      { profile_email: 'someone@gmail.com' }, null);
    expect(personal.official_email).toBeNull();
  });
});
