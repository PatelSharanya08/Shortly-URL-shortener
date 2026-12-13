// Extracted from client.ts's top-level const so both client.ts and authClient.ts (and
// authedFetch.ts) can import it without either of THEM importing each other -- avoids a
// circular dependency now that client.ts needs an auth helper and authClient.ts needs the
// base URL.
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;