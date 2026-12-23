import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import { api, qs, setCsrf } from '../api';
import { ErrorBox, Pagination } from '../components/ui';
import { show, type Hospital, type ListResponse } from '../types';

interface User { email: string; role: string }
interface Proposed {
  id: number; hospital_id: number | null; hospital_name: string | null;
  facility_code: string | null; field: string;
  current_value: string | null; proposed_value: string | null;
  source: string | null; created_at: string;
}
interface AuditRow { id: number; actor: string; action: string; entity: string; entity_id: string; details: string; created_at: string }

const FIELDS: { key: keyof Hospital; label: string; type?: string }[] = [
  { key: 'name_en', label: 'Hospital name (English) *' },
  { key: 'name_bn', label: 'Hospital name (Bangla)' },
  { key: 'dghs_facility_id', label: 'DGHS Facility ID' },
  { key: 'facility_code', label: 'Facility code' },
  { key: 'head_name', label: 'Hospital head name' },
  { key: 'head_designation', label: 'Head designation' },
  { key: 'head_official_phone', label: 'Head official phone' },
  { key: 'hospital_phone', label: 'Hospital official phone' },
  { key: 'official_email', label: 'Official email', type: 'email' },
  { key: 'division', label: 'Division' },
  { key: 'district', label: 'District' },
  { key: 'upazila', label: 'Upazila' },
  { key: 'address', label: 'Full address' },
  { key: 'category', label: 'Category' },
  { key: 'bed_capacity', label: 'Bed capacity', type: 'number' },
  { key: 'source_url', label: 'Source URL', type: 'url' },
  { key: 'last_verified_at', label: 'Last verified (YYYY-MM-DD)' },
];
const CATEGORIES = ['Medical College Hospital', 'District/General Hospital',
  'General Hospital (Non District Hospital)', 'Upazila Health Complex',
  'Specialized Hospital', 'Infectious Disease Hospital', '10-bed Hospital',
  '20-bed Hospital', '25-bed Hospital', '30-bed Hospital', '31-bed Hospital',
  '50-bed Hospital', 'Chest Disease Hospital', 'Dental College Hospital',
  'Leprosy Hospital', 'Postgraduate Institute & Hospital',
  'Special Purpose Hospital', 'Trauma Center', 'Specialized Health Center',
  'Hospital of Alternative Medicine', 'Other Hospital'];

export default function Admin() {
  const [user, setUser] = useState<User | null>(null);
  const [checked, setChecked] = useState(false);
  const [tab, setTab] = useState<'hospitals' | 'import' | 'review' | 'audit'>('hospitals');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    api<{ user: User; csrfToken: string }>('/api/auth/me')
      .then((r) => { setUser(r.user); setCsrf(r.csrfToken); })
      .catch(() => setUser(null))
      .finally(() => setChecked(true));
  }, []);

  if (!checked) return <p className="py-10 text-center text-slate-500">Loading…</p>;
  if (!user) return <Login onLogin={(u) => setUser(u)} />;

  const logout = async () => {
    await api('/api/auth/logout', { method: 'POST', body: '{}' }).catch(() => {});
    setCsrf(''); setUser(null);
  };
  const flash = (msg: string) => { setNotice(msg); setError(''); };
  const fail = (e: unknown) => { setError((e as Error).message); setNotice(''); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Admin Dashboard</h1>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-slate-500">{user.email} ({user.role})</span>
          <button className="btn-secondary" onClick={logout}>Log out</button>
        </div>
      </div>
      <nav className="flex flex-wrap gap-2">
        {([['hospitals', 'Hospitals'], ['import', 'Import / Export'],
          ['review', 'Sync Review Queue'], ['audit', 'Audit Log']] as const).map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)}
            className={tab === key ? 'btn' : 'btn-secondary'}>{label}</button>
        ))}
      </nav>
      {error && <ErrorBox message={error} />}
      {notice && <div className="rounded-xl border border-brand-100 bg-brand-50 p-4 text-sm text-brand-800">{notice}</div>}
      {tab === 'hospitals' && <HospitalsTab user={user} flash={flash} fail={fail} />}
      {tab === 'import' && <ImportTab flash={flash} fail={fail} />}
      {tab === 'review' && <ReviewTab flash={flash} fail={fail} />}
      {tab === 'audit' && <AuditTab fail={fail} />}
    </div>
  );
}

