import Link from "next/link";
import { Suspense } from "react";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { locales, type Locale } from "@/i18n/locales";
import {
  canManage,
  checkInCounts as getCheckInCounts,
  entrances as getEntrances,
  event as getEvent,
  eventMessages as getEventMessages,
  eventReport as getEventReport,
  eventTranslations as getEventTranslations,
  eventOrders as getEventOrders,
  orderChecks as getOrderChecks,
  organisation as getOrganisation,
  promoCodes as getPromoCodes,
  venues as getVenues,
  sections as getSections,
  type CheckInCounts,
  type Entrance,
  type EventDetail,
  type EventMessage,
  type EventOrder,
  type EventTranslation,
  type PromoCode,
  type TicketType,
} from "@/lib/dashboard";
import { aiAvailable } from "@/lib/public";
import { formatPrice, fromMinor } from "@/lib/money";
import { deleteEntrance, deleteEvent, deleteTicketType, endPromoCode } from "@/lib/organisers";
import { fromPpm } from "@/lib/tax";
import { utcToZoned } from "@/lib/zoned-time";
import { localeOf } from "../../../../locale";
import { Reports } from "./reports";
import { ActionButton, EntranceForm, EventMessageForm, EventForm, ExplainOrdersForm, PromoCodeForm, PublishForm, RefundForm, TicketTypeForm, TranslationForm } from "../../../forms";
import { Avatar, Badge, Disclosure, PageTitle, ReadOnlyNote, Section, currencyOptions, formatWhen, orderTotals, timeZoneOptions } from "../../../ui";

