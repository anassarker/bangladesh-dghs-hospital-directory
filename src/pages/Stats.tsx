import { useEffect, useState } from 'react';
import { api } from '../api';
import { BarList, ErrorBox, Loading, StatCard } from '../components/ui';

interface Stats {
  totals: Record<string, number> | null;
  byDivision: { label: string; n: number }[];
  byDistrict: { label: string; n: number }[];
  byCategory: { label: string; n: number }[];
  byBedCapacity: { label: string; n: number }[];
}

export default function Stats() {
  const [s, setS] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api<Stats>('/api/stats').then(setS).catch((e: Error) => setError(e.message)); }, []);
  if (error) return <ErrorBox message={error} />;
  if (!s) return <Loading />;
  const t = s.totals ?? {};
  const missing: [string, number][] = [
    ['Missing phone (hospital + head)', t.missing_phone ?? 0],
    ['Missing official email', t.missing_email ?? 0],
    ['Missing hospital head', t.missing_head ?? 0],
    ['Missing Bangla name', t.missing_name_bn ?? 0],
    ['Missing bed capacity', t.missing_beds ?? 0],
    ['Missing facility code', t.missing_code ?? 0],
  ];
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Statistics</h1>
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Total hospitals" value={t.total ?? 0} />
        <StatCard label="Active" value={t.active ?? 0} />
        <StatCard label="Admin-verified" value={t.verified ?? 0} />
        <StatCard label="Awaiting admin verification" value={(t.total ?? 0) - (t.verified ?? 0)} />
      </section>
      <section className="grid gap-4 lg:grid-cols-2">
        <BarList title="By division" rows={s.byDivision} />
        <BarList title="By category" rows={s.byCategory} />
        <BarList title="By district (top 20)" rows={s.byDistrict} />
        <BarList title="By bed capacity" rows={s.byBedCapacity} />
      </section>
      <section className="card">
        <h3 className="mb-3 font-semibold">Missing-information report</h3>
        <table className="min-w-full divide-y divide-slate-100">
          <tbody>
            {missing.map(([label, n]) => (
              <tr key={label}><td>{label}</td><td className="text-right font-medium">{n}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
