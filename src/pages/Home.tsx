import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { BarList, ErrorBox, HospitalTable, Loading, StatCard } from '../components/ui';
import type { Hospital } from '../types';

interface Stats {
  totals: { total: number; active: number; verified: number } | null;
  byDivision: { label: string; n: number }[];
  byDistrict: { label: string; n: number }[];
  byCategory: { label: string; n: number }[];
  recentlyUpdated: Hospital[];
}

export default function Home() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    api<Stats>('/api/stats').then(setStats).catch((e: Error) => setError(e.message));
  }, []);

  const search = (e: FormEvent) => {
    e.preventDefault();
    location.hash = `#/directory?q=${encodeURIComponent(q)}`;
  };

  return (
    <div className="space-y-8">
      <section className="rounded-3xl bg-brand-800 px-6 py-12 text-center text-white">
        <h1 className="text-3xl font-bold sm:text-4xl">Bangladesh DGHS Hospital Directory</h1>
        <p className="mx-auto mt-3 max-w-2xl text-brand-100">
          Searchable directory of hospitals under the Directorate General of Health Services,
          built from official DGHS/MOHFW sources. Unverified or missing information is shown
          as “Not Available” — never guessed.
        </p>
        <form onSubmit={search} className="mx-auto mt-6 flex max-w-xl gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Search by hospital name, Bangla name, facility code, head, phone or email…"
            aria-label="Search hospitals" />
          <button className="btn shrink-0 bg-white !text-brand-800 hover:bg-brand-50" type="submit">Search</button>
        </form>
      </section>

      {error && <ErrorBox message={error} />}
      {!stats && !error && <Loading />}
      {stats && (
        <>
          <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Registered hospitals in this directory" value={stats.totals?.total ?? 0} />
            <StatCard label="Active" value={stats.totals?.active ?? 0} />
            <StatCard label="Verified records" value={stats.totals?.verified ?? 0} />
            <StatCard label="Divisions covered" value={stats.byDivision.filter((d) => d.label !== 'Not Available').length} />
          </section>
          <section className="grid gap-4 lg:grid-cols-3">
            <BarList title="Hospitals by division" rows={stats.byDivision} />
            <BarList title="Hospitals by district (top 20)" rows={stats.byDistrict} />
            <BarList title="Hospitals by category" rows={stats.byCategory} />
          </section>
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xl font-semibold">Recently updated hospitals</h2>
              <a className="text-sm font-medium text-brand-700 hover:underline" href="#/directory">View full directory →</a>
            </div>
            <HospitalTable rows={stats.recentlyUpdated} />
          </section>
        </>
      )}
    </div>
  );
}
