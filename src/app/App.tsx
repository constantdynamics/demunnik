import { lazy, Suspense, useEffect } from 'react';
import {
  HashRouter,
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { CalendarCheck, LibraryBig, LineChart, Settings as SettingsIcon } from 'lucide-react';
import { useApp } from '../store/app';
import { UpdatePrompt } from './UpdatePrompt';
import { devEnabled } from '../dev/flag';

const DevPanel = lazy(() => import('../dev/DevPanel').then((m) => ({ default: m.DevPanel })));
const Today = lazy(() => import('../features/today/Today'));
const Library = lazy(() => import('../features/library/Library'));
const SongPage = lazy(() => import('../features/library/SongPage'));
const Practice = lazy(() => import('../features/practice/Practice'));
const Playback = lazy(() => import('../features/playback/Playback'));
const ProgressPage = lazy(() => import('../features/progress/ProgressPage'));
const Warmup = lazy(() => import('../features/warmup/Warmup'));
const SettingsPage = lazy(() => import('../features/settings/Settings'));
const About = lazy(() => import('../features/settings/About'));
const Welcome = lazy(() => import('../features/onboarding/Welcome'));
const NewSong = lazy(() => import('../features/import/NewSong'));
const Editor = lazy(() => import('../features/editor/Editor'));

function useTheme() {
  const theme = useApp((s) => s.settings.theme);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'systeem') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme === 'donker' ? 'dark' : 'light');
  }, [theme]);
}

function Shell() {
  const onboarded = useApp((s) => s.settings.onboarded);
  const loc = useLocation();
  if (!onboarded && !loc.pathname.startsWith('/welkom') && !loc.pathname.startsWith('/over'))
    return <Navigate to="/welkom" replace />;
  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col">
      <main className="flex-1 pb-24">
        <Suspense fallback={<p className="p-6 text-ink-2">Laden…</p>}>
          <Outlet />
        </Suspense>
      </main>
      <nav
        aria-label="Hoofdmenu"
        className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface"
      >
        <ul className="mx-auto flex max-w-3xl justify-around">
          {[
            { to: '/', label: 'Vandaag', Icon: CalendarCheck, end: true },
            { to: '/liedjes', label: 'Liedjes', Icon: LibraryBig },
            { to: '/voortgang', label: 'Voortgang', Icon: LineChart },
            { to: '/instellingen', label: 'Instellingen', Icon: SettingsIcon },
          ].map(({ to, label, Icon, end }) => (
            <li key={to} className="flex-1">
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) =>
                  `flex min-h-14 flex-col items-center justify-center gap-0.5 text-sm font-semibold ${isActive ? 'text-accent' : 'text-ink-2'}`
                }
              >
                <Icon aria-hidden size={22} />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export function App() {
  const { ready, load } = useApp();
  useTheme();
  useEffect(() => {
    void load();
  }, [load]);
  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center text-ink-2" role="status">
        De Munnik laadt…
      </div>
    );
  }
  return (
    <HashRouter>
      <Suspense fallback={<p className="p-6 text-ink-2">Laden…</p>}>
        <Routes>
          <Route path="/welkom" element={<Welcome />} />
          <Route path="/oefenen/:songId/:sectionId?" element={<Practice />} />
          <Route path="/terugluisteren/:takeId" element={<Playback />} />
          <Route element={<Shell />}>
            <Route index element={<Today />} />
            <Route path="/liedjes" element={<Library />} />
            <Route path="/liedjes/nieuw" element={<NewSong />} />
            <Route path="/liedjes/:id" element={<SongPage />} />
            <Route path="/liedjes/:id/bewerken" element={<Editor />} />
            <Route path="/voortgang" element={<ProgressPage />} />
            <Route path="/opwarmen" element={<Warmup />} />
            <Route path="/instellingen" element={<SettingsPage />} />
            <Route path="/over" element={<About />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
      {/* The APK has no service worker: a new version is a newer APK, installed over this one. */}
      {import.meta.env.MODE !== 'apk' && <UpdatePrompt />}
      {devEnabled() && (
        <Suspense fallback={null}>
          <DevPanel />
        </Suspense>
      )}
    </HashRouter>
  );
}
