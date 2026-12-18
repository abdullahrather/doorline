import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { orderByToken, publicEvent } from "@/lib/public";
import { seatText } from "@/lib/seat-map";
import { formatWhen } from "../../../dashboard/ui";
import { localeOf } from "../../../locale";
import { buttonClass, linkClass } from "../../../styles";
import { QrCode } from "../ticket";
import { PrintButton } from "./print-button";

export async function generateMetadata({ params }: PageProps<"/[lang]/orders/[token]/tickets">): Promise<Metadata> {
  const t = getDictionary(await localeOf(params));
  return { title: `${t.order.tickets.printTitle} – Doorline`, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function PrintTicketsPage({ params }: PageProps<"/[lang]/orders/[token]/tickets">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-10 print:max-w-none print:p-0">
      <Suspense>
        <Tickets t={t} lang={lang} params={params} />
      </Suspense>
    </main>
  );
}

/** Every ticket of a confirmed order on paper: one to a block, never split across pages. */
async function Tickets({ t, lang, params }: { t: Dictionary; lang: Locale; params: Promise<{ token: string }> }) {
  const { token } = await params;
  const order = await orderByToken(token);
  if (!order || order.status !== "confirmed") notFound();
  const event = await publicEvent(order.event.slug);
  const when = formatWhen(order.event.starts_at, order.event.time_zone, lang);
  const total = String(order.tickets.length);
  const of = (template: string, i: number) => template.replace("{n}", String(i + 1)).replace("{total}", total);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div className="flex flex-col gap-1">
          <Link href={`/${lang}/orders/${token}`} className={`${linkClass} text-sm`}>
            ← {t.order.tickets.back}
          </Link>
          <h1 className="font-display text-3xl font-bold tracking-tight">{t.order.tickets.printTitle}</h1>
        </div>
        <PrintButton label={t.order.tickets.printButton} className={buttonClass()} />
      </div>
      <ul className="flex flex-col gap-6 print:gap-4">
        {order.tickets.map((ticket, i) => (
          <li
            key={ticket.id}
            className="flex break-inside-avoid items-stretch overflow-hidden rounded-2xl border border-line bg-white text-night shadow-card print:rounded-none print:border-night/40 print:shadow-none"
          >
            <div className="flex flex-1 flex-col gap-1 p-6">
              <span className="text-xs font-medium tracking-wide text-night/50 uppercase">Doorline</span>
              <span className="font-display text-2xl leading-tight font-bold">{order.event.name}</span>
              <span className="text-night/70">{when}</span>
              {event && (
                <span className="text-sm text-night/70">
                  {event.venue.name}, {event.venue.address}, {event.venue.city}
                </span>
              )}
              <span className="mt-auto pt-4 font-display text-lg font-bold">{ticket.name}</span>
              {ticket.seat && (
                <span className="font-semibold text-primary print:text-night">
                  {seatText(t.checkout.seats.seat, t.dashboard.seats.kinds, ticket.seat)}
                </span>
              )}
              <span className="text-sm text-night/60">
                {t.order.tickets.bookedBy.replace("{name}", order.name)} ·{" "}
                {t.order.number.replace("{id}", order.id.slice(0, 8).toUpperCase())}
              </span>
            </div>
            <div className="flex flex-col items-center justify-center gap-2 border-l-2 border-dashed border-night/15 p-5">
              <QrCode value={ticket.code} label={of(t.order.tickets.qr, i)} className="size-44" />
              <span className="text-xs font-medium text-night/60 tabular-nums">{of(t.order.tickets.ofTotal, i)}</span>
            </div>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted print:text-night/60">{t.order.tickets.atDoor}</p>
    </>
  );
}
