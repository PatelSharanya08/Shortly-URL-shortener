import { useState, useCallback, useEffect } from 'react';
import * as authApi from '../api/authClient';
import { authedFetch, UNAUTHORIZED_EVENT } from '../api/authedFetch';

export function useAuth() {
  const [isAuthenticated, setIsAuthenticated] = useState(authApi.isLoggedIn());
  const [email, setEmail] = useState<string | null>(null);

  const [profileError, setProfileError] = useState('');
  useEffect(() => {
    setProfileError('');
    if (!isAuthenticated) return;
    let active = true;
    authedFetch('/api/v1/auth/me')
      .then(async (res) => {
        if (!res.ok) throw new Error('Could not load profile');
        const user = await res.json();
        if (active) setEmail(user.email);
      })
      .catch(() => {
        if (active) setProfileError('Profile unavailable');
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const login = useCallback(async (emailInput: string, password: string) => {
    const data = await authApi.login(emailInput, password);
    setIsAuthenticated(true);
    setEmail(data.user.email);
  }, []);

  const register = useCallback(async (emailInput: string, password: string, name: string) => {
    const data = await authApi.register(emailInput, password, name);
    setIsAuthenticated(true);
    setEmail(data.user.email);
  }, []);

  const logout = useCallback(async () => {
    const res = await authedFetch('/api/v1/auth/logout', { method: 'POST' });
    if (!res.ok && res.status !== 401) throw new Error('Logout failed. Please retry.');
    authApi.clearToken();
    setIsAuthenticated(false);
    setEmail(null);
  }, []);

  // Listens for authedFetch.ts's global 401 event -- any request anywhere in the app
  // (shortening a link, loading the dashboard, anything) that comes back 401 drops the
  // user to the login screen immediately, instead of leaving the header showing "logged
  // in" while individual components separately fail.
  useEffect(() => {
    function handleUnauthorized() {
      setIsAuthenticated(false);
      setEmail(null);
    }
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
  }, []);

  return { isAuthenticated, profileError, email, login, register, logout };
}
