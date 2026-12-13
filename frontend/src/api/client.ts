import type { ShortUrlResponse, UrlStats, ApiError } from '../types/api';
import { API_BASE_URL } from './config';
import { authedFetch } from './authedFetch';

// Re-exported so nothing that already does `import { API_BASE_URL } from './client'`
// breaks -- the value now lives in config.ts (see the comment there for why), but this
// file still owns and re-exports it since it's the file everyone already imports it from.
export { API_BASE_URL };

class ApiRequestError extends Error {
  status: number;
  body: ApiError;

  constructor(status: number, body: ApiError) {
    super(body.message ?? 'Request failed');
    this.status = status;
    this.body = body;
  }
}

export { ApiRequestError };

export async function checkHealth(): Promise<boolean> {
  try {
    // Deliberately plain fetch, not authedFetch -- /health is a public, unauthenticated
    // endpoint by design (App.tsx polls it before the user is necessarily logged in).
    const res = await fetch(`${API_BASE_URL}/health`, { signal: AbortSignal.timeout(5000) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function createShortUrl(longUrl: string, key: string = crypto.randomUUID()): Promise<ShortUrlResponse> {
  // Anonymous shortening is disabled -- authenticate middleware on POST /shorten now
  // returns 401 without a valid token, so this MUST go through authedFetch. Previously
  // this was a plain fetch(); that's the only change in this function's body.
  const res = await authedFetch('/api/v1/shorten', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // A fresh idempotency key per submit — if this exact request gets
      // retried by the browser (e.g. a flaky connection), the backend
      // will safely replay the same result instead of creating a duplicate.
      'Idempotency-Key': key,
    },
    body: JSON.stringify({ longUrl }),
  });

  const body = await res.json();

  if (!res.ok) {
    throw new ApiRequestError(res.status, body as ApiError);
  }

  return body as ShortUrlResponse;
}

export async function getUrlStats(shortCode: string): Promise<UrlStats> {
  // Same reasoning as createShortUrl -- /stats is now behind `authenticate` and an
  // ownership check, so this needs the Authorization header too.
  const res = await authedFetch(`/api/v1/urls/${shortCode}/stats`);
  const body = await res.json();

  if (!res.ok) {
    throw new ApiRequestError(res.status, body as ApiError);
  }

  return body as UrlStats;
}