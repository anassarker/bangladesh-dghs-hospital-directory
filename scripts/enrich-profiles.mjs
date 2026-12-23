#!/usr/bin/env node
// Enrich HRIS hospital records from PUBLIC facility profile pages:
//   https://hrm.dghs.gov.bd/public/facility-registry/facilities/{id}/profile
//   https://hrm.dghs.gov.bd/public/facility-registry/facilities/{id}/profile?tab=detailed-information
// (The hris.mohfw.gov.bd mirror redirects profiles to login; hrm.dghs.gov.bd
// serves the same registry profiles publicly. No login/CAPTCHA bypass.)
//
// Adds, when present on the official profile: head name + designation,
// facility mobile (official contact), land phone, mailing address,
// latest/approved bed count, profile last-updated date (verification date).
// Personal emails are never imported; official_email only from registry /
// @*.dghs.gov.bd / @*.gov.bd addresses.
//
// Usage: node scripts/enrich-profiles.mjs [--in data/hris-hospitals.json]
//        [--out data/hospitals-enriched.json] [--delay-ms 800] [--limit N]
// Polite: sequential, identifiable UA, on-disk cache, resumable.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const profileUrl = (id) =>
  `https://hrm.dghs.gov.bd/public/facility-registry/facilities/${id}/profile`;
export const detailedUrl = (id) => `${profileUrl(id)}?tab=detailed-information`;

const decodeEntities = (s) => s
  .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

/** Strip HTML to text, keeping cell boundaries as ' | '. */
export function htmlToText(html) {
  return decodeEntities(
    html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<\/(td|th|li|tr|div|p|h\d)>/gi, ' | ')
      .replace(/<[^>]*>/g, ' '),
  ).replace(/\s+/g, ' ').trim();
}

const clean = (v) => {
  const s = String(v ?? '').replace(/^\|+\s*/, '').replace(/\s*\|+$/, '').trim();
  return s && !/^(n\/a|-|null|undefined)$/i.test(s) ? s : null;
};

/** Capture text after `label` up to the next known label or ' | '. */
function after(text, label, stopLabels) {
  const i = text.toLowerCase().indexOf(label.toLowerCase());
  if (i === -1) return null;
  let rest = text.slice(i + label.length);
  let end = rest.length;
  for (const s of stopLabels) {
    const j = rest.toLowerCase().indexOf(s.toLowerCase());
    if (j !== -1 && j < end) end = j;
  }
  const pipe = rest.indexOf(' | ');
  // Only use pipe as terminator if it comes before any stop label and the
  // segment before it is non-empty (labels often sit in their own cell).
  if (pipe !== -1 && pipe < end && rest.slice(0, pipe).trim()) end = pipe;
  return clean(rest.slice(0, end));
}

const phone = (v) => {
  if (!v) return null;
  const m = String(v).replace(/[^\d+]/g, '');
  return m.replace(/\D/g, '').length >= 6 ? m : null;
};
const intOrNull = (v) => {
  const m = String(v ?? '').match(/\d+/);
  return m ? Number(m[0]) : null;
};

export function parseAtAGlance(html) {
  const t = htmlToText(html);
  const headRaw = after(t, 'Facility Head Information',
    ['Union Name', 'Last updated', 'Facility Mobile', 'Facility Email']);
  let head_name = null, head_designation = null;
  if (headRaw) {
    const idx = headRaw.lastIndexOf(',');
    if (idx > 0) {
      head_name = clean(headRaw.slice(0, idx));
      head_designation = clean(headRaw.slice(idx + 1));
    } else head_name = headRaw;
  }
  return {
    head_name,
    head_designation,
    facility_mobile: phone(after(t, 'Facility Mobile Number',
      ['Upazilla Name', 'Upazila Name', 'Facility Head', 'Union Name'])),
    profile_email: clean(after(t, 'Facility Email Address',
      ['City Corporation', 'Facility Mobile', 'Facility Head'])),
    profile_updated_at: clean(after(t, 'Last updated on', ['|'])),
  };
}

export function parseDetailed(html) {
  const t = htmlToText(html);
  return {
    mailing_address: clean(after(t, 'Mailing Address',
      ['Land Phone Number 1', 'Fax Number 1', 'Mobile Phone Number'])),
    land_phone: phone(after(t, 'Land Phone Number 1',
      ['Fax Number 1', 'Land Phone Number 2', 'Mobile Phone Number'])),
    official_contact: phone(after(t, 'Official Contact No',
      ['Email Address 1', 'Mobile Phone Number 2', 'Facebook'])),
    latest_bed_count: intOrNull(after(t, 'Latest Bed Count |',
      ['Latest Single Cabin', 'Latest Bed Count (Male)', 'Source of Electricity']))
      ?? intOrNull(after(t, 'Latest Bed Count',
        ['Latest Single Cabin', 'Latest Bed Count (Male)', '(Paid)', '(Free)'])),
    approved_bed_number: intOrNull(after(t, 'Approved Bed Number',
      ['Revenue Bed Number', 'Development Bed Number'])),
    head_provider: clean(after(t, 'Facility Head Provider',
      ['Facility Type', 'Facility Head Post', 'Physical Structure'])),
    head_post: clean(after(t, 'Facility Head Post',
      ['Physical Structure', 'Latest Bed Count'])),
  };
}

