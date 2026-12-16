import { useTranslation } from 'react-i18next';
import { ErrorBanner } from './ErrorBanner.js';

/** What to try, and the code of the step that failed: a phone has no console to look at. */
export function NotificationFailure({ code }: { code: string }) {
  const { t } = useTranslation();
  const key = code === 'permission-timeout' ? 'notify.permissionTimeout'
    : code === 'phone-timeout' ? 'notify.phoneTimeout' : 'notify.failed';
  return <ErrorBanner message={`${t(key)} (${code})`} />;
}
