import { useTranslation } from 'react-i18next';
import { useVoice } from '../voice/VoiceContext.js';

export function MuteToggle() {
  const { t } = useTranslation();
  const { muted, setMuted } = useVoice();
  return (
    <button
      type="button"
      aria-label={muted ? t('voice.unmute') : t('voice.mute')}
      aria-pressed={muted}
      onClick={() => setMuted(!muted)}
    >
      <span aria-hidden="true">{muted ? '🔇' : '🔊'}</span>
    </button>
  );
}
