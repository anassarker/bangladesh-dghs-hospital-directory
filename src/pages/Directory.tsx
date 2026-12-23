import { useCallback, useEffect, useState } from 'react';
import { api, qs } from '../api';
import { ErrorBox, HospitalTable, Loading, Pagination } from '../components/ui';
import type { ListResponse } from '../types';

interface Filters { divisions: string[]; districts: string[]; upazilas: string[]; categories: string[] }
interface Hierarchy { divisions: { name: string; count: number; districts: { name: string; count: number; upazilas: { name: string; count: number }[] }[] }[] }

export default function Directory({ initialQ, initialDivision = '', initialDistrict = '', initialUpazila = '' }: { initialQ: string; initialDivision?: string; initialDistrict?: string; initialUpazila?: string }) {
  const [q, setQ] = useState(initialQ);
  const [division, setDivision] = useState(initialDivision);
  const [district, setDistrict] = useState(initialDistrict);
  const [upazila, setUpazila] = useState(initialUpazila);
  const [category, setCategory] = useState('');
  const [active, setActive] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ListResponse | null>(null);
  const [filters, setFilters] = useState<Filters | null>(null);
  const [hierarchy, setHierarchy] = useState<Hierarchy | null>(null);
  const [error, setError] = useState('');
  const pageSize = 25;

  useEffect(() => { api<Filters>('/api/meta/filters').then(setFilters).catch(() => {}); api<Hierarchy>('/api/meta/hierarchy').then(setHierarchy).catch(() => {}); }, []);

  const load = useCallback(async () => {
    setError('');
    try {
      setResult(await api<ListResponse>('/api/hospitals' + qs({
        q, division, district, upazila, category, active, page, pageSize,
      })));
    } catch (e) { setError((e as Error).message); }
  }, [q, division, district, upazila, category, active, page]);

  // Debounce search/filter changes; reset to page 1 handled by setters below.
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const select = (label: string, value: string, set: (v: string) => void,
    options: { value: string; label: string }[], allLabel = 'All', disabled = false) => (
    <label className="block text-xs font-medium text-slate-500">{label}
      <select value={value} disabled={disabled}
        onChange={(e) => { set(e.target.value); setPage(1); }}
        className="mt-1 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400">
        <option value="">{allLabel}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );

  // Cascading area dropdowns: Division -> its Districts -> its Upazilas.
  const divisionOptions = (hierarchy?.divisions ?? []).map((d) => ({
    value: d.name, label: `${d.name} (${d.count})`,
  }));
  const selectedDivision = hierarchy?.divisions.find((d) => d.name === division);
  const districtOptions = (selectedDivision?.districts ?? []).map((d) => ({
    value: d.name, label: `${d.name} (${d.count})`,
  }));
  const selectedDistrict = selectedDivision?.districts.find((d) => d.name === district)
    ?? hierarchy?.divisions.flatMap((d) => d.districts).find((d) => d.name === district);
  const upazilaOptions = (selectedDistrict?.upazilas ?? [])
    .filter((u) => u.name !== 'Not Available')
    .map((u) => ({ value: u.name, label: `${u.name} (${u.count})` }));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Hospital Directory</h1>
      <div className="card grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="block text-xs font-medium text-slate-500 sm:col-span-2 lg:col-span-3">
          Search (name / Bangla name / facility code / hospital head / phone / email)
          <input className="mt-1" value={q} placeholder="e.g. Dhaka Medical, facility code, 02-…"
            onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </label>
        {select('Division (বিভাগ)', division,
          (v) => { setDivision(v); setDistrict(''); setUpazila(''); },
          divisionOptions, 'All divisions')}
        {select('District (জেলা)', district,
          (v) => { setDistrict(v); setUpazila(''); },
          districtOptions,
          division ? `All districts of ${division}` : 'Age division select korun',
          !division)}
        {select('Upazila (উপজেলা)', upazila, setUpazila,
          upazilaOptions,
          district ? `All upazilas of ${district}` : 'Age district select korun',
          !district)}
        {select('Hospital type / category', category, setCategory,
          (filters?.categories ?? []).map((c) => ({ value: c, label: c })))}
        <label className="block text-xs font-medium text-slate-500">Status
          <select className="mt-1" value={active} onChange={(e) => { setActive(e.target.value); setPage(1); }}>
            <option value="">All</option><option value="1">Active</option><option value="0">Inactive</option>
          </select>
        </label>
      </div>
      {error && <ErrorBox message={error} />}
      {!result && !error && <Loading />}
      {result && (
        <>
          <HospitalTable rows={result.data} />
          <Pagination page={page} total={result.total} pageSize={pageSize} onPage={setPage} />
        </>
      )}
    </div>
  );
}
