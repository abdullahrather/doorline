import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { formatPrice } from "@/lib/money";
import type { PublicEventSummary } from "@/lib/public";
import { CardLink, CardPoster } from "./card-link";
import { CalendarTile, formatWhen } from "./dashboard/ui";

/** Where an event poster's glows sit: the same for an event every time, different between events. */
export function posterGlow(slug: string): { x: number; y: number } {
  let hash = 0;
  for (const char of slug) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return { x: 15 + (hash % 70), y: 10 + ((hash >>> 8) % 60) };
}

/** The night poster behind an event's name, with mint and green glows placed by its address. */
export function posterBackground(slug: string): string {
  const { x, y } = posterGlow(slug);
  return `radial-gradient(60% 80% at ${x}% ${y}%, rgb(52 211 153 / 0.45), transparent 70%), radial-gradient(50% 70% at ${100 - x}% ${100 - y}%, rgb(21 128 61 / 0.6), transparent 70%), #0b1220`;
}

/** The lowest ticket price, or that it's free. */
export function priceFrom(t: Dictionary, lang: Locale, minor: number, currency: string): string {
  return minor === 0 ? t.home.free : t.home.from.replace("{price}", formatPrice(minor, currency, lang));
}

export function EventCard({ t, lang, event }: { t: Dictionary; lang: Locale; event: PublicEventSummary }) {
  return (
    <li>
      <CardLink
        href={`/${lang}/events/${event.slug}`}
        className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-pop"
      >
        <CardPoster className="relative h-36 overflow-hidden" style={{ background: posterBackground(event.slug) }}>
          <div
            aria-hidden
            className="absolute inset-0 opacity-[0.08] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:24px_24px] transition-transform duration-500 group-hover:scale-110"
          />
          <div className="absolute bottom-4 left-4">
            <CalendarTile iso={event.starts_at} timeZone={event.time_zone} lang={lang} />
          </div>
        </CardPoster>
        <div className="flex flex-1 flex-col gap-2 p-5">
          <p className="font-display text-lg leading-snug font-bold tracking-tight">{event.name}</p>
          <p className="text-sm text-muted">{formatWhen(event.starts_at, event.time_zone, lang)}</p>
          <p className="text-sm text-muted">
            {event.venue.name}, {event.venue.city}
          </p>
          <div className="mt-auto flex items-center justify-between gap-3 pt-3">
            <span className="truncate text-xs text-muted">{event.organisation_name}</span>
            <span className="shrink-0 rounded-full bg-success-bg px-3 py-1 text-sm font-medium text-success-fg tabular-nums">
              {priceFrom(t, lang, event.price_from_minor, event.currency)}
            </span>
          </div>
        </div>
      </CardLink>
    </li>
  );
}
