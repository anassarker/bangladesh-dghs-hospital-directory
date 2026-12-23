#!/usr/bin/env node
// Polite importer for the PUBLIC MOHFW HRIS facility-registry report.
//
// Source (public, no login; detail profiles require login and are NOT accessed):
//   https://hris.mohfw.gov.bd/public/facility-registry/reports/organization-list
//     ?submit=Run&is_active=1&columns_csv=...&alias_columns_csv=...&page=N
//   50 rows/page. Columns: ID, Name, Name (Bangla), Code, Email, Agency, Type,
//   Division, District, City Corporation, Upazila, Paurasava, Union, Private.
//   The registry has NO phone and NO street address — those stay empty/null.
//
// Politeness: identifiable User-Agent, sequential requests with a delay
// (default 1500 ms), on-disk page cache, resumable (cached pages are reused
// unless --refresh), stops on HTTP errors. Never bypasses CAPTCHA/login.
//
// Inclusion rule (user-approved 2026-12-23): Agency=DGHS AND is_private=0 AND
// Active=Yes AND type in INCLUDED_TYPES below (~700 records). Everything else
// (Community Clinic, UH&FWC, private/NGO/military/jail/city-corporation,
// MCWC, offices/colleges without hospital, ...) is excluded per-row.
//
// Usage:
//   node scripts/fetch-hris-registry.mjs [--max-pages N] [--start-page N]
//        [--delay-ms 1500] [--refresh] [--offline]
//        [--out-dir data] [--cache-dir data/cache/hris]
// Outputs: <out-dir>/hris-hospitals.csv, .json, hris-quality-report.json
// Then: node scripts/import-hospitals.mjs data/hris-hospitals.csv
//   or Admin dashboard -> Import (conflict-reviewed).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const INCLUDED_TYPES = [
  'Medical College Hospital', 'District/General Hospital',
  'General Hospital (Non District Hospital)', 'Upazila Health Complex',
  'Specialized Hospital', 'Infectious Disease Hospital', '10-bed Hospital',
  '20-bed Hospital', '25-bed Hospital', '30-bed Hospital', '31-bed Hospital',
  '50-bed Hospital', 'Chest Disease Hospital', 'Dental College Hospital',
  'Leprosy Hospital', 'Postgraduate Institute & Hospital',
  'Special Purpose Hospital', 'Trauma Center', 'Specialized Health Center',
  'Hospital of Alternative Medicine', 'Other Hospital',
];
export const REGISTRY_URL = 'https://hris.mohfw.gov.bd/public/facility-registry';
const REPORT_BASE = 'https://hris.mohfw.gov.bd/public/facility-registry/reports/organization-list'
  + '?submit=Run&is_active=1'
  + '&columns_csv=id,name,name_bn,code,email_1,facility_agency_name,facility_type_name,division_name,district_name,city_corporation_name,upazila_name,paurasava_name,union_name,is_private'
  + '&alias_columns_csv=Id,Name,Name+Bangla,Code,Email,Agency,Type,Division,District,City+Corporation,Upazila,Paurasava,Union,Private';
export const pageUrl = (page) => `${REPORT_BASE}&page=${page}`;

const truthy = (v) => v === 1 || v === true || /^(1|yes|true|y)$/i.test(String(v ?? '').trim());
export function isIncluded(row) {
  return String(row.Agency ?? '').trim().toUpperCase() === 'DGHS'
    && !truthy(row.Private)
    && INCLUDED_TYPES.includes(String(row.Type ?? '').trim());
}
export function bedCapacityFromType(type) {
  const m = String(type ?? '').match(/^(\d+)-bed Hospital$/);
  return m ? Number(m[1]) : null; // only where the type name states it
}
export function administrativeAddress(r) {
  const vals = [r.Union, r.Paurasava, r.Upazila, r.District, r.Division]
    .map((v) => String(v ?? '').trim()).filter(Boolean);
  const deduped = vals.filter((v, i) => vals.indexOf(v) === i);
  // Administrative location only — never a fabricated street address.
  return deduped.length ? `${deduped.join(', ')} (administrative location)` : null;
}

const decodeEntities = (s) => s
  .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const cellText = (html) => decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Parse the report HTML table into row objects keyed by header text. */
export function parseReportHtml(html) {
  const tableRows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
  const parsed = tableRows.map((tr) =>
    [...tr.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => cellText(m[1])));
  const headerIdx = parsed.findIndex((cells) =>
    cells.some((c) => /^id$/i.test(c)) && cells.some((c) => /agency/i.test(c)));
  if (headerIdx === -1) return [];
  const headers = parsed[headerIdx];
  return parsed.slice(headerIdx + 1)
    .filter((cells) => cells.length >= headers.length - 1 && cells.some(Boolean))
    .map((cells) => Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ''])));
}

