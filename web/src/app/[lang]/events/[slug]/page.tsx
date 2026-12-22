import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, ViewTransition } from "react";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { aiAvailable, publicEvent, publicSeats, type PublicEvent } from "@/lib/public";
import { taxLabel } from "@/lib/tax";
import { Badge, CalendarTile, countryName, formatWhen } from "../../dashboard/ui";
import { Conversation } from "../../conversation";
import { posterBackground } from "../../event-card";
import { localeOf } from "../../locale";
import { Arrival, Hero, PageSlide, StandIn } from "../../motion";
import { EventSkeleton } from "./loading";
import { TicketPicker, type PickerTicket } from "./ticket-picker";
import { WaitingRoom } from "./waiting-room";

export async function generateMetadata({ params }: PageProps<"/[lang]/events/[slug]">): Promise<Metadata> {
  const lang = await localeOf(params);
  const { slug } = await params;
  const event = await publicEvent(slug, lang);
  // The page itself answers "not found".
  if (!event) return {};
  const description = `${formatWhen(event.starts_at, event.time_zone, lang)} · ${event.venue.name}, ${event.venue.city}`;
  return {
    title: `${event.name} – Doorline`,
    description,
    openGraph: { title: event.name, description, type: "website" },
    twitter: { card: "summary_large_image", title: event.name, description },
  };
}

export default async function EventPage({ params }: PageProps<"/[lang]/events/[slug]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <PageSlide>
      <main className="flex flex-1 flex-col">
        <Suspense
          fallback={
            <StandIn>
              <EventSkeleton />
            </StandIn>
          }
        >
          <Arrival>
            <Event t={t} lang={lang} params={params} />
          </Arrival>
        </Suspense>
      </main>
    </PageSlide>
  );
}

async function Event({ t, lang, params }: { t: Dictionary; lang: Locale; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const event = await publicEvent(slug, lang);
  if (!event) notFound();
  const when = (iso: string) => formatWhen(iso, event.time_zone, lang);
  return (
    <>
      <Hero>
        <section className="relative overflow-hidden text-white" style={{ background: posterBackground(event.slug) }}>
          <div
            aria-hidden
            className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:32px_32px] [mask-image:linear-gradient(to_bottom,black,transparent)]"
          />
          <div className="relative mx-auto flex w-full max-w-6xl animate-enter flex-col gap-6 px-6 pt-10 pb-14">
            <Link href={`/${lang}#events`} transitionTypes={["nav-back"]} className="self-start text-sm text-white/70 transition-colors hover:text-white">
              ← {t.event.allEvents}
            </Link>
            <div className="flex items-start gap-5">
              <CalendarTile iso={event.starts_at} timeZone={event.time_zone} lang={lang} />
              <div className="flex flex-col gap-3">
                <h1 className="font-display text-4xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">{event.name}</h1>
                <p className="text-white/80">
                  {when(event.starts_at)} – {when(event.ends_at)}
                </p>
                <p className="text-white/80">
                  {event.venue.name}, {event.venue.city} · {t.event.by.replace("{name}", event.organisation_name)}
                </p>
              </div>
            </div>
          </div>
        </section>
      </Hero>

      <div className="mx-auto grid w-full max-w-6xl gap-8 px-6 py-12 lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[auto_1fr]">
        <div className="flex flex-col gap-8">
          {event.description && (
            <section className="flex flex-col gap-3">
              <h2 className="font-display text-xl font-bold tracking-tight">{t.event.about}</h2>
              <p className="text-lg whitespace-pre-line text-muted">{event.description}</p>
            </section>
          )}
          <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-6 shadow-card">
            <h2 className="font-display text-xl font-bold tracking-tight">{t.event.venue}</h2>
            <address className="flex flex-col not-italic">
              <span className="font-medium">{event.venue.name}</span>
              <span className="text-muted">{event.venue.address}</span>
              <span className="text-muted">
                {event.venue.city}, {countryName(event.venue.country, lang)}
              </span>
            </address>
          </section>
        </div>
        <Tickets t={t} lang={lang} event={event} />
        <Suspense>
          <Questions t={t} lang={lang} slug={event.slug} />
        </Suspense>
      </div>
    </>
  );
}