function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api<{ user: User; csrfToken: string }>('/api/auth/login', {
        method: 'POST', body: JSON.stringify({ email, password }),
      });
      setCsrf(r.csrfToken); onLogin(r.user);
    } catch (err) { setError((err as Error).message); }
  };
  return (
    <form onSubmit={submit} className="card mx-auto max-w-sm space-y-3">
      <h1 className="text-xl font-bold">Admin login</h1>
      {error && <ErrorBox message={error} />}
      <label className="block text-sm">Email
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1" /></label>
      <label className="block text-sm">Password
        <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1" /></label>
      <button className="btn w-full" type="submit">Log in</button>
      <p className="text-xs text-slate-400">First admin is created with scripts/create-admin.mjs — see ADMIN_GUIDE.md.</p>
    </form>
  );
}

function HospitalsTab({ user, flash, fail }:
  { user: User; flash: (m: string) => void; fail: (e: unknown) => void }) {
  const [view, setView] = useState('all');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ListResponse | null>(null);
  const [editing, setEditing] = useState<Partial<Hospital> | null>(null);
  const pageSize = 25;
  const canEdit = user.role === 'admin' || user.role === 'editor';

  const load = useCallback(async () => {
    try {
      setResult(await api<ListResponse>('/api/admin/hospitals' + qs({ view, q, page, pageSize })));
    } catch (e) { fail(e); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, q, page]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      if (editing.id) {
        await api(`/api/admin/hospitals/${editing.id}`, { method: 'PUT', body: JSON.stringify(editing) });
        flash('Hospital updated. Change recorded in history.');
      } else {
        await api('/api/admin/hospitals', { method: 'POST', body: JSON.stringify(editing) });
        flash('Hospital added.');
      }
      setEditing(null); load();
    } catch (err) { fail(err); }
  };

  const archive = async (h: Hospital, hard = false) => {
    const verb = hard ? 'PERMANENTLY DELETE' : 'archive';
    if (!confirm(`${verb} “${h.name_en}”? This requires confirmation.`)) return;
    try {
      await api(`/api/admin/hospitals/${h.id}`, {
        method: 'DELETE', body: JSON.stringify({ confirm: true, hard }),
      });
      flash(hard ? 'Hospital deleted.' : 'Hospital archived.'); load();
    } catch (err) { fail(err); }
  };
  const restore = async (h: Hospital) => {
    try {
      await api(`/api/admin/hospitals/${h.id}/restore`, { method: 'POST', body: '{}' });
      flash('Hospital restored.'); load();
    } catch (err) { fail(err); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {([['all', 'All'], ['missing', 'Missing info'], ['unverified', 'Unverified'],
          ['recent', 'Recently modified'], ['archived', 'Archived']] as const).map(([v, label]) => (
          <button key={v} className={view === v ? 'btn' : 'btn-secondary'}
            onClick={() => { setView(v); setPage(1); }}>{label}</button>
        ))}
        <input className="!w-64" placeholder="Search…" value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        {canEdit && <button className="btn ml-auto" onClick={() => setEditing({ is_active: 1, verification_status: 'unverified' })}>
          + Add hospital</button>}
      </div>

      {editing && (
        <form onSubmit={save} className="card grid gap-3 sm:grid-cols-2">
          <h2 className="font-semibold sm:col-span-2">{editing.id ? 'Edit hospital' : 'Add hospital'}</h2>
          {FIELDS.map(({ key, label, type }) => (
            <label key={key} className="block text-xs font-medium text-slate-500">{label}
              {key === 'category' ? (
                <select className="mt-1" value={String(editing.category ?? '')}
                  onChange={(e) => setEditing({ ...editing, category: e.target.value })}>
                  <option value="">—</option>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              ) : (
                <input className="mt-1" type={type ?? 'text'}
                  value={String(editing[key] ?? '')}
                  onChange={(e) => setEditing({ ...editing, [key]: e.target.value })} />
              )}
            </label>
          ))}
          <label className="block text-xs font-medium text-slate-500">Status
            <select className="mt-1" value={String(editing.is_active ?? 1)}
              onChange={(e) => setEditing({ ...editing, is_active: Number(e.target.value) })}>
              <option value="1">Active</option><option value="0">Inactive</option>
            </select></label>
          <label className="block text-xs font-medium text-slate-500">Verification status
            <select className="mt-1" value={String(editing.verification_status ?? 'unverified')}
              onChange={(e) => setEditing({ ...editing, verification_status: e.target.value })}>
              <option value="unverified">Unverified</option>
              <option value="pending_review">Pending review</option>
              <option value="verified">Verified</option>
            </select></label>
          <div className="flex gap-2 sm:col-span-2">
            <button className="btn" type="submit">Save</button>
            <button className="btn-secondary" type="button" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-100">
          <thead className="bg-slate-50"><tr>
            <th>Hospital</th><th>Code</th><th>Head</th><th>Phone</th><th>Email</th>
            <th>District</th><th>Verified</th><th>Updated</th><th>Actions</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {(result?.data ?? []).map((h) => (
              <tr key={h.id}>
                <td><a className="font-medium text-brand-800 hover:underline" href={`#/hospital/${h.id}`}>{h.name_en}</a>
                  {h.archived_at && <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-xs">archived</span>}</td>
                <td>{show(h.facility_code)}</td><td>{show(h.head_name)}</td>
                <td>{show(h.hospital_phone ?? h.head_official_phone)}</td>
                <td className="break-all">{show(h.official_email)}</td>
                <td>{show(h.district)}</td><td>{h.verification_status}</td>
                <td className="whitespace-nowrap text-xs">{h.updated_at}</td>
                <td><div className="flex gap-1">
                  {canEdit && <button className="btn-secondary !px-2 !py-1 text-xs" onClick={() => setEditing(h)}>Edit</button>}
                  {h.archived_at
                    ? <button className="btn-secondary !px-2 !py-1 text-xs" onClick={() => restore(h)}>Restore</button>
                    : user.role === 'admin' && <>
                        <button className="btn-secondary !px-2 !py-1 text-xs" onClick={() => archive(h)}>Archive</button>
                        <button className="btn-danger !px-2 !py-1 text-xs" onClick={() => archive(h, true)}>Delete</button>
                      </>}
                </div></td>
              </tr>
            ))}
            {result && result.data.length === 0 && (
              <tr><td colSpan={9} className="py-10 text-center text-slate-500">No records in this view.</td></tr>)}
          </tbody>
        </table>
      </div>
      {result && <Pagination page={page} total={result.total} pageSize={pageSize} onPage={setPage} />}
    </div>
  );
}

function ImportTab({ flash, fail }: { flash: (m: string) => void; fail: (e: unknown) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<string>('');

  const onFile = async (file: File) => {
    setBusy(true); setReport('');
    try {
      let payload: Record<string, unknown>;
      if (/\.xlsx?$/i.test(file.name)) {
        const wb = XLSX.read(await file.arrayBuffer());
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: '' });
        payload = { filename: file.name, rows };
      } else if (/\.json$/i.test(file.name)) {
        payload = { filename: file.name, rows: JSON.parse(await file.text()) };
      } else {
        payload = { filename: file.name, csv: await file.text() };
      }
      const r = await api<{ total: number; inserted: number; updated: number; conflicts: number; skipped: number; errors: string[] }>(
        '/api/admin/import', { method: 'POST', body: JSON.stringify(payload) });
      setReport(`Rows: ${r.total} · inserted: ${r.inserted} · updated: ${r.updated} · ` +
        `conflicts sent to review queue: ${r.conflicts} · skipped: ${r.skipped}` +
        (r.errors.length ? `\n${r.errors.slice(0, 20).join('\n')}` : ''));
      flash('Import finished. Verified fields were never silently overwritten.');
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const exportExcel = async () => {
    try {
      const r = await api<{ data: Record<string, unknown>[] }>('/api/admin/export.json');
      const ws = XLSX.utils.json_to_sheet(r.data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Hospitals');
      XLSX.writeFile(wb, 'dghs-hospitals.xlsx');
    } catch (e) { fail(e); }
  };

  return (
    <div className="card space-y-4">
      <h2 className="font-semibold">Import hospitals (CSV / Excel / JSON)</h2>
      <p className="text-sm text-slate-500">
        Columns must match the database field names (name_en, name_bn, facility_code,
        dghs_facility_id, head_name, …). Records are matched by facility_code, then
        DGHS Facility ID. Differing values on <strong>verified</strong> records go to the
        review queue instead of overwriting. Max 5,000 rows per batch.
      </p>
      <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls,.json" className="!w-auto"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
      {busy && <p className="text-sm text-slate-500">Importing…</p>}
      {report && <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm">{report}</pre>}
      <hr />
      <h2 className="font-semibold">Export</h2>
      <div className="flex gap-2">
        <a className="btn-secondary" href="/api/admin/export.csv">Download CSV</a>
        <button className="btn-secondary" onClick={exportExcel}>Download Excel (.xlsx)</button>
      </div>
    </div>
  );
}

function ReviewTab({ flash, fail }: { flash: (m: string) => void; fail: (e: unknown) => void }) {
  const [rows, setRows] = useState<Proposed[]>([]);
  const load = useCallback(async () => {
    try { setRows((await api<{ data: Proposed[] }>('/api/admin/proposed-changes?status=pending')).data); }
    catch (e) { fail(e); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { load(); }, [load]);

  const review = async (id: number, action: 'approve' | 'reject') => {
    try {
      await api(`/api/admin/proposed-changes/${id}/${action}`, { method: 'POST', body: '{}' });
      flash(`Proposed change ${action}d.`); load();
    } catch (e) { fail(e); }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">
        Proposed changes from imports and the scheduled sync. Nothing here is published
        until an admin/editor approves it.
      </p>
      {rows.length === 0 && <div className="card text-center text-slate-500">Review queue is empty.</div>}
      {rows.map((r) => (
        <div key={r.id} className="card flex flex-wrap items-start justify-between gap-3">
          <div className="text-sm">
            <div className="font-medium">
              {r.field === '__new_record__' ? 'New hospital record proposed'
                : `${r.hospital_name ?? `Hospital #${r.hospital_id}`} — ${r.field}`}
              {r.facility_code && <span className="text-slate-400"> ({r.facility_code})</span>}
            </div>
            {r.field !== '__new_record__' && (
              <div className="mt-1 text-slate-600">
                Current: <span className="font-medium">{show(r.current_value)}</span> →{' '}
                Proposed: <span className="font-medium">{show(r.proposed_value)}</span>
              </div>
            )}
            {r.field === '__new_record__' && (
              <pre className="mt-1 max-w-xl whitespace-pre-wrap break-all text-xs text-slate-500">{r.proposed_value}</pre>
            )}
            <div className="mt-1 text-xs text-slate-400">Source: {show(r.source)} · {r.created_at}</div>
          </div>
          <div className="flex gap-2">
            <button className="btn" onClick={() => review(r.id, 'approve')}>Approve</button>
            <button className="btn-danger" onClick={() => review(r.id, 'reject')}>Reject</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function AuditTab({ fail }: { fail: (e: unknown) => void }) {
  const [rows, setRows] = useState<AuditRow[]>([]);
  useEffect(() => {
    api<{ data: AuditRow[] }>('/api/admin/audit-logs').then((r) => setRows(r.data)).catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
      <table className="min-w-full divide-y divide-slate-100">
        <thead className="bg-slate-50"><tr>
          <th>Time</th><th>Actor</th><th>Action</th><th>Entity</th><th>Details</th>
        </tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap text-xs">{r.created_at}</td>
              <td>{r.actor}</td><td>{r.action}</td>
              <td>{r.entity}{r.entity_id ? ` #${r.entity_id}` : ''}</td>
              <td className="break-all text-xs">{r.details}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={5} className="py-10 text-center text-slate-500">No audit entries yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
