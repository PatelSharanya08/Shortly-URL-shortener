import { useState, useCallback, useEffect } from 'react';
import * as authApi from '../api/authClient';
import { UNAUTHORIZED_EVENT } from '../api/authedFetch';

export function useAuth() {
  const [isAuthenticated, setIsAuthenticated] = useState(authApi.isLoggedIn());
  // KNOWN GAP: email is only set here right after login/register. On a page refresh with
  // an already-valid token in storage, isAuthenticated correctly starts true, but email
  // starts null (App.tsx guards the display for this). Fix, if you want it: decode the
  // JWT payload client-side (it's not encrypted, just signed -- reading the email claim
  // needs no secret) and seed email from that on mount, instead of leaving it blank until
  // the next login.
  const [email, setEmail] = useState<string | null>(null);

  const login = useCallback(async (emailInput: string, password: string) => {
    const data = await authApi.login(emailInput, password);
    setIsAuthenticated(true);
    setEmail(data.user.email);
  }, []);

  const register = useCallback(async (emailInput: string, password: string) => {
    const data = await authApi.register(emailInput, password);
    setIsAuthenticated(true);
    setEmail(data.user.email);
  }, []);

  const logout = useCallback(() => {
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

  return { isAuthenticated, email, login, register, logout };
}