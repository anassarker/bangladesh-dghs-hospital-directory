// Bangladesh DGHS Hospital Directory — Cloudflare Worker API + scheduled sync.
// Public API is read-only. Admin mutations require a session cookie + CSRF
// token + role check. All SQL is parameterized.
import { hashPassword, verifyPassword, randomToken, sha256Hex, timingSafeEqual } from './lib/auth';
import { validateHospital, validateEmail, validatePassword, HOSPITAL_FIELDS } from './lib/validation';
import { buildHospitalQuery } from './lib/query';
import { parseCsv, toCsv } from './lib/csv';
import { diffHospital, dedupeKey } from './lib/conflict';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  DGHS_FACILITY_REGISTRY_URL?: string;
  DGHS_FACILITY_HEAD_URL?: string;
  DGHS_CLASSIFICATION_URL?: string;
  DGHS_SYNC_FEED_URL?: string;
  COOKIE_SECURE?: string;
}

type Role = 'admin' | 'editor' | 'viewer';
interface SessionUser { id: number; email: string; role: Role; csrf: string }

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const err = (message: string, status = 400, extra: Record<string, unknown> = {}) =>
  json({ error: message, ...extra }, status);

// --- Basic per-isolate rate limiting (defence in depth; use Cloudflare
// Rate Limiting rules / WAF in production for distributed enforcement). ---
const buckets = new Map<string, { count: number; reset: number }>();
function rateLimited(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) { buckets.set(key, { count: 1, reset: now + windowMs }); return false; }
  b.count++;
  return b.count > limit;
}

async function audit(env: Env, actor: string, action: string, entity = '', entityId = '', details = '', ip = '') {
  try {
    await env.DB.prepare(
      'INSERT INTO audit_logs (actor, action, entity, entity_id, details, ip) VALUES (?,?,?,?,?,?)')
      .bind(actor, action, entity, entityId, details.slice(0, 1000), ip).run();
  } catch { /* audit must never break the request */ }
}

