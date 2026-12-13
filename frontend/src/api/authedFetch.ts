import { API_BASE_URL } from './config';
import { getToken, clearToken } from './tokenStorage';

// Custom event name, not exported as a magic string elsewhere -- useAuth.ts is the one
// listener (see that file). Using a DOM event rather than a callback prop means EVERY
// caller of authedFetch (ShortenForm via client.ts, Dashboard via authClient.ts, any
// future one) gets consistent "token died mid-session -> drop to login" behavior for free,
// without each component needing its own 401 handling wired through props.
export const UNAUTHORIZED_EVENT = 'auth:unauthorized';

/**
 * Attaches Authorization: Bearer <token> to every request. Used by client.ts for
 * createShortUrl/getUrlStats (both now require auth, since anonymous shortening is
 * disabled) and by authClient.ts for the analytics endpoints -- one implementation
 * instead of two copies that could drift.
 */
export async function authedFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const token = getToken();
  const headers = new Headers(options.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });
  if (res.status === 401) {
    // Token missing/expired/invalid -- clear it AND tell the rest of the app. Without the
    // event, useAuth's isAuthenticated state would stay "true" until the user tried
    // something else that happened to re-check it -- e.g. ShortenForm would show a 401's
    // error text inline but the header would still claim "logged in". The event makes
    // this consistent everywhere a token can go stale: mid-session expiry, a revoked
    // token, clock skew, all of it.
    clearToken();
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  return res;
}