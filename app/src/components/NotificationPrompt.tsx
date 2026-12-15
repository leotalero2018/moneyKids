import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dismissPrompt, promptDismissed } from '../notifications/notifications.js';
import { webPush, type PushClient } from '../notifications/pushClient.js';
import { useNotifications } from '../notifications/useNotifications.js';
import { Button } from './Button.js';
import { Card } from './Card.js';
import { NotificationFailure } from './NotificationFailure.js';

/** In the inbox until notifications are on or the parent says "not now". */
export function NotificationPrompt({ push = webPush }: { push?: PushClient }) {
  const { t } = useTranslation();
  const { state, failure, turningOn, enable } = useNotifications(push);
  const [dismissed, setDismissed] = useState(promptDismissed);
  const [tapped, setTapped] = useState(false);
  // blocked before this visit is a decision already made; blocked by this very
  // tap needs a word, or the card would vanish as if it had worked
  const justBlocked = state === 'blocked' && tapped;
  if (dismissed || !(state === 'off' || state === 'needs-install' || justBlocked)) return null;
  return (
    <Card label={t('notify.promptTitle')}>
      <h2><span aria-hidden="true">🔔</span> {t('notify.promptTitle')}</h2>
      {failure && <NotificationFailure code={failure} />}
      {state === 'off' && (
        <>
          <p><small>{t('notify.help')}</small></p>
          {turningOn && <p role="status"><small>{t('notify.wait')}</small></p>}
          <Button onClick={() => { const done = enable(); setTapped(true); return done; }}>
            {t('notify.turnOn')}
          </Button>
        </>
      )}
      {state === 'needs-install' && <p>{t('notify.install')}</p>}
      {justBlocked && <p>{t('notify.blocked')}</p>}
      <Button variant="secondary" onClick={() => { dismissPrompt(); setDismissed(true); }}>
        {t('notify.notNow')}
      </Button>
    </Card>
  );
}
