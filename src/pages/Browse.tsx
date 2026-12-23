import { useEffect, useState } from 'react';
import { api } from '../api';
import { ErrorBox, Loading } from '../components/ui';

interface Upazila { name: string; count: number }
interface District { name: string; count: number; upazilas: Upazila[] }
interface Division { name: string; count: number; districts: District[] }

const dirLink = (params: Record<string, string>) =>
  '#/directory?' + new URLSearchParams(params).toString();

// Browse hospitals by administrative area:
// Division -> District -> Upazila, each level showing its hospital count
// and linking to the directory filtered to that area.
export default function Browse() {
  const [divisions, setDivisions] = useState<Division[] | null>(null);
  const [error, setError] = useState('');
  const [openDiv, setOpenDiv] = useState<string>('');
  const [openDist, setOpenDist] = useState<string>('');

  useEffect(() => {
    api<{ divisions: Division[] }>('/api/meta/hierarchy')
      .then((d) => setDivisions(d.divisions))
      .catch((e) => setError((e as Error).message));
  }, []);

  if (error) return <ErrorBox message={error} />;
  if (!divisions) return <Loading />;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Browse by Division / District / Upazila</h1>
      <p className="text-sm text-slate-500">
        বিভাগ → জেলা → উপজেলা অনুযায়ী হাসপাতাল দেখুন। যেকোনো এলাকায় ক্লিক করলে
        সেই এলাকার হাসপাতালের তালিকা খুলবে।
      </p>
      {divisions.map((div) => (
        <div key={div.name} className="card !p-0 overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-3">
            <button
              className="flex items-center gap-2 text-left font-semibold text-brand-800"
              onClick={() => { setOpenDiv(openDiv === div.name ? '' : div.name); setOpenDist(''); }}
            >
              <span>{openDiv === div.name ? '▾' : '▸'}</span>
              {div.name} Division
              <span className="text-xs font-normal text-slate-500">
                ({div.districts.length} districts)
              </span>
            </button>
            <a className="badge shrink-0 hover:underline" href={dirLink({ division: div.name })}>
              {div.count} hospitals
            </a>
          </div>

          {openDiv === div.name && (
            <div className="border-t border-slate-100">
              {div.districts.map((dist) => {
                const key = `${div.name}/${dist.name}`;
                return (
                  <div key={key} className="border-b border-slate-50 last:border-0">
                    <div className="flex items-center justify-between gap-2 px-4 py-2 pl-8">
                      <button
                        className="flex items-center gap-2 text-left font-medium"
                        onClick={() => setOpenDist(openDist === key ? '' : key)}
                      >
                        <span>{openDist === key ? '▾' : '▸'}</span>
                        {dist.name} District
                        <span className="text-xs font-normal text-slate-500">
                          ({dist.upazilas.length} upazilas)
                        </span>
                      </button>
                      <a className="badge shrink-0 hover:underline"
                        href={dirLink({ division: div.name, district: dist.name })}>
                        {dist.count} hospitals
                      </a>
                    </div>

                    {openDist === key && (
                      <ul className="pb-2">
                        {dist.upazilas.map((up) => (
                          <li key={up.name}
                            className="flex items-center justify-between gap-2 px-4 py-1.5 pl-14 text-sm">
                            {up.name === 'Not Available' ? (
                              <span className="text-slate-400">Upazila: Not Available</span>
                            ) : (
                              <a className="text-brand-700 hover:underline"
                                href={dirLink({ division: div.name, district: dist.name, upazila: up.name })}>
                                {up.name} Upazila
                              </a>
                            )}
                            <span className="badge shrink-0">{up.count}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
