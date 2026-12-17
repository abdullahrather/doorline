import type { Locale } from '@/i18n';

/** An event's start as its venue's clocks show it, such as "Sat, 24 Apr 2027, 17:00". */
export function formatWhen(at: string, timeZone: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(new Date(at));
}
