import type { ReactNode } from 'react';
import { show, type Hospital } from '../types';

export function StatCard({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="card text-center">
      <div className="text-3xl font-bold text-brand-800">{value}</div>
      <div className="mt-1 text-sm text-slate-500">{label}</div>
    </div>
  );
}

export function BarList({ title, rows }: { title: string; rows: { label: string; n: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="card">
      <h3 className="mb-3 font-semibold">{title}</h3>
      {rows.length === 0 && <p className="text-sm text-slate-500">No data yet.</p>}
      <ul className="space-y-2">
        {rows.slice(0, 20).map((r) => (
          <li key={r.label} className="text-sm">
            <div className="flex justify-between gap-2"><span>{r.label}</span><span className="font-medium">{r.n}</span></div>
            <div className="mt-1 h-2 rounded bg-slate-100">
              <div className="h-2 rounded bg-brand-600" style={{ width: `${(r.n / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HospitalTable({ rows }: { rows: Hospital[] }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
      <table className="min-w-full divide-y divide-slate-100">
        <thead className="bg-slate-50"><tr>
          <th>Hospital</th><th>Facility Code</th><th>Hospital Head</th>
          <th>Phone</th><th>Official Email</th><th>Division / District</th><th>Status</th>
        </tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((h) => (
            <tr key={h.id} className="hover:bg-brand-50">
              <td>
                <a className="font-medium text-brand-800 hover:underline" href={`#/hospital/${h.id}`}>{h.name_en}</a>
                {h.name_bn && <div className="text-slate-500">{h.name_bn}</div>}
                {h.category && <div className="text-xs text-slate-400">{h.category}</div>}
              </td>
              <td>{show(h.facility_code)}</td>
              <td>{show(h.head_name)}{h.head_designation && <div className="text-xs text-slate-500">{h.head_designation}</div>}</td>
              <td>{show(h.hospital_phone ?? h.head_official_phone)}</td>
              <td className="break-all">{show(h.official_email)}</td>
              <td>{show(h.division)}<div className="text-xs text-slate-500">{show(h.district)}</div></td>
              <td><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${h.is_active ? 'bg-brand-100 text-brand-800' : 'bg-red-100 text-red-800'}`}>
                {h.is_active ? 'Active' : 'Inactive'}</span></td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan={7} className="py-10 text-center text-slate-500">
              No hospitals found. Records appear here once verified official data is imported.
            </td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, total, pageSize, onPage }:
  { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-sm">
      <span className="text-slate-500">{total} record(s) · page {page} of {pages}</span>
      <div className="flex gap-2">
        <button className="btn-secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <button className="btn-secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{message}</div>;
}
export function Loading() {
  return <p className="py-10 text-center text-slate-500">Loading…</p>;
}
