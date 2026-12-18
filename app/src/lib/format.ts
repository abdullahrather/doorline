import type { Dictionary, Locale } from '@/i18n';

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

/** A seat as printed on the ticket, such as "Stalls · Row C, Seat 12 · Wheelchair space". */
export function seatText(t: Dictionary, seat: { section: string; row: string; number: string; kind?: string }): string {
  const text = t.seat.text.replace('{section}', seat.section).replace('{row}', seat.row).replace('{number}', seat.number);
  const kind = seat.kind === 'wheelchair' || seat.kind === 'companion' ? t.seat.kinds[seat.kind] : undefined;
  return kind ? `${text} · ${kind}` : text;
}
