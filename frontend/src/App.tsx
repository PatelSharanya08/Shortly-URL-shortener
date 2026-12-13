import { useEffect, useState } from 'react';
import { ShortenForm } from './components/ShortenForm';
import { RecentLinks } from './components/RecentLinks';
import { AuthForm } from './components/AuthForm';
import { Management } from './pages/Management';
import { Dashboard } from './pages/Dashboard';
import { useRecentLinks } from './hooks/useRecentLinks';
import { useAuth } from './hooks/useAuth';
import { checkHealth } from './api/client';

function App() {
  const [logoutError, setLogoutError] = useState('');

  const [online, setOnline] = useState<boolean | null>(null);
  const { isAuthenticated, profileError, email, logout, login, register } = useAuth();
  // 'shorten' = original hero + form + recent links; 'dashboard' = new analytics view.
  const [view, setView] = useState<'shorten' | 'dashboard' | 'management'>('management');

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
        <AuthForm login={login} register={register} />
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
          <button className="view-toggle-btn" onClick={() => setView('management')}>
            Workspaces
          </button>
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
          {profileError && <span role="alert">{profileError}</span>}
          {email && <span className="account-email">{email}</span>}
          <button
            className="account-logout"
            onClick={() =>
              logout().catch(() => setLogoutError('Logout failed. Check the connection and retry.'))
            }
          >
            Log out
          </button>
          {logoutError && <span role="alert">{logoutError}</span>}
        </div>
      </header>

      {view === 'management' ? (
        <Management />
      ) : view === 'dashboard' ? (
        <Dashboard />
      ) : (
        <PersonalLinks key={email ?? ''} email={email} />
      )}
    </div>
  );
}

function PersonalLinks({ email }: { email: string | null }) {
  const { links, addLink } = useRecentLinks(email);
  return (
    <>
      <main className="hero">
        <p className="eyebrow">Link routing</p>
        <h1 className="headline">
          Route any link. <em>Track every click.</em>
        </h1>
        <p className="subhead">
          Paste a destination URL and get back a short one, backed by Redis caching, idempotent
          writes, and a Kafka-driven click pipeline.
        </p>

        <ShortenForm onCreated={addLink} />
      </main>

      <RecentLinks links={links} />
    </>
  );
}
export default App;