async function Tickets({ t, lang, event }: { t: Dictionary; lang: Locale; event: PublicEvent }) {
  const seatMap = event.ticket_types.some((ticket) => ticket.seated) ? await publicSeats(event.slug) : undefined;
  const when = (iso: string) => formatWhen(iso, event.time_zone, lang);
  const tickets: PickerTicket[] = event.ticket_types.map((ticket) => ({
    id: ticket.id,
    name: ticket.name,
    price_minor: ticket.price_minor,
    max: ticket.sales_status === "on_sale" ? Math.min(ticket.max_per_order, ticket.max_per_buyer ?? Infinity) : 0,
    seated: ticket.seated,
    details: (
      <>
        {ticket.description && <p className="text-sm text-muted">{ticket.description}</p>}
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          {/* A ticket type that sells out while the buyer is here changes in place. */}
          <ViewTransition key={ticket.sales_status} enter="status-in" exit="status-out" default="none">
            <Badge tone={ticket.sales_status === "on_sale" ? "success" : "muted"}>
              {t.event.status[ticket.sales_status].replace("{date}", ticket.sales_start ? when(ticket.sales_start) : "")}
            </Badge>
          </ViewTransition>
          {ticket.sales_status === "on_sale" && ticket.sales_end && (
            <span>{t.event.salesEnd.replace("{date}", when(ticket.sales_end))}</span>
          )}
        </div>
        {ticket.sales_status === "on_sale" && (
          <p className="text-xs text-muted">
            {t.event.perOrder.replace("{count}", String(ticket.max_per_order))}
            {ticket.max_per_buyer && <> · {t.event.perBuyer.replace("{count}", String(ticket.max_per_buyer))}</>}
          </p>
        )}
      </>
    ),
  }));
  const tax = {
    ratePpm: event.tax_rate_ppm,
    included: event.tax_included,
    label: taxLabel(t.tax, event.venue.country, event.tax_rate_ppm, lang),
  };
  return (
    <aside className="flex flex-col gap-4 self-start rounded-2xl border border-line bg-surface p-6 shadow-card lg:sticky lg:top-24 lg:row-span-2">
      <h2 className="font-display text-xl font-bold tracking-tight">{t.checkout.choose}</h2>
      {event.waiting_room && event.ticket_types.some((ticket) => ticket.sales_status === "on_sale") ? (
        <WaitingRoom t={t} lang={lang} slug={event.slug} currency={event.currency} tickets={tickets} tax={tax} seatMap={seatMap} />
      ) : (
        <TicketPicker t={t} lang={lang} slug={event.slug} currency={event.currency} tickets={tickets} tax={tax} seatMap={seatMap} />
      )}
      {tax.ratePpm > 0 && (
        <p className="text-xs text-muted">{(tax.included ? t.tax.included : t.tax.added).replace("{tax}", tax.label)}</p>
      )}
    </aside>
  );
}

/** Questions to an AI about the event: under the tickets on a phone, beside them on a wide screen. */
async function Questions({ t, lang, slug }: { t: Dictionary; lang: Locale; slug: string }) {
  if (!(await aiAvailable())) return null;
  return (
    <section className="flex min-w-0 flex-col gap-4 self-start rounded-2xl border border-line bg-surface p-6 shadow-card lg:col-start-1">
      <div className="flex flex-col gap-2">
        <h2 className="font-display text-xl font-bold tracking-tight">{t.event.ask.title}</h2>
        <p className="text-muted">{t.event.ask.intro}</p>
      </div>
      <Conversation
        t={t.conversation}
        words={t.event.ask}
        path={`/${lang}/events/${encodeURIComponent(slug)}/ask`}
        limits={{ questions: 6, question: 500, answer: 4000 }}
      />
    </section>
  );
}