const OFFICIAL_EMAIL = /@([a-z0-9-]+\.)*(dghs\.gov\.bd|gov\.bd)$/i;

export function mergeEnrichment(hospital, glance, detailed) {
  const h = { ...hospital };
  if (glance?.head_name) h.head_name = glance.head_name;
  if (glance?.head_designation) h.head_designation = glance.head_designation;
  if (!h.head_name && detailed?.head_provider) h.head_name = detailed.head_provider;
  if (!h.head_designation && detailed?.head_post) h.head_designation = detailed.head_post;
  // Facility mobile / official contact = hospital's official contact number.
  const officialPhone = detailed?.official_contact || glance?.facility_mobile || null;
  if (officialPhone) h.hospital_phone = officialPhone;
  if (detailed?.land_phone && detailed.land_phone !== h.hospital_phone) {
    h.hospital_phone = h.hospital_phone
      ? `${h.hospital_phone} / ${detailed.land_phone}` : detailed.land_phone;
  }
  if (detailed?.mailing_address) h.address = detailed.mailing_address;
  const beds = detailed?.latest_bed_count ?? detailed?.approved_bed_number ?? null;
  if (beds && beds > 0) h.bed_capacity = beds;
  if (!h.official_email && glance?.profile_email
      && OFFICIAL_EMAIL.test(glance.profile_email)) {
    h.official_email = glance.profile_email;
  }
  if (glance?.profile_updated_at) {
    const d = glance.profile_updated_at.match(/\d{4}-\d{2}-\d{2}/);
    if (d) h.last_verified_at = d[0];
  }
  h.source_url = profileUrl(h.dghs_facility_id);
  h.verification_status = 'unverified'; // admin verifies; profile date recorded
  return h;
}

async function fetchCached(url, cacheFile, delayMs) {
  if (existsSync(cacheFile)) return readFileSync(cacheFile, 'utf8');
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Bangladesh-DGHS-Hospital-Directory/1.0 (public registry importer; contact: site admin)' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const html = await res.text();
  writeFileSync(cacheFile, html);
  if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
  return html;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : def;
  };
  const inFile = opt('in', 'data/hris-hospitals.json');
  const outFile = opt('out', 'data/hospitals-enriched.json');
  const delayMs = Number(opt('delay-ms', '800'));
  const limit = Number(opt('limit', '0'));
  const cacheDir = opt('cache-dir', 'data/cache/profiles');
  mkdirSync(cacheDir, { recursive: true });

  const hospitals = JSON.parse(readFileSync(inFile, 'utf8'));
  const list = limit > 0 ? hospitals.slice(0, limit) : hospitals;
  const out = [];
  const stats = { total: list.length, enriched: 0, failed: 0, with_head: 0,
    with_phone: 0, with_address: 0, with_beds: 0, with_email: 0 };
  for (const [i, h] of list.entries()) {
    try {
      const glanceHtml = await fetchCached(profileUrl(h.dghs_facility_id),
        join(cacheDir, `${h.dghs_facility_id}-glance.html`), delayMs);
      const detailedHtml = await fetchCached(detailedUrl(h.dghs_facility_id),
        join(cacheDir, `${h.dghs_facility_id}-detailed.html`), delayMs);
      const merged = mergeEnrichment(h, parseAtAGlance(glanceHtml), parseDetailed(detailedHtml));
      out.push(merged);
      stats.enriched++;
      if (merged.head_name) stats.with_head++;
      if (merged.hospital_phone) stats.with_phone++;
      if (merged.address && !/administrative location/.test(merged.address)) stats.with_address++;
      if (merged.bed_capacity) stats.with_beds++;
      if (merged.official_email) stats.with_email++;
    } catch (e) {
      console.error(`[enrich] ${h.dghs_facility_id} ${h.name_en}: ${e.message}`);
      out.push(h);
      stats.failed++;
    }
    if ((i + 1) % 50 === 0) console.log(`[enrich] ${i + 1}/${list.length}`);
    writeFileSync(outFile, JSON.stringify(out, null, 2)); // resumable progress
  }
  writeFileSync('data/enrichment-report.json', JSON.stringify(
    { generated_at: new Date().toISOString(), ...stats }, null, 2));
  console.log(JSON.stringify(stats, null, 2));
  console.log(`Wrote ${out.length} hospitals to ${outFile}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
