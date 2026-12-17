/**
 * The id of a request whose answer never arrived. The server may have done it,
 * so trying again must reuse the id, even after leaving the screen or a reload.
 */
const KEEP_MS = 10 * 60 * 1000; // later than this it is a new decision, not a retry

type Held = { id: string; at: number };
const memory = new Map<string, Held>(); // for when the browser refuses storage

function read(key: string): Held | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw !== null) {
      const held = JSON.parse(raw) as Partial<Held> | null;
      if (typeof held?.id === 'string' && typeof held.at === 'number') return held as Held;
    }
  } catch { /* use memory */ }
  return memory.get(key);
}

/** The held id for this key, or a new one, held from now until forgotten. */
export function holdRequestId(key: string): string {
  const held = read(key);
  if (held && Date.now() - held.at < KEEP_MS) return held.id;
  const fresh: Held = { id: crypto.randomUUID(), at: Date.now() };
  memory.set(key, fresh);
  try { sessionStorage.setItem(key, JSON.stringify(fresh)); } catch { /* memory has it */ }
  return fresh.id;
}

/** Only once it is known what happened to it. */
export function forgetRequestId(key: string): void {
  memory.delete(key);
  try { sessionStorage.removeItem(key); } catch { /* ignore */ }
}
