import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { heldTicket } from "@/lib/public";
import { formatWhen } from "../../dashboard/ui";
import { posterBackground } from "../../event-card";
import { localeOf } from "../../locale";
import { Arrival, PageSlide, StandIn } from "../../motion";
import { OrderSkeleton } from "../../orders/[token]/loading";
import { SendTicket } from "../../orders/[token]/send-ticket";
import { seatText } from "@/lib/seat-map";
import { TicketPass } from "../../orders/[token]/ticket";
import { linkClass } from "../../styles";

export async function generateMetadata({ params }: PageProps<"/[lang]/tickets/[token]">): Promise<Metadata> {
  const t = getDictionary(await localeOf(params));
  // The address is the key to the ticket: no search engine, no referrer.
  return { title: `${t.transfer.held.title} – Doorline`, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function HeldTicketPage({ params }: PageProps<"/[lang]/tickets/[token]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <PageSlide>
      <main className="flex flex-1 flex-col">
        <Suspense
          fallback={
            <StandIn>
              <OrderSkeleton />
            </StandIn>
          }
        >
          <Arrival>
            <Ticket t={t} lang={lang} params={params} />
          </Arrival>
        </Suspense>
      </main>
    </PageSlide>
  );
}

/** A ticket someone was sent: its pass over the event's colours, and a way to send it on. */
async function Ticket({ t, lang, params }: { t: Dictionary; lang: Locale; params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ticket = await heldTicket(token);
  if (!ticket) notFound();
  const when = formatWhen(ticket.event.starts_at, ticket.event.time_zone, lang);
  return (
    <section className="relative flex-1 overflow-hidden text-white" style={{ background: posterBackground(ticket.event.slug) }}>
      <div className="relative mx-auto flex w-full max-w-6xl flex-col items-center gap-8 px-6 pt-14 pb-16 text-center">
        <div className="flex max-w-xl animate-enter flex-col gap-3">
          <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">{ticket.event.name}</h1>
          <p className="text-white/80">
            {ticket.code ? t.transfer.held.intro.replace("{name}", ticket.holder_name) : t.transfer.held.cancelled}
          </p>
        </div>
        {ticket.code && (
          <div className="flex animate-reveal flex-col items-center gap-2" style={{ animationDelay: "200ms" }}>
            <TicketPass
              event={ticket.event.name}
              when={when}
              name={ticket.name}
              seat={ticket.seat && seatText(t.checkout.seats.seat, t.dashboard.seats.kinds, ticket.seat)}
              position={ticket.holder_name}
              code={ticket.code}
              codeLabel={t.order.tickets.qr.replace("{n}", "1").replace("{total}", "1")}
            />
            <SendTicket t={t} lang={lang} token={token} />
          </div>
        )}
        {ticket.code && <p className="max-w-md text-sm text-white/75">{t.order.tickets.atDoor}</p>}
        <Link href={`/${lang}/events/${ticket.event.slug}`} className={`${linkClass} text-white`}>
          {t.order.toEvent}
        </Link>
      </div>
    </section>
  );
}
