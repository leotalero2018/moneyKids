import i18next, { type i18n } from 'i18next';
import { initReactI18next } from 'react-i18next';
import es from './es.json';
import en from './en.json';

export type Language = 'es' | 'en';

export async function initI18n(language: Language): Promise<i18n> {
  if (!i18next.isInitialized) {
    await i18next.use(initReactI18next).init({
      resources: { es: { translation: es }, en: { translation: en } },
      lng: language,
      fallbackLng: 'es',
      interpolation: { escapeValue: false },
      // a missing key must be loud in development, never silently blank
      returnEmptyString: false,
    });
  } else if (i18next.language !== language) {
    await i18next.changeLanguage(language);
  }
  return i18next;
}

const LANGUAGE_KEY = 'mk.language';

/**
 * The language chosen on this device, or Spanish. Per device on purpose: a
 * parent's phone and a kid's tablet in one family can reasonably differ.
 */
export function savedLanguage(): Language {
  try {
    return localStorage.getItem(LANGUAGE_KEY) === 'en' ? 'en' : 'es';
  } catch {
    return 'es'; // private mode: storage unavailable
  }
}

export function saveLanguage(language: Language): void {
  try { localStorage.setItem(LANGUAGE_KEY, language); } catch { /* private mode: not persisted */ }
}
