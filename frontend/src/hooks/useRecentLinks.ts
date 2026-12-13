import { useEffect, useState } from 'react';
import type { ShortUrlResponse } from '../types/api';

const STORAGE_KEY = 'shortly:recent-links';
const MAX_STORED = 20;

// Recent links are device-local and capped at twenty entries.
export function useRecentLinks() {
  const [links, setLinks] = useState<ShortUrlResponse[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const saved: unknown = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(saved)) return [];
      return saved.filter((item): item is ShortUrlResponse =>
        item && ['shortCode', 'longUrl', 'shortUrl', 'createdAt'].every(key => typeof item[key] === 'string')
      ).slice(0, MAX_STORED);
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
    } catch {
      // Storage full or unavailable (e.g. private browsing) — non-fatal,
      // the app still works, it just won't persist across reloads.
    }
  }, [links]);

  function addLink(link: ShortUrlResponse) {
    setLinks((prev) => [link, ...prev.filter((l) => l.shortCode !== link.shortCode)].slice(0, MAX_STORED));
  }

  return { links, addLink };
}