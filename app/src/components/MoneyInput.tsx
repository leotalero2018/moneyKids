import { useTranslation } from 'react-i18next';
import { formatMinor, parseMajor } from '@money-kids/shared';
import { useCurrencyAndLocale } from './useCurrency.js';
import styles from './MoneyInput.module.css';

/**
 * A money box: the currency sign in front, the raw major-unit text inside
 * (parsing stays with the caller), and a live preview in the app's one money
 * format, so "5000" is visibly "$ 5.000" before it is saved.
 */
export function MoneyInput({ id, value, onChange, currency }: {
  id: string; value: string; onChange: (text: string) => void; currency: string;
}) {
  const { t } = useTranslation();
  const { locale } = useCurrencyAndLocale();
  const sign = formatMinor(0, currency, locale).replace(/[\d.,\s ]/g, '');
  let preview: string | null = null;
  try {
    const minor = parseMajor(value.replace(/[^\d.,]/g, ''), currency);
    if (minor > 0) preview = formatMinor(minor, currency, locale);
  } catch { /* nothing readable yet */ }
  return (
    <>
      <span className={styles.wrap}>
        <span className={styles.prefix} data-testid="money-prefix" aria-hidden="true">{sign}</span>
        <input id={id} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} />
      </span>
      {preview && (
        <small className={styles.preview} data-testid="money-preview">
          {t('common.showsAs', { amount: preview })}
        </small>
      )}
    </>
  );
}
