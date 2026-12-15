import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/Button.js';
import { Pig } from '../components/Pig.js';
import { useVoice } from '../voice/VoiceContext.js';
import celebrate from '../components/Celebrate.module.css';
import { milestoneAvatar, SPECIAL_AVATARS, type SpecialAvatarId } from '../lib/avatars.js';
import type { Party } from './useMapJourney.js';
import styles from './map.module.css';

const COINS = Array.from({ length: 14 }, (_, i) => i);

/** What a milestone (or the first opening) earned, with a button to wear each avatar. */
export function MapParty({ party, teen, onWear, onClose }: {
  party: Party; teen: boolean; onWear(id: SpecialAvatarId): void; onClose(): void;
}) {
  const { t } = useTranslation();
  // the map has already registered this party's line
  const { replayCurrent } = useVoice();
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => { card.current?.focus(); }, []);

  const avatars = party.milestones.map(milestoneAvatar).filter((id): id is SpecialAvatarId => id !== null);
  const title = party.kind === 'first'
    ? (party.milestones.length > 0 ? 'map.first' : 'map.welcome')
    : teen ? 'map.chestLevel' : avatars.length > 0 ? 'map.unlocked' : 'map.chest';

  return (
    <div className={celebrate.overlay} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      {!teen && (
        <div className={celebrate.coins} aria-hidden="true">
          {COINS.map((i) => <span key={i} className={celebrate.coin} style={{ '--i': i } as React.CSSProperties} />)}
        </div>
      )}
      <div
        ref={card} role="dialog" aria-modal="true" aria-label={t(title)} tabIndex={-1}
        className={`${celebrate.card} ${styles.party}`}
      >
        {!teen && <Pig mood="cheering" size={96} label={t('voice.pigReplay')} onTap={replayCurrent} />}
        <p className={celebrate.title}>{t(title)}</p>
        {avatars.length > 0 && (
          <ul className={styles.earned}>
            {avatars.map((id) => (
              <li key={id}>
                <span aria-hidden="true" className={`${styles.friend} avatar-earned`}>{SPECIAL_AVATARS[id]}</span>
                <span>{t(`avatar.names.${id}`)}</span>
                <Button aria-label={`${t('map.wear')}: ${t(`avatar.names.${id}`)}`} onClick={() => onWear(id)}>
                  {t('map.wear')}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Button variant={avatars.length > 0 ? 'secondary' : 'primary'} onClick={() => onClose()}>{t('map.close')}</Button>
      </div>
    </div>
  );
}
