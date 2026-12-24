import { useEffect, useState } from 'react';
import { api } from '../api';
import { ErrorBox, Loading } from '../components/ui';
import { show, type Hospital } from '../types';

export default function Detail({ id }: { id: string }) {
  const [h, setH] = useState<Hospital | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<{ data: Hospital }>(`/api/hospitals/${encodeURIComponent(id)}`)
      .then((r) => setH(r.data)).catch((e: Error) => setError(e.message));
  }, [id]);
  if (error) return <ErrorBox message={error} />;
  if (!h) return <Loading />;

  const rows: [string, string][] = [
    ['Hospital name (English)', h.name_en],
    ['Hospital name (Bangla)', show(h.name_bn)],
    ['Facility ID (DGHS/MOHFW)', show(h.dghs_facility_id)],
    ['Facility code', show(h.facility_code)],
    ['Category', show(h.category)],
    ['Bed capacity', show(h.bed_capacity)],
    ['Status', h.is_active ? 'Active' : 'Inactive'],
    ['Hospital head', show(h.head_name)],
    ['Head designation', show(h.head_designation)],
    ['Head official contact', show(h.head_official_phone)],
    ['Hospital official phone', show(h.hospital_phone)],
    ['Official email', show(h.official_email)],
    ['Division', show(h.division)],
    ['District', show(h.district)],
    ['Upazila', show(h.upazila)],
    ['Address', show(h.address)],
    ['Verification status', h.verification_status],
    ['Official profile last updated', show(h.last_verified_at)],
    ['Last updated', h.updated_at],
  ];
  return (
    <div className="space-y-4">
      <a href="#/directory" className="text-sm font-medium text-brand-700 hover:underline">← Back to directory</a>
      <div className="card">
        <h1 className="text-2xl font-bold">{h.name_en}</h1>
        {h.name_bn && <p className="mt-1 text-lg text-slate-600">{h.name_bn}</p>}
        <dl className="mt-6 grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k} className="border-b border-slate-100 pb-2">
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{k}</dt>
              <dd className="mt-0.5 break-words">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-6 text-sm text-slate-500">
          Information source:{' '}
          {h.source_url
            ? <a className="break-all text-brand-700 hover:underline" href={h.source_url} target="_blank" rel="noreferrer">{h.source_url}</a>
            : 'Not Available'}
        </p>
        <p className="mt-2 text-xs text-slate-400">
          Only publicly published official institutional contact information is shown.
          Personal contact details are excluded.
        </p>
      </div>
    </div>
  );
}
