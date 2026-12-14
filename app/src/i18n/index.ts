import { getLocales } from 'expo-localization';

import de from './de';
import en, { type Dictionary } from './en';

export type Locale = 'en' | 'de';

/** The phone's language, when Doorline speaks it; English otherwise. */
export function deviceLocale(): Locale {
  return getLocales()[0]?.languageCode === 'de' ? 'de' : 'en';
}

export function dictionary(locale: Locale): Dictionary {
  return locale === 'de' ? de : en;
}

export type { Dictionary };
