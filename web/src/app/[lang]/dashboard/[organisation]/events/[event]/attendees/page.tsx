import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { attendees as getAttendees, event as getEvent, type Attendee } from "@/lib/dashboard";
import { seatText } from "@/lib/seat-map";
import { localeOf } from "../../../../../locale";
import { buttonClass } from "../../../../../styles";
import { Avatar, Badge, ListEmpty, ListPages, ListSearch, PageTitle, listClass, listQuery } from "../../../../ui";

/** Everyone with a ticket for the event, searchable, 50 at a time, and the event's CSV downloads. */
export default async function AttendeesPage({ params, searchParams }: PageProps<"/[lang]/dashboard/[organisation]/events/[event]/attendees">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const a = t.dashboard.attendees;
  const { organisation, event: eventId } = await params;
  const { q, after } = listQuery(await searchParams);
  const [event, page] = await Promise.all([getEvent(lang, organisation, eventId), getAttendees(lang, organisation, eventId, q, after)]);
  const here = `/${lang}/dashboard/${organisation}/events/${eventId}`;
  const time = new Intl.DateTimeFormat(lang, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: event.time_zone });
  const path = `${here}/attendees`;

  return (
    <>
      <div className="flex flex-col gap-2">
        <Link href={here} className="self-start text-sm text-muted transition-colors hover:text-foreground">
          ← {event.name}
        </Link>
        <PageTitle>{a.title}</PageTitle>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <ListSearch t={t} id="attendee-search" path={path} q={q} />
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted">{a.downloads}</span>
          <a href={`${here}/exports/orders.csv`} download className={buttonClass("secondary", "sm")}>
            {a.ordersCsv}
          </a>
          <a href={`${here}/exports/attendees.csv`} download className={buttonClass("secondary", "sm")}>
            {a.attendeesCsv}
          </a>
        </div>
      </div>

      {page.attendees.length === 0 ? (
        <ListEmpty t={t} path={path} q={q} none={a.none} />
      ) : (
        <ul className={listClass}>
          {page.attendees.map((attendee) => (
            <li key={attendee.ticket_id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 ${attendee.status === "cancelled" ? "opacity-60" : ""}`}>
              <Avatar name={attendee.name} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{attendee.name || t.account.erased}</span>
                <span className="truncate text-sm text-muted">{attendee.email}</span>
              </div>
              <Badge>{attendee.ticket_type}</Badge>
              {attendee.seat && (
                <span className="text-sm text-muted">{seatText(t.checkout.seats.seat, t.dashboard.seats.kinds, attendee.seat)}</span>
              )}
              <span className="flex w-full flex-col items-start gap-0.5 pl-14 text-sm sm:w-48 sm:items-end sm:pl-0">
                <Status attendee={attendee} a={a} time={time} />
              </span>
            </li>
          ))}
        </ul>
      )}

      <ListPages t={t} path={path} q={q} after={after} next={page.next} />
    </>
  );
}

function Status({
  attendee,
  a,
  time,
}: {
  attendee: Attendee;
  a: ReturnType<typeof getDictionary>["dashboard"]["attendees"];
  time: Intl.DateTimeFormat;
}) {
  if (attendee.status === "cancelled") return <Badge>{a.cancelled}</Badge>;
  if (!attendee.checked_in_at) return <span className="text-muted">{a.notIn}</span>;
  return (
    <>
      <span className="whitespace-nowrap">
        <Badge tone="success">{a.checkedIn.replace("{time}", time.format(new Date(attendee.checked_in_at)))}</Badge>
      </span>
      {attendee.entrance && <span className="text-muted">{attendee.entrance}</span>}
    </>
  );
}
