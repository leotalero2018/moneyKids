import { useTranslation } from 'react-i18next';
import { Pig } from './Pig.js';

/**
 * Loading: a bobbing pig in the middle of the space, which a kid who cannot
 * read still understands. The word stays for screen readers (and tests).
 */
export function Spinner() {
  const { t } = useTranslation();
  return (
    <div role="status" className="spinner">
      <span aria-hidden="true" className="spinner-pig"><Pig size={72} label="" /></span>
      <span className="visually-hidden">{t('common.loading')}</span>
    </div>
  );
}
