import type { ApiError } from '../types/api';
import { API_BASE_URL } from './config';
import { authedFetch } from './authedFetch';
import { ApiRequestError } from './client';
import { setToken } from './tokenStorage';

// Token storage moved to tokenStorage.ts (see that file for why) -- re-exported here so
// useAuth.ts's existing `import * as authApi from './authClient'; authApi.isLoggedIn()`
// etc. keep working unchanged.
export { getToken, setToken, clearToken, isLoggedIn } from './tokenStorage';

interface AuthResponse {
  user: { id: string; email: string; createdAt: string };
  token: string;
}

// register/login now throw the SAME ApiRequestError your client.ts already uses for
// createShortUrl/getUrlStats, instead of a generic Error -- one consistent error shape
// across every API call in the app, not two different conventions.
async function postAuth(path: string, email: string, password: string, name?: string): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, name }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new ApiRequestError(res.status, body as ApiError);
  }
  return body as AuthResponse;
}

export async function register(email: string, password: string, name: string): Promise<AuthResponse> {
  const data = await postAuth('/api/v1/auth/register', email, password, name);
  setToken(data.token);
  return data;
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  const data = await postAuth('/api/v1/auth/login', email, password);
  setToken(data.token);
  return data;
}

// Analytics-specific calls, built on the SHARED authedFetch (authedFetch.ts) -- same
// helper client.ts uses for createShortUrl/getUrlStats, not a separate copy.

export async function fetchAnalyticsSummary(shortCode?: string) {
  const qs = shortCode ? `?shortCode=${encodeURIComponent(shortCode)}` : '';
  const res = await authedFetch(`/api/v1/analytics/summary${qs}`);
  const body = await res.json();
  if (!res.ok) throw new ApiRequestError(res.status, body as ApiError);
  return body;
}

export async function fetchAnalyticsTimeSeries(interval: 'hour' | 'day', shortCode?: string) {
  const params = new URLSearchParams({ interval });
  if (shortCode) params.set('shortCode', shortCode);
  const res = await authedFetch(`/api/v1/analytics/timeseries?${params.toString()}`);
  const body = await res.json();
  if (!res.ok) throw new ApiRequestError(res.status, body as ApiError);
  return body;
}

export async function fetchAnomalies(limit = 50) {
  const res = await authedFetch(`/api/v1/analytics/anomalies?limit=${limit}`);
  const body = await res.json();
  if (!res.ok) throw new ApiRequestError(res.status, body as ApiError);
  return body;
}