function cookieValue(req: Request, name: string): string | null {
  const header = req.headers.get('Cookie') ?? '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

async function getSessionUser(req: Request, env: Env): Promise<SessionUser | null> {
  const token = cookieValue(req, 'session');
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.role, s.csrf_token AS csrf FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND u.is_active = 1`)
    .bind(tokenHash).first<{ id: number; email: string; role: Role; csrf: string }>();
  return row ?? null;
}

/** Returns an error Response, or null when the request is authorised. */
function requireRole(user: SessionUser | null, req: Request, roles: Role[], mutation = true): Response | null {
  if (!user) return err('Authentication required', 401);
  if (!roles.includes(user.role)) return err('Insufficient role', 403);
  if (mutation) {
    const csrf = req.headers.get('X-CSRF-Token') ?? '';
    if (!timingSafeEqual(csrf, user.csrf)) return err('Invalid CSRF token', 403);
  }
  return null;
}

const PUBLIC_COLS = `id, dghs_facility_id, facility_code, name_en, name_bn, head_name,
  head_designation, head_official_phone, hospital_phone, official_email, division,
  district, upazila, address, category, bed_capacity, is_active, source_url,
  verification_status, last_verified_at, created_at, updated_at`;

async function recordChanges(env: Env, hospitalId: number, before: Record<string, unknown>,
  after: Record<string, unknown>, actor: string, source: string) {
  const stmts: D1PreparedStatement[] = [];
  for (const field of HOSPITAL_FIELDS) {
    if (!(field in after)) continue;
    const oldV = before[field] == null ? null : String(before[field]);
    const newV = after[field] == null ? null : String(after[field]);
    if (oldV !== newV) {
      stmts.push(env.DB.prepare(
        'INSERT INTO change_history (hospital_id, field, old_value, new_value, changed_by, source) VALUES (?,?,?,?,?,?)')
        .bind(hospitalId, field, oldV, newV, actor, source));
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
}

async function importRows(env: Env, rows: Record<string, unknown>[], actor: string,
  filename: string, sourceLabel: string) {
  const result = { total: rows.length, inserted: 0, updated: 0, conflicts: 0, skipped: 0, errors: [] as string[] };
  const seen = new Set<string>();
  for (let i = 0; i < rows.length; i++) {
    const { ok, errors, value } = validateHospital(rows[i]);
    if (!ok) { result.skipped++; result.errors.push(`Row ${i + 2}: ${errors.join('; ')}`); continue; }
    const key = dedupeKey(value);
    if (key && seen.has(key)) { result.skipped++; result.errors.push(`Row ${i + 2}: duplicate ${key} in file`); continue; }
    if (key) seen.add(key);

    let existing: Record<string, unknown> | null = null;
    if (value.facility_code) {
      existing = await env.DB.prepare('SELECT * FROM hospitals WHERE facility_code = ?')
        .bind(value.facility_code).first();
    }
    if (!existing && value.dghs_facility_id) {
      existing = await env.DB.prepare('SELECT * FROM hospitals WHERE dghs_facility_id = ?')
        .bind(value.dghs_facility_id).first();
    }

    if (!existing) {
      const cols = Object.keys(value);
      try {
        await env.DB.prepare(
          `INSERT INTO hospitals (${cols.join(',')}, updated_by) VALUES (${cols.map(() => '?').join(',')}, ?)`)
          .bind(...cols.map((c) => value[c]), actor).run();
        result.inserted++;
      } catch (e) { result.skipped++; result.errors.push(`Row ${i + 2}: ${(e as Error).message}`); }
      continue;
    }

    const decisions = diffHospital(existing, value);
    const apply = decisions.filter((d) => d.action === 'apply');
    const propose = decisions.filter((d) => d.action === 'propose');
    if (apply.length) {
      const sets = apply.map((d) => `${d.field} = ?`).join(', ');
      const vals = apply.map((d) => d.field === 'bed_capacity' || d.field === 'is_active'
        ? Number(d.proposed) : d.proposed);
      await env.DB.prepare(
        `UPDATE hospitals SET ${sets}, updated_at = datetime('now'), updated_by = ? WHERE id = ?`)
        .bind(...vals, actor, existing.id).run();
      await recordChanges(env, existing.id as number, existing,
        Object.fromEntries(apply.map((d) => [d.field, d.proposed])), actor, sourceLabel);
      result.updated++;
    }
    for (const d of propose) {
      const dup = await env.DB.prepare(
        `SELECT id FROM proposed_changes WHERE hospital_id = ? AND field = ?
         AND proposed_value IS ? AND status = 'pending'`)
        .bind(existing.id, d.field, d.proposed).first();
      if (!dup) {
        await env.DB.prepare(
          `INSERT INTO proposed_changes (hospital_id, facility_code, field, current_value, proposed_value, source)
           VALUES (?,?,?,?,?,?)`)
          .bind(existing.id, existing.facility_code ?? null, d.field, d.current, d.proposed, sourceLabel).run();
        result.conflicts++;
      }
    }
    if (!apply.length && !propose.length) result.skipped++;
  }
  await env.DB.prepare(
    `INSERT INTO import_batches (filename, source, total_rows, inserted, updated, conflicts, skipped, errors, imported_by)
     VALUES (?,?,?,?,?,?,?,?,?)`)
    .bind(filename, sourceLabel, result.total, result.inserted, result.updated,
      result.conflicts, result.skipped, JSON.stringify(result.errors.slice(0, 100)), actor).run();
  return result;
}

async function handleApi(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = req.method;
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (rateLimited(`api:${ip}`, method === 'GET' ? 300 : 60)) return err('Too many requests', 429);

  // ---------- Public read-only ----------
  if (method === 'GET' && path === '/api/hospitals') {
    const p = url.searchParams;
    const q = buildHospitalQuery({
      q: p.get('q') ?? undefined, division: p.get('division') ?? undefined,
      district: p.get('district') ?? undefined, upazila: p.get('upazila') ?? undefined,
      category: p.get('category') ?? undefined, active: p.get('active') ?? undefined,
      page: Number(p.get('page') ?? 1), pageSize: Number(p.get('pageSize') ?? 25),
      sort: p.get('sort') ?? undefined,
    });
    const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM hospitals ${q.where}`)
      .bind(...q.binds).first<{ n: number }>();
    const rows = await env.DB.prepare(
      `SELECT ${PUBLIC_COLS} FROM hospitals ${q.where} ORDER BY ${q.orderBy} LIMIT ? OFFSET ?`)
      .bind(...q.binds, q.limit, q.offset).all();
    return json({ data: rows.results, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize });
  }

  const detailMatch = path.match(/^\/api\/hospitals\/([^/]+)$/);
  if (method === 'GET' && detailMatch) {
    const key = decodeURIComponent(detailMatch[1]);
    const row = /^\d+$/.test(key)
      ? await env.DB.prepare(`SELECT ${PUBLIC_COLS} FROM hospitals WHERE id = ? AND archived_at IS NULL`).bind(Number(key)).first()
      : await env.DB.prepare(`SELECT ${PUBLIC_COLS} FROM hospitals WHERE facility_code = ? AND archived_at IS NULL`).bind(key).first();
    return row ? json({ data: row }) : err('Hospital not found', 404);
  }

  if (method === 'GET' && path === '/api/stats') {
    const group = async (col: string) => (await env.DB.prepare(
      `SELECT COALESCE(NULLIF(${col}, ''), 'Not Available') AS label, COUNT(*) AS n
       FROM hospitals WHERE archived_at IS NULL GROUP BY label ORDER BY n DESC`).all()).results;
    const totals = await env.DB.prepare(
      `SELECT COUNT(*) AS total,
        SUM(is_active) AS active,
        SUM(CASE WHEN verification_status = 'verified' THEN 1 ELSE 0 END) AS verified,
        SUM(CASE WHEN hospital_phone IS NULL AND head_official_phone IS NULL THEN 1 ELSE 0 END) AS missing_phone,
        SUM(CASE WHEN official_email IS NULL THEN 1 ELSE 0 END) AS missing_email,
        SUM(CASE WHEN head_name IS NULL THEN 1 ELSE 0 END) AS missing_head,
        SUM(CASE WHEN name_bn IS NULL THEN 1 ELSE 0 END) AS missing_name_bn,
        SUM(CASE WHEN bed_capacity IS NULL THEN 1 ELSE 0 END) AS missing_beds,
        SUM(CASE WHEN facility_code IS NULL THEN 1 ELSE 0 END) AS missing_code
       FROM hospitals WHERE archived_at IS NULL`).first();
    const beds = (await env.DB.prepare(
      `SELECT CASE WHEN bed_capacity IS NULL THEN 'Not Available'
                   WHEN bed_capacity < 50 THEN 'Under 50'
                   WHEN bed_capacity < 100 THEN '50-99'
                   WHEN bed_capacity < 250 THEN '100-249'
                   WHEN bed_capacity < 500 THEN '250-499'
                   ELSE '500+' END AS label, COUNT(*) AS n
       FROM hospitals WHERE archived_at IS NULL GROUP BY label`).all()).results;
    const recent = (await env.DB.prepare(
      `SELECT ${PUBLIC_COLS} FROM hospitals WHERE archived_at IS NULL
       ORDER BY updated_at DESC LIMIT 10`).all()).results;
    return json({ totals, byDivision: await group('division'), byDistrict: await group('district'),
      byCategory: await group('category'), byBedCapacity: beds, recentlyUpdated: recent });
  }

  if (method === 'GET' && path === '/api/meta/filters') {
    const distinct = async (col: string) => (await env.DB.prepare(
      `SELECT DISTINCT ${col} AS v FROM hospitals
       WHERE archived_at IS NULL AND ${col} IS NOT NULL AND ${col} != '' ORDER BY v`).all())
      .results.map((r) => (r as { v: string }).v);
    return json({ divisions: await distinct('division'), districts: await distinct('district'),
      upazilas: await distinct('upazila'), categories: await distinct('category') });
  }

  // Division -> District -> Upazila hierarchy with hospital counts, for
  // browsing hospitals by administrative area.
  if (method === 'GET' && path === '/api/meta/hierarchy') {
    const rows = (await env.DB.prepare(
      `SELECT division, district, upazila, COUNT(*) AS n FROM hospitals
       WHERE archived_at IS NULL AND is_active = 1
       GROUP BY division, district, upazila
       ORDER BY division, district, upazila`).all()).results as
      { division: string; district: string; upazila: string | null; n: number }[];
    type Up = { name: string; count: number };
    type Dist = { name: string; count: number; upazilas: Up[] };
    type Div = { name: string; count: number; districts: Dist[] };
    const divisions: Div[] = [];
    for (const r of rows) {
      let div = divisions.find((d) => d.name === r.division);
      if (!div) { div = { name: r.division, count: 0, districts: [] }; divisions.push(div); }
      let dist = div.districts.find((d) => d.name === r.district);
      if (!dist) { dist = { name: r.district, count: 0, upazilas: [] }; div.districts.push(dist); }
      dist.upazilas.push({ name: r.upazila ?? 'Not Available', count: r.n });
      dist.count += r.n; div.count += r.n;
    }
    return json({ divisions });
  }

  // ---------- Auth ----------
  if (method === 'POST' && path === '/api/auth/login') {
    if (rateLimited(`login:${ip}`, 10, 5 * 60_000)) return err('Too many login attempts', 429);
    const body = await req.json().catch(() => null) as { email?: string; password?: string } | null;
    if (!body || !validateEmail(body.email) || typeof body.password !== 'string')
      return err('Email and password required', 400);
    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ? AND is_active = 1')
      .bind(body.email.toLowerCase()).first<{ id: number; email: string; role: Role; password_hash: string }>();
    // Verify against a dummy hash when user is missing to reduce timing leaks.
    const ok = await verifyPassword(body.password,
      user?.password_hash ?? 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
    if (!user || !ok) { await audit(env, body.email, 'login_failed', 'user', '', '', ip); return err('Invalid credentials', 401); }
    const token = randomToken();
    const csrf = randomToken();
    await env.DB.prepare(
      `INSERT INTO sessions (user_id, token_hash, csrf_token, expires_at)
       VALUES (?, ?, ?, datetime('now', '+7 days'))`)
      .bind(user.id, await sha256Hex(token), csrf).run();
    await audit(env, user.email, 'login', 'user', String(user.id), '', ip);
    const secure = env.COOKIE_SECURE === 'false' ? '' : ' Secure;';
    return json({ user: { email: user.email, role: user.role }, csrfToken: csrf }, 200, {
      'Set-Cookie': `session=${encodeURIComponent(token)}; HttpOnly;${secure} SameSite=Lax; Path=/; Max-Age=${7 * 24 * 3600}`,
    });
  }

  const user = await getSessionUser(req, env);

  if (method === 'GET' && path === '/api/auth/me') {
    return user ? json({ user: { email: user.email, role: user.role }, csrfToken: user.csrf })
      : err('Not authenticated', 401);
  }
  if (method === 'POST' && path === '/api/auth/logout') {
    const denied = requireRole(user, req, ['admin', 'editor', 'viewer']);
    if (denied) return denied;
    const token = cookieValue(req, 'session');
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(await sha256Hex(token)).run();
    const secure = env.COOKIE_SECURE === 'false' ? '' : ' Secure;';
    return json({ ok: true }, 200, {
      'Set-Cookie': `session=; HttpOnly;${secure} SameSite=Lax; Path=/; Max-Age=0` });
  }

  // ---------- Admin ----------
  if (path.startsWith('/api/admin/')) {
    const isMutation = method !== 'GET';
    const denied = requireRole(user, req, isMutation ? ['admin', 'editor'] : ['admin', 'editor', 'viewer'], isMutation);
    if (denied) return denied;
    const actor = user!.email;

    if (method === 'GET' && path === '/api/admin/hospitals') {
      const p = url.searchParams;
      const view = p.get('view'); // missing | unverified | recent | archived | all
      let extra = '';
      if (view === 'missing') extra = `AND (hospital_phone IS NULL AND head_official_phone IS NULL
        OR official_email IS NULL OR head_name IS NULL OR name_bn IS NULL OR facility_code IS NULL)`;
      if (view === 'unverified') extra = `AND verification_status != 'verified'`;
      const q = buildHospitalQuery({
        q: p.get('q') ?? undefined, division: p.get('division') ?? undefined,
        district: p.get('district') ?? undefined, category: p.get('category') ?? undefined,
        page: Number(p.get('page') ?? 1), pageSize: Number(p.get('pageSize') ?? 25),
        sort: view === 'recent' ? 'updated' : undefined, includeArchived: view === 'archived',
      });
      const where = q.where ? `${q.where} ${extra}` : (extra ? `WHERE ${extra.replace(/^AND /, '')}` : '');
      const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM hospitals ${where}`)
        .bind(...q.binds).first<{ n: number }>();
      const rows = await env.DB.prepare(
        `SELECT *, (hospital_phone IS NULL AND head_official_phone IS NULL) AS missing_phone
         FROM hospitals ${where} ORDER BY ${q.orderBy} LIMIT ? OFFSET ?`)
        .bind(...q.binds, q.limit, q.offset).all();
      return json({ data: rows.results, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize });
    }

    if (method === 'POST' && path === '/api/admin/hospitals') {
      const body = await req.json().catch(() => null);
      const { ok, errors, value } = validateHospital(body);
      if (!ok) return err('Validation failed', 422, { errors });
      const cols = Object.keys(value);
      try {
        const res = await env.DB.prepare(
          `INSERT INTO hospitals (${cols.join(',')}, updated_by) VALUES (${cols.map(() => '?').join(',')}, ?)`)
          .bind(...cols.map((c) => value[c]), actor).run();
        await audit(env, actor, 'hospital_create', 'hospital', String(res.meta.last_row_id), String(value.name_en), ip);
        return json({ id: res.meta.last_row_id }, 201);
      } catch (e) { return err(`Create failed: ${(e as Error).message}`, 409); }
    }

    const adminId = path.match(/^\/api\/admin\/hospitals\/(\d+)$/);
    if (adminId && method === 'PUT') {
      const id = Number(adminId[1]);
      const before = await env.DB.prepare('SELECT * FROM hospitals WHERE id = ?').bind(id)
        .first<Record<string, unknown>>();
      if (!before) return err('Hospital not found', 404);
      const body = await req.json().catch(() => null);
      const { ok, errors, value } = validateHospital(body, { partial: true });
      if (!ok) return err('Validation failed', 422, { errors });
      const cols = Object.keys(value);
      if (!cols.length) return err('No fields to update', 400);
      try {
        await env.DB.prepare(
          `UPDATE hospitals SET ${cols.map((c) => `${c} = ?`).join(', ')},
           updated_at = datetime('now'), updated_by = ? WHERE id = ?`)
          .bind(...cols.map((c) => value[c]), actor, id).run();
      } catch (e) { return err(`Update failed: ${(e as Error).message}`, 409); }
      await recordChanges(env, id, before, value, actor, 'admin-ui');
      await audit(env, actor, 'hospital_update', 'hospital', String(id), cols.join(','), ip);
      return json({ ok: true });
    }
    if (adminId && method === 'DELETE') {
      if (user!.role !== 'admin') return err('Only admins can archive/delete', 403);
      const id = Number(adminId[1]);
      const body = await req.json().catch(() => ({})) as { confirm?: boolean; hard?: boolean };
      if (!body.confirm) return err('Confirmation required: send {"confirm":true}', 400);
      if (body.hard) {
        await env.DB.prepare('DELETE FROM hospitals WHERE id = ?').bind(id).run();
        await audit(env, actor, 'hospital_delete', 'hospital', String(id), 'hard delete', ip);
      } else {
        await env.DB.prepare(
          `UPDATE hospitals SET archived_at = datetime('now'), updated_at = datetime('now'), updated_by = ? WHERE id = ?`)
          .bind(actor, id).run();
        await audit(env, actor, 'hospital_archive', 'hospital', String(id), '', ip);
      }
      return json({ ok: true });
    }
    const restore = path.match(/^\/api\/admin\/hospitals\/(\d+)\/restore$/);
    if (restore && method === 'POST') {
      await env.DB.prepare(
        `UPDATE hospitals SET archived_at = NULL, updated_at = datetime('now'), updated_by = ? WHERE id = ?`)
        .bind(actor, Number(restore[1])).run();
      await audit(env, actor, 'hospital_restore', 'hospital', restore[1], '', ip);
      return json({ ok: true });
    }

    if (method === 'POST' && path === '/api/admin/import') {
      const body = await req.json().catch(() => null) as
        { filename?: string; csv?: string; rows?: Record<string, unknown>[] } | null;
      if (!body) return err('Invalid import payload', 400);
      const rows = body.rows ?? (body.csv ? parseCsv(body.csv) : null);
      if (!rows || !Array.isArray(rows)) return err('Provide csv text or rows array (Excel is parsed in the browser)', 400);
      if (rows.length > 5000) return err('Import limited to 5000 rows per batch', 413);
      const result = await importRows(env, rows, actor, body.filename ?? 'import', 'admin-import');
      await audit(env, actor, 'import', 'import_batch', '', JSON.stringify(result).slice(0, 500), ip);
      return json(result);
    }

    if (method === 'GET' && path === '/api/admin/export.csv') {
      const rows = (await env.DB.prepare(
        `SELECT ${PUBLIC_COLS}, updated_by, archived_at FROM hospitals ORDER BY name_en`).all())
        .results as Record<string, unknown>[];
      const columns = [...HOSPITAL_FIELDS, 'id', 'created_at', 'updated_at', 'updated_by', 'archived_at'];
      await audit(env, actor, 'export_csv', 'hospital', '', `${rows.length} rows`, ip);
      return new Response(toCsv(rows, columns), { headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="dghs-hospitals.csv"' } });
    }
    if (method === 'GET' && path === '/api/admin/export.json') {
      const rows = (await env.DB.prepare('SELECT * FROM hospitals ORDER BY name_en').all()).results;
      return json({ data: rows }); // frontend converts to .xlsx for Excel export
    }

    if (method === 'GET' && path === '/api/admin/proposed-changes') {
      const status = url.searchParams.get('status') ?? 'pending';
      const rows = (await env.DB.prepare(
        `SELECT pc.*, h.name_en AS hospital_name FROM proposed_changes pc
         LEFT JOIN hospitals h ON h.id = pc.hospital_id
         WHERE pc.status = ? ORDER BY pc.created_at DESC LIMIT 500`).bind(status).all()).results;
      return json({ data: rows });
    }
    const review = path.match(/^\/api\/admin\/proposed-changes\/(\d+)\/(approve|reject)$/);
    if (review && method === 'POST') {
      const id = Number(review[1]);
      const pc = await env.DB.prepare('SELECT * FROM proposed_changes WHERE id = ? AND status = ?')
        .bind(id, 'pending').first<Record<string, unknown>>();
      if (!pc) return err('Proposed change not found or already reviewed', 404);
      if (review[2] === 'approve') {
        if (pc.field === '__new_record__') {
          const payload = JSON.parse(String(pc.proposed_value ?? '{}')) as Record<string, unknown>;
          const { ok, errors, value } = validateHospital(payload);
          if (!ok) return err('Proposed record invalid', 422, { errors });
          const cols = Object.keys(value);
          await env.DB.prepare(
            `INSERT INTO hospitals (${cols.join(',')}, updated_by) VALUES (${cols.map(() => '?').join(',')}, ?)`)
            .bind(...cols.map((c) => value[c]), actor).run();
        } else if ((HOSPITAL_FIELDS as readonly string[]).includes(String(pc.field)) && pc.hospital_id) {
          const before = await env.DB.prepare('SELECT * FROM hospitals WHERE id = ?')
            .bind(pc.hospital_id).first<Record<string, unknown>>();
          const val = pc.field === 'bed_capacity' || pc.field === 'is_active'
            ? Number(pc.proposed_value) : pc.proposed_value;
          await env.DB.prepare(
            `UPDATE hospitals SET ${pc.field} = ?, updated_at = datetime('now'), updated_by = ? WHERE id = ?`)
            .bind(val, actor, pc.hospital_id).run();
          if (before) await recordChanges(env, pc.hospital_id as number, before,
            { [String(pc.field)]: pc.proposed_value }, actor, 'sync-approval');
        } else return err('Unsupported proposed change', 400);
      }
      await env.DB.prepare(
        `UPDATE proposed_changes SET status = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?`)
        .bind(review[2] === 'approve' ? 'approved' : 'rejected', actor, id).run();
      await audit(env, actor, `proposed_change_${review[2]}`, 'proposed_change', String(id), String(pc.field), ip);
      return json({ ok: true });
    }

    if (method === 'GET' && path === '/api/admin/audit-logs') {
      const rows = (await env.DB.prepare(
        'SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 200').all()).results;
      return json({ data: rows });
    }
    if (method === 'GET' && path === '/api/admin/change-history') {
      const hid = url.searchParams.get('hospital_id');
      const rows = hid
        ? (await env.DB.prepare(
            'SELECT * FROM change_history WHERE hospital_id = ? ORDER BY changed_at DESC LIMIT 200')
            .bind(Number(hid)).all()).results
        : (await env.DB.prepare(
            'SELECT * FROM change_history ORDER BY changed_at DESC, id DESC LIMIT 200').all()).results;
      return json({ data: rows });
    }
    if (method === 'GET' && path === '/api/admin/import-batches') {
      const rows = (await env.DB.prepare(
        'SELECT * FROM import_batches ORDER BY created_at DESC LIMIT 50').all()).results;
      return json({ data: rows });
    }

    // Admin-only: create users (editor/viewer/admin).
    if (method === 'POST' && path === '/api/admin/users') {
      if (user!.role !== 'admin') return err('Only admins can create users', 403);
      const body = await req.json().catch(() => null) as
        { email?: string; password?: string; role?: string } | null;
      if (!body || !validateEmail(body.email) || !validatePassword(body.password))
        return err('Valid email and password (min 10 chars) required', 422);
      const role: Role = ['admin', 'editor', 'viewer'].includes(body.role ?? '')
        ? body.role as Role : 'viewer';
      try {
        await env.DB.prepare('INSERT INTO users (email, password_hash, role) VALUES (?,?,?)')
          .bind(body.email.toLowerCase(), await hashPassword(body.password), role).run();
      } catch { return err('User already exists', 409); }
      await audit(env, actor, 'user_create', 'user', '', `${body.email} (${role})`, ip);
      return json({ ok: true }, 201);
    }
  }

  return err('Not found', 404);
}

// ---------- Scheduled sync ----------
// Checks official source reachability and, ONLY if DGHS_SYNC_FEED_URL points
// to a structured JSON/CSV feed, diffs it into proposed_changes for admin
// review. It never auto-publishes, never bypasses CAPTCHA/login, and no-ops
// safely when no feed is configured. See DATA_SOURCES.md.
async function scheduledSync(env: Env) {
  const sources = [env.DGHS_FACILITY_REGISTRY_URL, env.DGHS_FACILITY_HEAD_URL, env.DGHS_CLASSIFICATION_URL]
    .filter(Boolean) as string[];
  for (const source of sources) {
    try {
      const res = await fetch(source, { method: 'GET', headers: { 'User-Agent': 'DGHS-Hospital-Directory-Sync/1.0' } });
      console.log(`[sync] ${source} -> HTTP ${res.status}`);
      await audit(env, 'system', 'sync_source_check', 'source', '', `${source} HTTP ${res.status}`);
    } catch (e) {
      console.log(`[sync] ${source} unreachable: ${(e as Error).message}`);
      await audit(env, 'system', 'sync_source_unreachable', 'source', '', source);
    }
  }
  const feed = env.DGHS_SYNC_FEED_URL?.trim();
  if (!feed) { console.log('[sync] No DGHS_SYNC_FEED_URL configured; diff skipped (safe no-op).'); return; }

  const res = await fetch(feed, { headers: { 'User-Agent': 'DGHS-Hospital-Directory-Sync/1.0' } });
  if (!res.ok) { console.log(`[sync] Feed HTTP ${res.status}; skipped.`); return; }
  const text = await res.text();
  let rows: Record<string, unknown>[];
  try {
    const parsed = JSON.parse(text) as unknown;
    rows = Array.isArray(parsed) ? parsed as Record<string, unknown>[]
      : ((parsed as { data?: Record<string, unknown>[] }).data ?? []);
  } catch { rows = parseCsv(text); }

  let proposed = 0;
  for (const raw of rows.slice(0, 5000)) {
    const { ok, value } = validateHospital(raw);
    if (!ok) continue;
    let existing: Record<string, unknown> | null = null;
    if (value.facility_code) existing = await env.DB.prepare(
      'SELECT * FROM hospitals WHERE facility_code = ?').bind(value.facility_code).first();
    if (!existing && value.dghs_facility_id) existing = await env.DB.prepare(
      'SELECT * FROM hospitals WHERE dghs_facility_id = ?').bind(value.dghs_facility_id).first();

    if (!existing) {
      const dup = await env.DB.prepare(
        `SELECT id FROM proposed_changes WHERE field = '__new_record__' AND status = 'pending'
         AND facility_code IS ?`).bind(value.facility_code ?? null).first();
      if (!dup) {
        await env.DB.prepare(
          `INSERT INTO proposed_changes (facility_code, field, proposed_value, source)
           VALUES (?, '__new_record__', ?, ?)`)
          .bind(value.facility_code ?? null, JSON.stringify(value), feed).run();
        proposed++;
      }
      continue;
    }
    // For sync, ALL differing non-empty fields go to review (stricter than import).
    for (const d of diffHospital({ ...existing, verification_status: 'verified' }, value)) {
      if (d.action !== 'propose') continue;
      const dup = await env.DB.prepare(
        `SELECT id FROM proposed_changes WHERE hospital_id = ? AND field = ?
         AND proposed_value IS ? AND status = 'pending'`)
        .bind(existing.id, d.field, d.proposed).first();
      if (!dup) {
        await env.DB.prepare(
          `INSERT INTO proposed_changes (hospital_id, facility_code, field, current_value, proposed_value, source)
           VALUES (?,?,?,?,?,?)`)
          .bind(existing.id, existing.facility_code ?? null, d.field, d.current, d.proposed, feed).run();
        proposed++;
      }
    }
    if (existing.is_active === 1 && value.is_active === 0) {
      // already covered by diffHospital as a proposed is_active change
    }
  }
  await audit(env, 'system', 'sync_diff', 'proposed_changes', '', `${proposed} proposals from ${feed}`);
  console.log(`[sync] ${proposed} proposed change(s) queued for admin review.`);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await handleApi(req, env, url); }
      catch (e) {
        console.error(e);
        return err('Internal server error', 500);
      }
    }
    return env.ASSETS.fetch(req);
  },
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(scheduledSync(env));
  },
};
