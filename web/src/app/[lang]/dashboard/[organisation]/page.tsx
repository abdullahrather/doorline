import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { canManage, events as getEvents, organisation as getOrganisation, venues as getVenues } from "@/lib/dashboard";
import { localeOf } from "../../locale";
import { buttonClass } from "../../styles";
import { Badge, CalendarTile, Chevron, PageTitle, ReadOnlyNote, formatWhen, listClass, rowLinkClass } from "../ui";

export default async function EventsPage({ params }: PageProps<"/[lang]/dashboard/[organisation]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const { organisation: id } = await params;
  const [organisation, events, venues] = await Promise.all([getOrganisation(lang, id), getEvents(lang, id), getVenues(lang, id)]);
  const venueName = new Map(venues.map((venue) => [venue.id, venue.name]));
  const base = `/${lang}/dashboard/${organisation.id}`;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <PageTitle>{t.dashboard.events.title}</PageTitle>
        {canManage(organisation.role) && (
          <Link href={`${base}/events/new`} className={buttonClass()}>
            {t.dashboard.events.new}
          </Link>
        )}
      </div>
      {!canManage(organisation.role) && <ReadOnlyNote t={t} />}
      {events.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-8 text-center text-muted">{t.dashboard.events.none}</p>
      ) : (
        <ul className={listClass}>
          {events.map((event) => (
            <li key={event.id}>
              <Link href={`${base}/events/${event.id}`} className={rowLinkClass}>
                <CalendarTile iso={event.starts_at} timeZone={event.time_zone} lang={lang} />
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {event.name}
                    <Badge tone={event.status === "published" ? "success" : "muted"}>
                      {t.dashboard.events.status[event.status]}
                    </Badge>
                  </span>
                  <span className="text-sm text-muted">
                    {formatWhen(event.starts_at, event.time_zone, lang)} · {venueName.get(event.venue_id)}
                  </span>
                </span>
                <Chevron />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
