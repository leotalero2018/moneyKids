import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { collection, doc, query, updateDoc, where } from 'firebase/firestore';
import { useFirebase } from '../../firebase/FirebaseContext.js';
import { useCollection } from '../../hooks/useCollection.js';
import { useKidSession, type Kid } from '../../kid/KidSessionContext.js';
import { ErrorBanner } from '../../components/ErrorBanner.js';
import { Pig } from '../../components/Pig.js';
import { Spinner } from '../../components/Spinner.js';
import { useNarration } from '../../voice/VoiceContext.js';
import { milestoneAvatar, type SpecialAvatarId } from '../../lib/avatars.js';
import { offeredActivities, type OfferedActivity } from '../../lib/offered.js';
import { MapPaths } from '../../map/MapPaths.js';
import { MoreActivities } from '../../map/MoreActivities.js';
import { choosePaths, type PathInvoice } from '../../map/paths.js';
import { levelAt, TrailView } from '../../map/TrailView.js';
import { MapParty } from '../../map/MapParty.js';
import { buildTrail, stepsToMilestone, stopPosition, type TrailInvoice } from '../../map/trail.js';
import { useMapJourney, type Party } from '../../map/useMapJourney.js';
import { useReducedMotion } from '../../map/useReducedMotion.js';
import styles from '../../map/map.module.css';

/** The adventure map: every approved activity is one stop along the trail. */
export function KidMap() {
  const { familyId, kidId, kid, status } = useKidSession();
  if (status !== 'ready' || !kid || !familyId || !kidId) return <div className={styles.screen}><Spinner /></div>;
  return <Journey familyId={familyId} kidId={kidId} kid={kid} />;
}

function Journey({ familyId, kidId, kid }: { familyId: string; kidId: string; kid: Kid }) {
  const { t } = useTranslation();
  const { db } = useFirebase();
  const { ageMode } = useKidSession();
  const teen = ageMode === '12-16';
  const steps = kid.mapSteps ?? 0;
  const reducedMotion = useReducedMotion();
  const { at, hopping, party, dismiss } = useMapJourney({ familyId, kidId, steps, reducedMotion });
  const [error, setError] = useState(false);

  // the same queries as Home, so no new index. The trail does not wait for
  // them (it only gets its colours and the waiting stop); the fork does
  const invoices = useCollection<TrailInvoice & PathInvoice>(
    query(collection(db, `families/${familyId}/invoices`), where('kidId', '==', kidId)),
  );
  const activities = useCollection<OfferedActivity>(
    query(collection(db, `families/${familyId}/activities`), where('active', '==', true)),
  );
  const loaded = !invoices.loading && !activities.loading;
  const paths = useMemo(() => choosePaths(activities.docs, invoices.docs), [activities.docs, invoices.docs]);
  // the gap is there from the start, so nothing jumps when the paths appear
  const forkAfter = steps + 1;
  // a failed read is not "no activities": say so rather than offer too little
  const failed = !!invoices.error || !!activities.error;
  const forking = loaded && !failed && !hopping && !party;
  const [more, setMore] = useState(false);
  // an approval landing now takes over the screen; the list does not come back after it
  useEffect(() => { if (!forking) setMore(false); }, [forking]);
  const stops = useMemo(() => buildTrail(steps, invoices.docs), [steps, invoices.docs]);
  const left = stepsToMilestone(at);
  // the "sent" clip is still playing: the pig must not talk over it
  const justSent = (useLocation().state as { justSent?: boolean } | null)?.justSent === true;

  function wear(avatar: SpecialAvatarId) {
    setError(false);
    // not awaited: offline it only settles once the phone is back online, and
    // the picture already changes here at once
    updateDoc(doc(db, `families/${familyId}/kids/${kidId}`), { avatar }).catch(() => setError(true));
    dismiss();
  }

  return (
    <div className={styles.screen}>
      <div className={styles.top}>
        {!teen && (
          <MapPig
            party={party} left={left} choosing={forking && paths.length > 1}
            auto={ageMode === '5-8' && !hopping && (party !== null || (loaded && !justSent))}
          />
        )}
        <div>
          <h1>{t('map.title')}</h1>
          <p className={styles.left}>
            {teen
              ? t('map.leftLevel', { count: left, level: levelAt(at + left) })
              : t('map.left', { count: left })}
          </p>
          {(error || failed) && <ErrorBanner />}
        </div>
      </div>
      <TrailView
        stops={stops} at={at} avatar={kid.avatar} teen={teen} reducedMotion={reducedMotion} forkAfter={forkAfter}
      >
        {forking && (
          <MapPaths
            paths={paths}
            fromX={stopPosition(forkAfter, stops.length).x} toX={stopPosition(forkAfter + 1, stops.length).x}
            young={ageMode === '5-8'} onMore={() => setMore(true)}
          />
        )}
      </TrailView>
      {forking && more && (
        <MoreActivities
          activities={offeredActivities(activities.docs, invoices.docs)} ideas={kid.ideasEnabled === true}
          onClose={() => setMore(false)}
        />
      )}
      {party && <MapParty party={party} teen={teen} onWear={wear} onClose={dismiss} />}
    </div>
  );
}

/** Near enough to the next chest for the pig to mention it. */
const NEAR = 2;

/**
 * Its own component so that teens, who have no pig, register no line to say.
 * `auto` stays off while the avatar hops and while the paths load, so the pig
 * speaks once instead of cutting itself off.
 */
function MapPig({ party, left, choosing, auto }: {
  party: Party | null; left: number; choosing: boolean; auto: boolean;
}) {
  const { t } = useTranslation();
  // only with someone to show: a welcome has nothing earned yet, and the chests
  // after the last avatar hold no new friend
  const clip = party?.milestones.some((m) => milestoneAvatar(m) !== null)
    ? (party.kind === 'first' ? 'map_first' : 'map_unlock')
    : !party && left <= NEAR ? 'map_chest_near' : choosing ? 'map_choose' : 'map_hop';
  const say = useNarration(clip, { auto });
  return <Pig size={64} label={t('voice.pigReplay')} onTap={say} />;
}
