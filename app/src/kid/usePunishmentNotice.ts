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
  notice: PunishmentEntry | null; loading: boolean;
  /** the notice is on screen: if it is returned before they close it, they must hear that too */
  markShown(): void;
  dismiss(): void;
} {
  const { entries, loading, error, fromCache } = usePunishments(familyId, kidId);
  const key = familyId && kidId ? `mk.punishments.${familyId}.${kidId}` : null;
  const [state, setState] = useState<{ key: string; seen: string[]; shown: string[] } | null>(null);
  const held = state && state.key === key ? state : null;

  useEffect(() => {
    if (loading || error || !key || held) return;
    const stored = readSeen(key);
    const onScreen = readSeen(`${key}.shown`);
    const shown = Array.isArray(onScreen) ? onScreen : [];
    if (Array.isArray(stored)) { setState({ key, seen: stored, shown }); return; }
    if (fromCache) return; // only the server knows the whole history
    const seen = entries.filter((e) => Date.now() - e.at.getTime() > NEWS_MS).map((e) => e.id);
    writeSeen(key, seen);
    setState({ key, seen, shown }); // kept here too: storage may refuse it
  }, [loading, error, key, held, fromCache, entries]);

  const notice = useMemo(() => (held ? nextNotice(entries, held.seen, held.shown) : null), [entries, held]);

  const markShown = useCallback(() => {
    if (!held || !notice || held.shown.includes(notice.id)) return;
    const shown = [...held.shown, notice.id];
    writeSeen(`${held.key}.shown`, shown);
    setState({ ...held, shown });
  }, [held, notice]);

  const dismiss = useCallback(() => {
    if (!held || !notice) return;
    const seen = [...held.seen, notice.id];
    writeSeen(held.key, seen);
    setState({ ...held, seen });
  }, [held, notice]);

  return { notice, loading: loading || (key !== null && !held && !error && !fromCache), markShown, dismiss };
}
