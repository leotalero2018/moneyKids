import { useTranslation } from 'react-i18next';
import { collection, query, where } from 'firebase/firestore';
import { db } from '../firebase.js';
import { useCollection } from '../hooks/useCollection.js';
import { useSession } from '../session/SessionContext.js';
import { whatsappLink } from '../lib/shareInvoice.js';
import styles from './ShareInvoice.module.css';

/**
 * Asks the other parent to review an invoice. The link gives no access by
 * itself: only a signed-in parent of this family can open the invoice. With no
 * other parent (or while that is unknown) there is nobody to ask, so nothing shows.
 */
export function ShareInvoice({ invoiceId, kidName, title, amount }: {
  invoiceId: string; kidName: string; title: string; amount: number;
}) {
  const { t } = useTranslation();
  const { family, user } = useSession();
  const parents = useCollection(
    family ? query(collection(db, `families/${family.id}/members`), where('role', '==', 'parent')) : null,
  );
  if (!family || !kidName || !parents.docs.some((p) => p.id !== user?.uid)) return null;
  return (
    <a
      className={styles.share} target="_blank" rel="noreferrer"
      href={whatsappLink({
        kidName, title, amount, currency: family.currency, language: family.language,
        origin: window.location.origin, invoiceId,
      })}
    >
      <span aria-hidden="true">💬</span> {t('review.share.button')}
    </a>
  );
}
