import { useTranslation } from 'react-i18next';
import { webPush, type PushClient } from '../notifications/pushClient.js';
import { useNotifications } from '../notifications/useNotifications.js';
import { Button } from './Button.js';
import { Card } from './Card.js';
import { NotificationFailure } from './NotificationFailure.js';

/** Always in Ajustes, whatever this phone can do: it says why when it cannot. */
export function NotificationSettings({ push = webPush }: { push?: PushClient }) {
  const { t } = useTranslation();
  const { state, failure, turningOn, enable, disable } = useNotifications(push, { renew: true });
  return (
    <Card label={t('notify.title')}>
      <h2>{t('notify.title')}</h2>
      {failure && <NotificationFailure code={failure} />}
      {state === 'off' && (
        <>
          <p><small>{t('notify.help')}</small></p>
          {turningOn && <p role="status"><small>{t('notify.wait')}</small></p>}
          <Button onClick={enable}>{t('notify.turnOn')}</Button>
        </>
      )}
      {state === 'on' && (
        <>
          <p role="status"><span aria-hidden="true">🔔</span> {t('notify.on')}</p>
          <Button variant="secondary" onClick={disable}>{t('notify.turnOff')}</Button>
        </>
      )}
      {state === 'blocked' && <p>{t('notify.blocked')}</p>}
      {state === 'needs-install' && <p>{t('notify.install')}</p>}
      {state === 'unsupported' && <p>{t('notify.unsupported')}</p>}
    </Card>
  );
}
