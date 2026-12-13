import { useEffect, useState } from 'react';
import { ShortenForm } from './components/ShortenForm';
import { RecentLinks } from './components/RecentLinks';
import { AuthForm } from './components/AuthForm';
import { Dashboard } from './pages/Dashboard';
import { useRecentLinks } from './hooks/useRecentLinks';
import { useAuth } from './hooks/useAuth';
import { checkHealth } from './api/client';

function App() {
  const { links, addLink } = useRecentLinks();
  const [online, setOnline] = useState<boolean | null>(null);
  const { isAuthenticated, email, logout } = useAuth();
  // 'shorten' = original hero + form + recent links; 'dashboard' = new analytics view.
  const [view, setView] = useState<'shorten' | 'dashboard'>('shorten');

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      const ok = await checkHealth();
      if (!cancelled) setOnline(ok);
    }

    poll();
    const interval = setInterval(poll, 15000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  // Auth gate: nothing below this renders until logged in. Anonymous shortening is no
  // longer supported, so there's no partial/degraded logged-out view to maintain -- just
  // the login/register form on its own. This also re-renders automatically if a token
  // expires mid-session, via useAuth's listener on authedFetch's global 401 event.
  if (!isAuthenticated) {
    return (
      <div className="canvas canvas-centered">
        <div className="brand">
          shortly<span className="brand-mark">.</span>
        </div>
        <AuthForm onSuccess={() => {}} />
      </div>
    );
  }

  return (
    <div className="canvas">
      <header className="header">
        <div className="brand">
          shortly<span className="brand-mark">.</span>
        </div>

        <nav className="view-toggle">
          <button
            className={view === 'shorten' ? 'view-toggle-btn active' : 'view-toggle-btn'}
            onClick={() => setView('shorten')}
          >
            Shorten
          </button>
          <button
            className={view === 'dashboard' ? 'view-toggle-btn active' : 'view-toggle-btn'}
            onClick={() => setView('dashboard')}
          >
            Dashboard
          </button>
        </nav>

        <div className="status">
          <span className={`status-dot ${online === false ? 'offline' : ''}`} />
          {online === null ? 'Checking…' : online ? 'System online' : 'Backend unreachable'}
        </div>

        <div className="account">
          {/* email is only populated right after login/register in this session -- see
              the note in useAuth.ts about JWT decoding being the fix for "populate on
              page refresh" if that gap matters to you. */}
          {email && <span className="account-email">{email}</span>}
          <button className="account-logout" onClick={logout}>
            Log out
          </button>
        </div>
      </header>

      {view === 'dashboard' ? (
        <Dashboard />
      ) : (
        <>
          <main className="hero">
            <p className="eyebrow">Link routing</p>
            <h1 className="headline">
              Route any link. <em>Track every click.</em>
            </h1>
            <p className="subhead">
              Paste a destination URL and get back a short one, backed by Redis caching,
              idempotent writes, and a Kafka-driven click pipeline.
            </p>

            <ShortenForm onCreated={addLink} />
          </main>

          <RecentLinks links={links} />
        </>
      )}
    </div>
  );
}

export default App;