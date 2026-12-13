// Pure storage, deliberately with ZERO imports from the other api/ modules -- this is the
// leaf of the dependency graph that breaks the client.ts <-> authClient.ts cycle.
//
// Token storage: localStorage, same trade-off already accepted in this project for the
// Idempotency-Key generation pattern (client-side, not httpOnly-cookie hardened) --
// consistent with your existing security posture for an interview-prep project, not a
// production auth system. A real production version would use an httpOnly cookie to
// protect against XSS token theft.
const TOKEN_KEY = 'url_shortener_jwt';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

export function isLoggedIn(): boolean {
  return getToken() !== null;
}