import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { collection, doc, query, updateDoc, where } from 'firebase/firestore';
import { useFirebase } from '../../firebase/FirebaseContext.js';
import { useCollection } from '../../hooks/useCollection.js';
import { useKidSession, type Kid } from '../../kid/KidSessionContext.js';
import { ErrorBanner } from '../../components/ErrorBanner.js';
import { Pig } from '../../components/Pig.js';
import { Spinner } from '../../components/Spinner.js';
import { useNarration } from '../../voice/VoiceContext.js';
import { milestoneAvatar, type SpecialAvatarId } from '../../lib/avatars.js';
import { levelAt, TrailView } from '../../map/TrailView.js';
import { MapParty } from '../../map/MapParty.js';
import { buildTrail, stepsToMilestone, type TrailInvoice } from '../../map/trail.js';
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

  // the same query as Home, so no new index. Not waited for: it only adds the
  // colours and the waiting stop
  const invoices = useCollection<TrailInvoice>(
    query(collection(db, `families/${familyId}/invoices`), where('kidId', '==', kidId)),
  );
  const stops = useMemo(() => buildTrail(steps, invoices.docs), [steps, invoices.docs]);
  const left = stepsToMilestone(at);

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
        {!teen && <MapPig party={party} left={left} auto={ageMode === '5-8' && !hopping} />}
        <div>
          <h1>{t('map.title')}</h1>
          <p className={styles.left}>
            {teen
              ? t('map.leftLevel', { count: left, level: levelAt(at + left) })
              : t('map.left', { count: left })}
          </p>
          {error && <ErrorBanner />}
        </div>
      </div>
      <TrailView stops={stops} at={at} avatar={kid.avatar} teen={teen} reducedMotion={reducedMotion} />
      {party && <MapParty party={party} teen={teen} onWear={wear} onClose={dismiss} />}
    </div>
  );
}

/** Near enough to the next chest for the pig to mention it. */
const NEAR = 2;

/**
 * Its own component so that teens, who have no pig, register no line to say.
 * `auto` stays off while the avatar hops, so the pig speaks once, on arrival,
 * instead of cutting itself off at every stop.
 */
function MapPig({ party, left, auto }: { party: Party | null; left: number; auto: boolean }) {
  const { t } = useTranslation();
  // only with someone to show: a welcome has nothing earned yet, and the chests
  // after the last avatar hold no new friend
  const clip = party?.milestones.some((m) => milestoneAvatar(m) !== null)
    ? (party.kind === 'first' ? 'map_first' : 'map_unlock')
    : !party && left <= NEAR ? 'map_chest_near' : 'map_hop';
  const say = useNarration(clip, { auto });
  return <Pig size={64} label={t('voice.pigReplay')} onTap={say} />;
}
