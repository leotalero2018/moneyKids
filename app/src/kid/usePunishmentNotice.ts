import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, query, where, type Timestamp } from 'firebase/firestore';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { useCollection } from '../hooks/useCollection.js';
import { nextNotice, type PunishmentEntry } from '../lib/punishments.js';
import { readSeen, writeSeen } from './seenIds.js';

/** On a device with no record yet, anything older than this is history, not news. */
const NEWS_MS = 7 * 24 * 60 * 60 * 1000;

type Raw = Omit<PunishmentEntry, 'at'> & { at: Timestamp | null };

/** The kid's punishments and their returns, in no particular order. */
export function usePunishments(familyId: string | null, kidId: string | null): {
  entries: PunishmentEntry[]; loading: boolean; error: Error | null; fromCache: boolean;
} {
  const { db } = useFirebase();
  // equality filters only, sorted on the phone: needs no composite index. The
  // kidId one is required, or the rules deny the whole read
  const { docs, loading, error, fromCache } = useCollection<Raw>(
    familyId && kidId
      ? query(
          collection(db, `families/${familyId}/ledger`),
          where('kidId', '==', kidId), where('type', 'in', ['punishment', 'punishment-undo']),
        )
      : null,
    { includeMetadataChanges: true }, // a cached list may be empty or partial
  );
  const entries = useMemo(
    () => docs.map((d) => ({ ...d, at: d.at ? d.at.toDate() : new Date() })), [docs],
  );
  return { entries, loading, error, fromCache };
}

/** What the kid has not been told yet, one at a time. */
export function usePunishmentNotice(familyId: string | null, kidId: string | null): {
  notice: PunishmentEntry | null; loading: boolean; dismiss(): void;
} {
  const { entries, loading, error, fromCache } = usePunishments(familyId, kidId);
  const key = familyId && kidId ? `mk.punishments.${familyId}.${kidId}` : null;
  const [held, setHeld] = useState<{ key: string; ids: string[] } | null>(null);
  const seen = held && held.key === key ? held.ids : null;

  useEffect(() => {
    if (loading || error || !key || seen) return;
    const stored = readSeen(key);
    if (Array.isArray(stored)) { setHeld({ key, ids: stored }); return; }
    if (fromCache) return; // only the server knows the whole history
    const ids = entries.filter((e) => Date.now() - e.at.getTime() > NEWS_MS).map((e) => e.id);
    writeSeen(key, ids);
    setHeld({ key, ids }); // kept here too: storage may refuse it
  }, [loading, error, key, seen, fromCache, entries]);

  const notice = useMemo(() => (seen ? nextNotice(entries, seen) : null), [entries, seen]);

  const dismiss = useCallback(() => {
    if (!key || !seen || !notice) return;
    const ids = [...seen, notice.id];
    writeSeen(key, ids);
    setHeld({ key, ids });
  }, [key, seen, notice]);

  return { notice, loading: loading || (key !== null && !seen && !error && !fromCache), dismiss };
}
