/** What this device has already told the kid, by id. Newest are kept, so it cannot grow without bound. */
export const MAX_SEEN = 500;

/** string[] when stored, 'none' when no key yet, 'error' when storage throws. */
export function readSeen(key: string): string[] | 'none' | 'error' {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return 'none';
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch { return 'error'; }
}

export function writeSeen(key: string, ids: string[]): void {
  try { localStorage.setItem(key, JSON.stringify(ids.slice(-MAX_SEEN))); } catch { /* not persisted */ }
}