export default async function EventPage({ params }: PageProps<"/[lang]/dashboard/[organisation]/events/[event]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const { organisation: organisationId, event: eventId } = await params;
  const [organisation, event, venues, orders, codes, entrances, counts, report, messages, translations, ai] = await Promise.all([
    getOrganisation(lang, organisationId),
    getEvent(lang, organisationId, eventId),
    getVenues(lang, organisationId),
    getEventOrders(lang, organisationId, eventId),
    getPromoCodes(lang, organisationId, eventId),
    getEntrances(lang, organisationId, eventId),
    getCheckInCounts(lang, organisationId, eventId),
    getEventReport(lang, organisationId, eventId),
    getEventMessages(lang, organisationId, eventId),
    getEventTranslations(lang, organisationId, eventId),
    aiAvailable(),
  ]);
  const manage = canManage(organisation.role);
  const venue = venues.find((v) => v.id === event.venue_id);
  const sections = await getSections(lang, organisationId, event.venue_id);
  const sectionOptions = sections.map((s) => ({ value: s.id, label: s.name }));
  const ids = { lang, organisation: organisation.id, event: event.id };
  return (
    <>
      <div className="flex flex-col gap-2">
        <Link href={`/${lang}/dashboard/${organisation.id}`} className="self-start text-sm text-muted transition-colors hover:text-foreground">
          ← {t.dashboard.events.back}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <PageTitle>{event.name}</PageTitle>
          <Badge tone={event.status === "published" ? "success" : "muted"}>{t.dashboard.events.status[event.status]}</Badge>
        </div>
        <p className="text-muted">
          {formatWhen(event.starts_at, event.time_zone, lang)} – {formatWhen(event.ends_at, event.time_zone, lang)}
          {venue && ` · ${venue.name}, ${venue.city}`}
        </p>
        <Link
          href={`/${lang}/dashboard/${organisation.id}/events/${event.id}/attendees`}
          className="self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {t.dashboard.attendees.open} →
        </Link>
      </div>
      {!manage && <ReadOnlyNote t={t} />}
      {manage && event.status === "draft" && (
        <div className="max-w-xl">
          <PublishForm t={t} lang={lang} organisation={organisation.id} event={event.id} />
        </div>
      )}

      {(event.status === "published" || orders.length > 0) && (
        <Reports t={t.dashboard.reports} lang={lang} organisation={organisation.id} event={event.id} initial={report} />
      )}

      {/* On a wide screen: what is sold and the details on the left, the door and the buyers' messages and codes on the right. */}
      <div className="grid items-start gap-8 xl:grid-cols-2">
        <div className="flex flex-col gap-8">
          <Section title={t.dashboard.ticketTypes.title}>
            {event.ticket_types.length === 0 ? (
              <p className="text-muted">{t.dashboard.ticketTypes.none}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-line">
                {event.ticket_types.map((ticketType) => (
                  <li key={ticketType.id} className="flex flex-col gap-2 py-4 first:pt-0">
                    <TicketTypeSummary t={t} lang={lang} event={event} ticketType={ticketType} sections={sectionOptions} />
                    {manage && (
                      <Disclosure label={t.dashboard.edit}>
                        <div className="flex max-w-xl flex-col gap-4">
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
                              max_per_buyer: ticketType.max_per_buyer ? String(ticketType.max_per_buyer) : "",
                              sales_start: ticketType.sales_start ? utcToZoned(ticketType.sales_start, event.time_zone) : "",
                              sales_end: ticketType.sales_end ? utcToZoned(ticketType.sales_end, event.time_zone) : "",
                              section_ids: ticketType.section_ids,
                            }}
                            sections={sectionOptions}
                          />
                          <ActionButton
                            action={deleteTicketType}
                            fields={{ ...ids, ticket_type: ticketType.id }}
                            label={t.dashboard.delete}
                            confirm={t.dashboard.confirmDelete}
                            hold={t.dashboard.hold}
                            danger
                          />
                        </div>
                      </Disclosure>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {manage && (
              <Disclosure label={t.dashboard.ticketTypes.add} open={event.ticket_types.length === 0}>
                <div className="max-w-xl">
                  <TicketTypeForm
                    t={t}
                    lang={lang}
                    organisation={organisation.id}
                    event={event.id}
                    timeZone={event.time_zone}
                    currency={event.currency}
                    sections={sectionOptions}
                  />
                </div>
              </Disclosure>
            )}
          </Section>

          {(event.status === "published" || orders.length > 0) && (
            <Orders t={t} lang={lang} event={event} orders={orders} manage={manage} ids={ids} />
          )}
          {manage && (
            <Suspense>
              <OrderChecks t={t} lang={lang} event={event} ai={ai} ids={ids} />
            </Suspense>
          )}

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
                    tax_rate: fromPpm(event.tax_rate_ppm),
                    admit_per_minute: event.admit_per_minute ? String(event.admit_per_minute) : "",
                  }}
                  venues={venues.map((v) => ({ value: v.id, label: `${v.name}, ${v.city}` }))}
                  timeZones={timeZoneOptions(event.time_zone)}
                  currencies={currencyOptions(lang, event.currency)}
                  ai={ai}
                />
              </div>
            </Section>
          )}
          {manage && <Translations t={t} lang={lang} translations={translations} ai={ai} ids={ids} />}
          {!manage && event.description && <p className="whitespace-pre-line">{event.description}</p>}
        </div>
        <div className="flex flex-col gap-8">
          <Door t={t} lang={lang} event={event} entrances={entrances} counts={counts} manage={manage} ids={ids} />

          {(event.status === "published" || orders.length > 0) && (
            <Messages t={t} lang={lang} event={event} messages={messages} manage={manage} ids={ids} />
          )}

          <PromoCodes t={t} lang={lang} event={event} codes={codes} manage={manage} ids={ids} />

        </div>
      </div>

      {manage && event.status === "draft" && (
        <ActionButton
          action={deleteEvent}
          fields={ids}
          label={t.dashboard.events.deleteDraft}
          confirm={t.dashboard.confirmDelete}
          hold={t.dashboard.hold}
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
  sections,
}: {
  t: Dictionary;
  lang: Locale;
  event: EventDetail;
  ticketType: TicketType;
  sections: { value: string; label: string }[];
}) {
  const seatedIn = sections.filter((s) => ticketType.section_ids.includes(s.value)).map((s) => s.label);
  const tt = t.dashboard.ticketTypes;
  const price = ticketType.price_minor === 0 ? tt.free : formatPrice(ticketType.price_minor, event.currency, lang);
  const start = ticketType.sales_start ? formatWhen(ticketType.sales_start, event.time_zone, lang) : tt.salesOpen;
  const end = ticketType.sales_end ? formatWhen(ticketType.sales_end, event.time_zone, lang) : tt.salesClose;
  return (
    <div className="flex flex-col gap-0.5">
      <p className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{ticketType.name}</span>
        <span className="rounded-full bg-surface-2 px-2.5 py-0.5 font-medium tabular-nums">{price}</span>
      </p>
      {ticketType.description && <p className="text-sm text-muted">{ticketType.description}</p>}
      <p className="text-sm text-muted">
        {tt.quantity.replace("{count}", ticketType.quantity.toLocaleString(lang))} ·{" "}
        {tt.perOrder.replace("{count}", String(ticketType.max_per_order))}
        {ticketType.max_per_buyer && <> · {tt.perBuyer.replace("{count}", String(ticketType.max_per_buyer))}</>}
      </p>
      <p className="text-sm text-muted">{tt.sales.replace("{start}", start).replace("{end}", end)}</p>
      {seatedIn.length > 0 && <p className="text-sm text-muted">{tt.seated.replace("{sections}", seatedIn.join(", "))}</p>}
    </div>
  );
}


function Orders({
  t,
  lang,
  event,
  orders,
  manage,
  ids,
}: {
  t: Dictionary;
  lang: Locale;
  event: EventDetail;
  orders: EventOrder[];
  manage: boolean;
  ids: { lang: Locale; organisation: string; event: string };
}) {
  const o = t.dashboard.orders;
  const price = (minor: number) => formatPrice(minor, event.currency, lang);
  const { sold, revenue, refunded, partial } = orderTotals(orders);
  return (
    <Section title={o.title}>
      {partial && <p className="-mt-2 text-sm text-muted">{o.newest}</p>}
      <dl className="grid gap-3 @md:grid-cols-3">
        {[
          [o.sold, sold.toLocaleString(lang)],
          [o.revenue, price(revenue)],
          [o.refunded, price(refunded)],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-col gap-1 rounded-xl bg-surface-2 p-4">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="font-display text-2xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {orders.length === 0 ? (
        <p className="text-muted">{o.none}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {orders.map((order) => {
            const left = order.total_minor - order.refunded_minor;
            return (
              <li key={order.id} className="flex flex-col gap-3 py-4 first:pt-0">
                <div className="flex flex-wrap items-start gap-4">
                  <Avatar name={order.name} />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-medium">{order.name || t.account.erased}</span>
                    <span className="truncate text-sm text-muted">{order.email}</span>
                    <span className="text-sm text-muted">
                      {order.items.map((item) => `${item.quantity} × ${item.name}`).join(" · ")} ·{" "}
                      {formatWhen(order.created_at, event.time_zone, lang)}
                    </span>
                    {order.promo_code && (
                      <span className="text-sm text-muted">
                        <CodeChip code={order.promo_code} /> −{price(order.discount_minor)}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <span className={`font-display font-bold tabular-nums ${order.status === "refunded" ? "text-muted line-through" : ""}`}>
                      {price(order.total_minor)}
                    </span>
                    <OrderBadge t={t} order={order} price={price} />
                  </div>
                </div>
                {manage && order.status === "confirmed" && left > 0 && (
                  <div className="pl-14">
                    <Disclosure label={o.refund}>
                      <div className="max-w-sm">
                        <RefundForm
                          t={t}
                          lang={lang}
                          organisation={ids.organisation}
                          event={ids.event}
                          order={order.id}
                          currency={event.currency}
                          left={fromMinor(left, event.currency)}
                          leftText={price(left)}
                        />
                      </div>
                    </Disclosure>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

/** Orders that may come from one buyer or be for resale, for a person to look at. Absent when there are none. */
async function OrderChecks({
  t,
  lang,
  event,
  ai,
  ids,
}: {
  t: Dictionary;
  lang: Locale;
  event: EventDetail;
  ai: boolean;
  ids: { lang: Locale; organisation: string; event: string };
}) {
  const checks = await getOrderChecks(lang, ids.organisation, ids.event);
  if (checks.length === 0) return null;
  const c = t.dashboard.orderChecks;
  const when = (iso: string) => formatWhen(iso, event.time_zone, lang);
  const count = (text: string, value: number) => text.replace("{count}", value.toLocaleString(lang));
  return (
    <Section title={c.title}>
      <p className="-mt-2 text-sm text-muted">{c.intro}</p>
      <ul className="flex flex-col divide-y divide-line">
        {checks.map((check) => (
          <li key={check.id} className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0">
            <div className="flex flex-col gap-1">
              <h3 className="font-medium">{c.signals[check.signal]}</h3>
              <p className="text-sm text-muted">
                {[
                  count(c.orders, check.order_count),
                  count(c.tickets, check.tickets),
                  ...(check.addresses > 1 ? [count(c.addresses, check.addresses)] : []),
                  ...(check.sent_on > 0 ? [count(c.sentOn, check.sent_on)] : []),
                ].join(" · ")}
              </p>
              <p className="text-sm text-muted">
                {check.order_count > 1 ? c.between.replace("{first}", when(check.first_at)).replace("{last}", when(check.last_at)) : when(check.first_at)}
              </p>
            </div>
            {check.over_limit.map((over) => (
              <p key={over.name} className="self-start rounded-lg bg-danger-bg px-3 py-1.5 text-sm font-medium text-danger">
                {c.overLimit.replace("{tickets}", over.tickets.toLocaleString(lang)).replace("{name}", () => over.name).replace("{limit}", String(over.max_per_buyer))}
              </p>
            ))}
            <Disclosure label={c.show}>
              <ul className="flex flex-col gap-3">
                {check.orders.map((order) => (
                  <li key={order.id} className="flex min-w-0 flex-col text-sm">
                    <span className="font-medium">{order.name}</span>
                    <span className="break-all text-muted">{order.email}</span>
                    <span className="text-muted">
                      {c.row.replace("{tickets}", order.tickets.toLocaleString(lang)).replace("{date}", when(order.created_at))}
                    </span>
                  </li>
                ))}
              </ul>
              {check.order_count > check.orders.length && <p className="pt-3 text-sm text-muted">{count(c.first, check.orders.length)}</p>}
            </Disclosure>
            {ai && <ExplainOrdersForm t={t} fields={{ ...ids, check: check.id }} />}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function OrderBadge({ t, order, price }: { t: Dictionary; order: EventOrder; price: (minor: number) => string }) {
  const status = t.dashboard.orders.status;
  if (order.status === "refunded") return <Badge>{status.refunded}</Badge>;
  if (order.refunded_minor > 0) return <Badge>{status.partly.replace("{amount}", price(order.refunded_minor))}</Badge>;
  return <Badge tone="success">{order.total_minor === 0 ? status.free : status.paid}</Badge>;
}

function CodeChip({ code }: { code: string }) {
  return <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-xs font-medium tracking-wider">{code}</span>;
}

function Messages({
  t,
  lang,
  event,
  messages,
  manage,
  ids,
}: {
  t: Dictionary;
  lang: Locale;
  event: EventDetail;
  messages: EventMessage[];
  manage: boolean;
  ids: { lang: Locale; organisation: string; event: string };
}) {
  const m = t.dashboard.messages;
  return (
    <Section title={m.title}>
      {messages.length === 0 ? (
        <p className="text-muted">{m.none}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {messages.map((message) => {
            const date = formatWhen(message.created_at, event.time_zone, lang);
            const count = message.recipients.toLocaleString(lang);
            return (
              <li key={message.id} className="flex flex-col gap-1 py-3 first:pt-0">
                <span className="font-medium">{message.subject}</span>
                <span className="text-sm text-muted">
                  {message.sender
                    ? m.by.replace("{name}", message.sender).replace("{date}", date).replace("{count}", count)
                    : m.byGone.replace("{date}", date).replace("{count}", count)}
                </span>
                <Disclosure label={m.body}>
                  <p className="max-w-prose whitespace-pre-line rounded-xl bg-surface-2 p-4 text-sm">{message.body}</p>
                </Disclosure>
              </li>
            );
          })}
        </ul>
      )}
      {manage && (
        // Open, not folded away: a fold that opens while the history is empty would close over
        // the "Sent" note once the first message is in it.
        <div className="flex max-w-xl flex-col gap-3 border-t border-line pt-5">
          <h3 className="font-display font-bold">{m.write}</h3>
          <EventMessageForm t={t} lang={lang} organisation={ids.organisation} event={ids.event} />
        </div>
      )}
    </Section>
  );
}

function PromoCodes({
  t,
  lang,
  event,
  codes,
  manage,
  ids,
}: {
  t: Dictionary;
  lang: Locale;
  event: EventDetail;
  codes: PromoCode[];
  manage: boolean;
  ids: { lang: Locale; organisation: string; event: string };
}) {
  const p = t.dashboard.promoCodes;
  return (
    <Section title={p.title}>
      {codes.length === 0 ? (
        <p className="text-muted">{p.none}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {codes.map((code) => {
            const ended = code.ended;
            const off =
              code.percent_off !== undefined
                ? p.percentOff.replace("{value}", String(code.percent_off))
                : p.amountOff.replace("{value}", formatPrice(code.amount_off_minor ?? 0, event.currency, lang));
            const used =
              code.max_uses !== undefined
                ? p.used.replace("{count}", String(code.uses)).replace("{max}", String(code.max_uses))
                : p.usedNoLimit.replace("{count}", String(code.uses));
            return (
              <li key={code.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 ${ended ? "opacity-60" : ""}`}>
                <span className="rounded-lg bg-surface-2 px-2.5 py-1 font-mono text-sm font-bold tracking-wider">{code.code}</span>
                <span className="font-medium">{off}</span>
                <span className="text-sm text-muted">{used}</span>
                {ended ? (
                  <Badge>{p.ended}</Badge>
                ) : (
                  code.ends_at && <span className="text-sm text-muted">{p.until.replace("{date}", formatWhen(code.ends_at, event.time_zone, lang))}</span>
                )}
                {manage && !ended && (
                  <div className="ml-auto">
                    <ActionButton action={endPromoCode} fields={{ ...ids, promo_code: code.id }} label={p.end} confirm={p.confirmEnd} hold={t.dashboard.hold} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {manage && (
        <Disclosure label={p.add} open={codes.length === 0 && event.status === "published"}>
          <div className="max-w-xl">
            <PromoCodeForm
              t={t}
              lang={lang}
              organisation={ids.organisation}
              event={ids.event}
              timeZone={event.time_zone}
              currency={event.currency}
            />
          </div>
        </Disclosure>
      )}
    </Section>
  );
}

function Door({
  t,
  lang,
  event,
  entrances,
  counts,
  manage,
  ids,
}: {
  t: Dictionary;
  lang: Locale;
  event: EventDetail;
  entrances: Entrance[];
  counts: CheckInCounts;
  manage: boolean;
  ids: { lang: Locale; organisation: string; event: string };
}) {
  const d = t.dashboard.door;
  const names = new Map(event.ticket_types.map((type) => [type.id, type.name]));
  const inAt = new Map(counts.entrances.map((e) => [e.id ?? "", e.checked_in]));
  const ticketTypes = event.ticket_types.map((type) => ({ value: type.id, label: type.name }));
  const percent = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((part / whole) * 100));
  return (
    <Section title={d.title}>
      {counts.tickets === 0 ? (
        <p className="text-muted">{d.noTickets}</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 rounded-xl bg-night p-5 text-white">
            <p className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm text-white/70">{d.checkedIn}</span>
              <span className="font-display text-sm font-bold text-mint tabular-nums">
                {d.percent.replace("{value}", String(percent(counts.checked_in, counts.tickets)))}
              </span>
            </p>
            <p className="font-display text-3xl font-bold tabular-nums">
              {d.ofTickets.replace("{count}", counts.checked_in.toLocaleString(lang)).replace("{total}", counts.tickets.toLocaleString(lang))}
            </p>
            <Bar value={percent(counts.checked_in, counts.tickets)} dark />
          </div>
          <ul className="grid gap-3 @sm:grid-cols-2">
            {counts.ticket_types.filter((type) => type.tickets > 0).map((type) => (
              <li key={type.id} className="flex flex-col gap-2 rounded-xl bg-surface-2 p-4">
                <p className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{type.name}</span>
                  <span className="text-sm text-muted tabular-nums">
                    {d.ofTickets.replace("{count}", type.checked_in.toLocaleString(lang)).replace("{total}", type.tickets.toLocaleString(lang))}
                  </span>
                </p>
                <Bar value={percent(type.checked_in, type.tickets)} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <h3 className="font-display font-bold">{d.entrances}</h3>
        {entrances.length === 0 ? (
          <p className="text-muted">{d.noEntrances}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {entrances.map((entrance) => (
              <li key={entrance.id} className="flex flex-col gap-2 py-3 first:pt-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="font-medium">{entrance.name}</span>
                  <span className="flex flex-wrap gap-1.5">
                    {entrance.ticket_type_ids.length === 0 ? (
                      <Badge>{d.allTickets}</Badge>
                    ) : (
                      entrance.ticket_type_ids.map((id) => <Badge key={id}>{names.get(id)}</Badge>)
                    )}
                  </span>
                  <span className="ml-auto text-sm text-muted tabular-nums">
                    {d.inHere.replace("{count}", (inAt.get(entrance.id) ?? 0).toLocaleString(lang))}
                  </span>
                </div>
                {manage && (
                  <Disclosure label={t.dashboard.edit}>
                    <div className="flex max-w-xl flex-col gap-4">
                      <EntranceForm
                        t={t}
                        lang={lang}
                        organisation={ids.organisation}
                        event={ids.event}
                        ticketTypes={ticketTypes}
                        entrance={entrance}
                      />
                      <ActionButton
                        action={deleteEntrance}
                        fields={{ ...ids, entrance: entrance.id }}
                        label={t.dashboard.delete}
                        confirm={d.confirmDelete}
                        hold={t.dashboard.hold}
                        danger
                      />
                    </div>
                  </Disclosure>
                )}
              </li>
            ))}
            {inAt.has("") && (
              <li className="flex items-center gap-3 py-3 text-muted">
                <span>{d.noEntrance}</span>
                <span className="ml-auto text-sm tabular-nums">{d.inHere.replace("{count}", inAt.get("")!.toLocaleString(lang))}</span>
              </li>
            )}
          </ul>
        )}
        {manage && (
          <Disclosure label={d.add}>
            <div className="max-w-xl">
              <EntranceForm t={t} lang={lang} organisation={ids.organisation} event={ids.event} ticketTypes={ticketTypes} />
            </div>
          </Disclosure>
        )}
      </div>
    </Section>
  );
}

/** A filled share of a track, in percent; it fills from the left as the page opens. */
function Bar({ value, dark }: { value: number; dark?: boolean }) {
  return (
    <div className={`h-2 overflow-hidden rounded-full ${dark ? "bg-white/15" : "bg-line"}`} aria-hidden="true">
      <div className={`h-full origin-left animate-fill rounded-full ${dark ? "bg-mint" : "bg-primary"}`} style={{ width: `${value}%` }} />
    </div>
  );
}

/** The event's text in each of the website's languages, for the organiser to write or have translated. */
function Translations({
  t,
  lang,
  translations,
  ai,
  ids,
}: {
  t: Dictionary;
  lang: Locale;
  translations: EventTranslation[];
  ai: boolean;
  ids: { organisation: string; event: string };
}) {
  const d = t.dashboard.translations;
  return (
    <Section title={d.title}>
      <p className="text-sm text-muted">{d.intro}</p>
      <ul className="flex max-w-xl flex-col divide-y divide-line">
        {locales.map((language) => {
          const translation = translations.find((version) => version.language === language);
          return (
            <li key={language} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
              {translation && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium break-words">{translation.name}</span>
                  <Badge tone="success">{d.shown}</Badge>
                  {translation.outdated && <Badge>{d.outdated}</Badge>}
                </div>
              )}
              <Disclosure label={t.dashboard.draft.languages[language]}>
                <TranslationForm t={t} lang={lang} organisation={ids.organisation} event={ids.event} language={language} translation={translation} ai={ai} />
              </Disclosure>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
