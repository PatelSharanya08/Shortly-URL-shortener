import { authedFetch } from './authedFetch';
export interface RecordData {
  id: string;
  name: string;
  [field: string]: string;
}
export async function business<T = RecordData>(
  path: string,
  method = 'GET',
  data?: unknown,
): Promise<T> {
  const csv = typeof data === 'string';
  const res = await authedFetch('/api/v1/workspaces' + path, {
    method,
    headers: data === undefined ? {} : { 'Content-Type': csv ? 'text/csv' : 'application/json' },
    body: data === undefined ? undefined : csv ? data : JSON.stringify(data),
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json();
  if (!res.ok) throw new Error(body.message ?? 'Request failed');
  return body;
}