export function toHospital(row) {
  const email = String(row.Email ?? '').trim();
  return {
    dghs_facility_id: String(row.Id ?? '').trim() || null,
    facility_code: String(row.Code ?? '').trim() || null,
    name_en: String(row.Name ?? '').trim(),
    name_bn: String(row['Name Bangla'] ?? '').trim() || null,
    head_name: null, head_designation: null,
    head_official_phone: null, hospital_phone: null, // not in registry
    official_email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
    division: String(row.Division ?? '').trim() || null,
    district: String(row.District ?? '').trim() || null,
    upazila: String(row.Upazila ?? '').trim() || null,
    address: administrativeAddress(row),
    category: String(row.Type ?? '').trim(),
    bed_capacity: bedCapacityFromType(row.Type),
    is_active: 1, // endpoint queried with is_active=1
    source_url: REGISTRY_URL,
    verification_status: 'unverified',
    last_verified_at: null,
  };
}

const FIELDS = ['dghs_facility_id', 'facility_code', 'name_en', 'name_bn', 'head_name',
  'head_designation', 'head_official_phone', 'hospital_phone', 'official_email',
  'division', 'district', 'upazila', 'address', 'category', 'bed_capacity',
  'is_active', 'source_url', 'verification_status', 'last_verified_at'];
const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : def;
  };
  const maxPages = Number(opt('max-pages', '10000'));
  const startPage = Number(opt('start-page', '1'));
  const delayMs = Number(opt('delay-ms', '1500'));
  const refresh = args.includes('--refresh');
  const offline = args.includes('--offline');
  const outDir = opt('out-dir', 'data');
  const cacheDir = opt('cache-dir', join(outDir, 'cache', 'hris'));
  mkdirSync(cacheDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });

  const hospitals = [];
  const seen = new Set();
  const report = { generated_at: new Date().toISOString(), source: REGISTRY_URL,
    pages_read: 0, rows_seen: 0, included: 0, excluded: 0, duplicates: 0,
    by_category: {}, missing: Object.fromEntries(FIELDS.map((f) => [f, 0])) };

  for (let page = startPage; page < startPage + maxPages; page++) {
    const cacheFile = join(cacheDir, `page-${page}.html`);
    let html;
    if (existsSync(cacheFile) && !refresh) {
      html = readFileSync(cacheFile, 'utf8');
    } else if (offline) {
      console.log(`[hris] page ${page}: not cached and --offline set; stopping.`);
      break;
    } else {
      const res = await fetch(pageUrl(page), {
        headers: { 'User-Agent': 'Bangladesh-DGHS-Hospital-Directory/1.0 (public registry importer; contact: site admin)' },
      });
      if (!res.ok) { console.error(`[hris] page ${page}: HTTP ${res.status}; stopping (resume later).`); break; }
      html = await res.text();
      writeFileSync(cacheFile, html);
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    }
    const rows = parseReportHtml(html);
    report.pages_read++;
    console.log(`[hris] page ${page}: ${rows.length} rows`);
    if (rows.length === 0) break;
    for (const row of rows) {
      report.rows_seen++;
      if (!isIncluded(row)) { report.excluded++; continue; }
      const h = toHospital(row);
      const key = h.facility_code ? `code:${h.facility_code}` : `id:${h.dghs_facility_id}`;
      if (seen.has(key)) { report.duplicates++; continue; }
      seen.add(key);
      hospitals.push(h);
      report.included++;
      report.by_category[h.category] = (report.by_category[h.category] ?? 0) + 1;
      for (const f of FIELDS) if (h[f] === null || h[f] === '') report.missing[f]++;
    }
    if (rows.length < 50) break; // last page
  }

  writeFileSync(join(outDir, 'hris-hospitals.json'), JSON.stringify(hospitals, null, 2));
  writeFileSync(join(outDir, 'hris-hospitals.csv'),
    '\uFEFF' + FIELDS.join(',') + '\r\n'
    + hospitals.map((h) => FIELDS.map((f) => csvCell(h[f])).join(',')).join('\r\n') + '\r\n');
  writeFileSync(join(outDir, 'hris-quality-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  console.log(`Wrote ${hospitals.length} included hospitals to ${outDir}/hris-hospitals.{csv,json}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
