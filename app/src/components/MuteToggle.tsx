import { useTranslation } from 'react-i18next';
import { useVoice } from '../voice/VoiceContext.js';
import { READ_FIRST_OFF } from '../voice/ReadFirst.js';

export function MuteToggle() {
  const { t } = useTranslation();
  const { muted, setMuted } = useVoice();
  return (
    <button
      type="button"
      aria-label={muted ? t('voice.unmute') : t('voice.mute')}
      aria-pressed={muted}
      onClick={() => setMuted(!muted)}
      {...READ_FIRST_OFF}
    >
      <span aria-hidden="true">{muted ? '🔇' : '🔊'}</span>
    </button>
  );
}
