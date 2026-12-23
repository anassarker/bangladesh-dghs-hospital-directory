import { Suspense, lazy, useEffect, useState } from 'react';
import Home from './pages/Home';
import Directory from './pages/Directory';
import Detail from './pages/Detail';
import Stats from './pages/Stats';
import Browse from './pages/Browse';
const Admin = lazy(() => import('./pages/Admin')); // code-split: pulls in xlsx

// Hash routing: works on Cloudflare Pages/Workers static assets with no
// server rewrite rules, and deep links survive refresh.
function useHashRoute() {
  const [hash, setHash] = useState(location.hash || '#/');
  useEffect(() => {
    const on = () => { setHash(location.hash || '#/'); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export default function App() {
  const hash = useHashRoute();
  const [path, query] = hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query ?? '');
  const hospitalMatch = path.match(/^\/hospital\/(.+)$/);

  // Admin is intentionally not in the public navigation; the panel is
  // reachable only by its direct URL (#/admin) and still requires login.
  const nav = [
    ['#/', 'Home'], ['#/directory', 'Directory'],
    ['#/browse', 'Division / District'], ['#/stats', 'Statistics'],
  ] as const;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <a href="#/" className="flex items-center gap-2 font-bold text-brand-800">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-700 text-white">+</span>
            <span className="hidden sm:inline">Bangladesh DGHS Hospital Directory</span>
            <span className="sm:hidden">DGHS Directory</span>
          </a>
          <nav className="flex gap-1 text-sm">
            {nav.map(([href, label]) => (
              <a key={href} href={href}
                className={`rounded-lg px-3 py-1.5 font-medium hover:bg-brand-50 ${
                  (href === '#/' ? path === '/' : path.startsWith(href.slice(1)))
                    ? 'text-brand-800 underline underline-offset-4' : 'text-slate-600'}`}>
                {label}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        {path === '/' && <Home />}
        {path === '/directory' && <Directory key={hash} initialQ={params.get('q') ?? ''} initialDivision={params.get('division') ?? ''} initialDistrict={params.get('district') ?? ''} initialUpazila={params.get('upazila') ?? ''} />}
        {path === '/browse' && <Browse />}
        {hospitalMatch && <Detail id={decodeURIComponent(hospitalMatch[1])} />}
        {path === '/stats' && <Stats />}
        {path === '/admin' && <Suspense fallback={<p className="py-10 text-center text-slate-500">Loading…</p>}><Admin /></Suspense>}
        {!['/', '/directory', '/browse', '/stats', '/admin'].includes(path) && !hospitalMatch && (
          <p className="py-16 text-center text-slate-500">Page not found. <a className="text-brand-700 underline" href="#/">Go home</a></p>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-4 text-xs text-slate-500">
          Data is collected from official DGHS/MOHFW sources and shown with its source and
          last-verified date. Missing information is displayed as “Not Available”.
          This directory is an information service, not an official DGHS website.
          For emergencies, contact the hospital or national emergency number 999.
        </div>
      </footer>
    </div>
  );
}
