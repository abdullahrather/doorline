import Link from "next/link";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import {
  canManage,
  event as getEvent,
  organisation as getOrganisation,
  venues as getVenues,
  type EventDetail,
  type TicketType,
} from "@/lib/dashboard";
import { formatPrice, fromMinor } from "@/lib/money";
import { deleteEvent, deleteTicketType } from "@/lib/organisers";
import { utcToZoned } from "@/lib/zoned-time";
import { localeOf } from "../../../../locale";
import { ActionButton, EventForm, PublishForm, TicketTypeForm } from "../../../forms";
import { Badge, PageTitle, ReadOnlyNote, Section, currencyOptions, formatWhen, timeZoneOptions } from "../../../ui";

export default async function EventPage({ params }: PageProps<"/[lang]/dashboard/[organisation]/events/[event]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const { organisation: organisationId, event: eventId } = await params;
  const [organisation, event, venues] = await Promise.all([
    getOrganisation(lang, organisationId),
    getEvent(lang, organisationId, eventId),
    getVenues(lang, organisationId),
  ]);
  const manage = canManage(organisation.role);
  const venue = venues.find((v) => v.id === event.venue_id);
  const ids = { lang, organisation: organisation.id, event: event.id };
  return (
    <>
      <div className="flex flex-col gap-2">
        <Link href={`/${lang}/dashboard/${organisation.id}`} className="text-sm text-muted hover:underline">
          {t.dashboard.events.back}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <PageTitle>{event.name}</PageTitle>
          <Badge tone={event.status === "published" ? "success" : "muted"}>{t.dashboard.events.status[event.status]}</Badge>
        </div>
        <p className="text-muted">
          {formatWhen(event.starts_at, event.time_zone, lang)} – {formatWhen(event.ends_at, event.time_zone, lang)}
          {venue && ` · ${venue.name}, ${venue.city}`}
        </p>
      </div>
      {!manage && <ReadOnlyNote t={t} />}
      {manage && event.status === "draft" && (
        <div className="max-w-xl">
          <PublishForm t={t} lang={lang} organisation={organisation.id} event={event.id} />
        </div>
      )}

      <Section title={t.dashboard.ticketTypes.title}>
        {event.ticket_types.length === 0 ? (
          <p className="text-muted">{t.dashboard.ticketTypes.none}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {event.ticket_types.map((ticketType) => (
              <li key={ticketType.id} className="flex flex-col gap-2 py-3">
                <TicketTypeSummary t={t} lang={lang} event={event} ticketType={ticketType} />
                {manage && (
                  <details className="flex flex-col gap-3">
                    <summary className="cursor-pointer text-sm font-medium text-primary">{t.dashboard.edit}</summary>
                    <div className="flex max-w-xl flex-col gap-4 pt-3">
                      <TicketTypeForm
                        t={t}
                        lang={lang}
                        organisation={organisation.id}
                        event={event.id}
                        timeZone={event.time_zone}
                        currency={event.currency}
                        ticketType={{
                          id: ticketType.id,
                          name: ticketType.name,
                          description: ticketType.description,
                          price: fromMinor(ticketType.price_minor, event.currency),
                          quantity: String(ticketType.quantity),
                          max_per_order: String(ticketType.max_per_order),
                          sales_start: ticketType.sales_start ? utcToZoned(ticketType.sales_start, event.time_zone) : "",
                          sales_end: ticketType.sales_end ? utcToZoned(ticketType.sales_end, event.time_zone) : "",
                        }}
                      />
                      <ActionButton
                        action={deleteTicketType}
                        fields={{ ...ids, ticket_type: ticketType.id }}
                        label={t.dashboard.delete}
                        confirm={t.dashboard.confirmDelete}
                        danger
                      />
                    </div>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
        {manage && (
          <details className="flex flex-col gap-3" open={event.ticket_types.length === 0}>
            <summary className="cursor-pointer font-medium text-primary">{t.dashboard.ticketTypes.add}</summary>
            <div className="max-w-xl pt-3">
              <TicketTypeForm
                t={t}
                lang={lang}
                organisation={organisation.id}
                event={event.id}
                timeZone={event.time_zone}
                currency={event.currency}
              />
            </div>
          </details>
        )}
      </Section>

      {manage && (
        <Section title={t.dashboard.events.details}>
          <div className="max-w-xl">
            <EventForm
              t={t}
              lang={lang}
              organisation={organisation.id}
              event={{
                id: event.id,
                name: event.name,
                description: event.description,
                venue_id: event.venue_id,
                starts_at: utcToZoned(event.starts_at, event.time_zone),
                ends_at: utcToZoned(event.ends_at, event.time_zone),
                time_zone: event.time_zone,
                currency: event.currency,
              }}
              venues={venues.map((v) => ({ value: v.id, label: `${v.name}, ${v.city}` }))}
              timeZones={timeZoneOptions(event.time_zone)}
              currencies={currencyOptions(lang, event.currency)}
            />
          </div>
        </Section>
      )}
      {!manage && event.description && <p className="whitespace-pre-line">{event.description}</p>}

      {manage && event.status === "draft" && (
        <ActionButton
          action={deleteEvent}
          fields={ids}
          label={t.dashboard.events.deleteDraft}
          confirm={t.dashboard.confirmDelete}
          danger
        />
      )}
    </>
  );
}

function TicketTypeSummary({
  t,
  lang,
  event,
  ticketType,
}: {
  t: Dictionary;
  lang: Locale;
  event: EventDetail;
  ticketType: TicketType;
}) {
  const tt = t.dashboard.ticketTypes;
  const price = ticketType.price_minor === 0 ? tt.free : formatPrice(ticketType.price_minor, event.currency, lang);
  const start = ticketType.sales_start ? formatWhen(ticketType.sales_start, event.time_zone, lang) : tt.salesOpen;
  const end = ticketType.sales_end ? formatWhen(ticketType.sales_end, event.time_zone, lang) : tt.salesClose;
  return (
    <div className="flex flex-col gap-0.5">
      <p className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{ticketType.name}</span>
        <span className="font-medium">{price}</span>
      </p>
      {ticketType.description && <p className="text-sm text-muted">{ticketType.description}</p>}
      <p className="text-sm text-muted">
        {tt.quantity.replace("{count}", ticketType.quantity.toLocaleString(lang))} ·{" "}
        {tt.perOrder.replace("{count}", String(ticketType.max_per_order))}
      </p>
      <p className="text-sm text-muted">{tt.sales.replace("{start}", start).replace("{end}", end)}</p>
    </div>
  );
}
