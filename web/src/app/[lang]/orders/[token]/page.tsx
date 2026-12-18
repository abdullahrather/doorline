import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { formatPrice } from "@/lib/money";
import { orderByToken, startPayment, type Order } from "@/lib/public";
import { taxLabel } from "@/lib/tax";
import { formatWhen } from "../../dashboard/ui";
import { posterBackground } from "../../event-card";
import { localeOf } from "../../locale";
import { buttonClass, linkClass } from "../../styles";
import { Arrival, PageSlide, StandIn } from "../../motion";
import { OrderSkeleton } from "./loading";
import { Confirming, HoldTimer, PaymentForm } from "./pay";
import { SendTicket } from "./send-ticket";
import { seatText } from "@/lib/seat-map";
import { TicketPass } from "./ticket";

export async function generateMetadata({ params }: PageProps<"/[lang]/orders/[token]">): Promise<Metadata> {
  const t = getDictionary(await localeOf(params));
  // The address is the key to the order: no search engine, no referrer.
  return { title: `${t.order.title} – Doorline`, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function OrderPage({ params, searchParams }: PageProps<"/[lang]/orders/[token]">) {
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
            <OrderView t={t} lang={lang} params={params} searchParams={searchParams} />
          </Arrival>
        </Suspense>
      </main>
    </PageSlide>
  );
}

async function OrderView({
  t,
  lang,
  params,
  searchParams,
}: {
  t: Dictionary;
  lang: Locale;
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const order = await orderByToken(token);
  if (!order) notFound();
  if (order.status === "confirmed") return <Confirmed t={t} lang={lang} order={order} token={token} />;

  const summary = <Summary t={t} lang={lang} order={order} />;
  if (order.status === "expired") {
    return (
      <Ended t={t} lang={lang} order={order} title={t.order.expired.title} intro={t.order.expired.intro} summary={summary}>
        <Link href={`/${lang}/events/${order.event.slug}`} className={`${buttonClass()} self-start`}>
          {t.order.expired.again}
        </Link>
      </Ended>
    );
  }
  if (order.status === "refunded") {
    return <Ended t={t} lang={lang} order={order} title={t.order.refunded.title} intro={t.order.refunded.intro} summary={summary} />;
  }

  // Stripe sends the buyer back with how the payment went; its message to the server confirms the order.
  const { redirect_status: returned } = await searchParams;
  const paid = returned === "succeeded" || returned === "processing";
  return (
    <Columns summary={summary}>
      <h1 className="font-display text-3xl font-bold tracking-tight">{t.order.pay.title}</h1>
      <section className="flex flex-col gap-6 rounded-2xl border border-line bg-surface p-6 shadow-card">
        {paid ? (
          <Confirming waiting={t.order.pay.confirming} slow={t.order.pay.slow} />
        ) : (
          <>
            <HoldTimer expiresAt={order.expires_at} label={order.seats.length > 0 ? t.order.pay.seatsHeldFor : t.order.pay.heldFor} />
            {returned === "failed" || returned === "requires_payment_method" ? (
              <p role="alert" className="rounded-xl bg-danger-bg p-3 text-sm text-danger">
                {t.order.pay.failed}
              </p>
            ) : null}
            <Payment t={t} lang={lang} order={order} token={token} />
          </>
        )}
      </section>
      <p className="flex items-center gap-2 text-sm text-muted">
        <LockIcon />
        {t.order.pay.secure}
      </p>
    </Columns>
  );
}

async function Payment({ t, lang, order, token }: { t: Dictionary; lang: Locale; order: Order; token: string }) {
  // Read when the page is asked for, so one build runs with any key.
  const publishableKey = process.env.STRIPE_PUBLISHABLE_KEY;
  const payment = publishableKey ? await startPayment(token) : null;
  if (!publishableKey || !payment || !("clientSecret" in payment)) {
    return <p className="rounded-xl bg-surface-2 p-4 text-sm text-muted">{t.order.pay.unavailable}</p>;
  }
  return (
    <PaymentForm
      publishableKey={publishableKey}
      clientSecret={payment.clientSecret}
      lang={lang}
      pay={t.order.pay.button.replace("{total}", formatPrice(order.total_minor, order.currency, lang))}
      failed={t.order.pay.failed}
    />
  );
}

function Columns({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto grid w-full max-w-6xl animate-enter gap-8 px-6 py-12 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex flex-col gap-6">{children}</div>
      {summary}
    </div>
  );
}

function Ended({
  t,
  lang,
  order,
  title,
  intro,
  summary,
  children,
}: {
  t: Dictionary;
  lang: Locale;
  order: Order;
  title: string;
  intro: string;
  summary: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Columns summary={summary}>
      <section className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-8 shadow-card">
        <span className="flex size-12 items-center justify-center rounded-full bg-surface-2 text-muted">
          <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
        </span>
        <h1 className="font-display text-3xl font-bold tracking-tight">{title}</h1>
        <p className="text-muted">{intro}</p>
        {children}
        {!children && (
          <Link href={`/${lang}/events/${order.event.slug}`} className={linkClass}>
            {t.order.toEvent}
          </Link>
        )}
      </section>
    </Columns>
  );
}

/** The order, confirmed: a pass for each ticket flies in over the event's colours. */
function Confirmed({ t, lang, order, token }: { t: Dictionary; lang: Locale; order: Order; token: string }) {
  const when = formatWhen(order.event.starts_at, order.event.time_zone, lang);
  const total = String(order.tickets.length);
  const of = (template: string, i: number) => template.replace("{n}", String(i + 1)).replace("{total}", total);
  return (
    <>
      <section className="relative overflow-hidden text-white" style={{ background: posterBackground(order.event.slug) }}>
        <div className="relative mx-auto flex w-full max-w-6xl flex-col items-center gap-8 px-6 pt-14 pb-16 text-center">
          <span className="flex size-16 animate-pop items-center justify-center rounded-full bg-mint text-night shadow-[0_0_40px_rgb(52_211_153/0.6)]">
            <svg aria-hidden viewBox="0 0 16 16" className="size-8" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
              <path d="m3.5 8.5 3 3 6-7" />
            </svg>
          </span>
          <div className="flex max-w-xl animate-enter flex-col gap-3">
            <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">{t.order.confirmed.title}</h1>
            <p className="text-white/80">{t.order.confirmed.intro}</p>
          </div>
          <ul className="flex flex-wrap justify-center gap-6">
            {order.tickets.map((ticket, i) => (
              <li
                key={ticket.id}
                className="flex animate-reveal flex-col items-center gap-2"
                style={{ animationDelay: `${200 + Math.min(i, 8) * 140}ms` }}
              >
                <TicketPass
                  event={order.event.name}
                  when={when}
                  name={ticket.name}
                  seat={ticket.seat && seatText(t.checkout.seats.seat, t.dashboard.seats.kinds, ticket.seat)}
                  position={of(t.order.tickets.ofTotal, i)}
                  code={ticket.code}
                  codeLabel={of(t.order.tickets.qr, i)}
                />
                <SendTicket t={t} lang={lang} token={token} ticket={ticket.id} />
              </li>
            ))}
          </ul>
          {order.sent_tickets.length > 0 && (
            <section className="flex w-full max-w-xl animate-enter flex-col gap-2 rounded-2xl border border-white/15 bg-white/5 p-4 text-left backdrop-blur-sm">
              <h2 className="text-xs font-medium tracking-wide text-white/60 uppercase">{t.transfer.sentTitle}</h2>
              <ul className="flex flex-col divide-y divide-white/10">
                {order.sent_tickets.map((sent) => (
                  <li key={sent.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                    <span className="font-medium">{sent.name}</span>
                    <span className="truncate text-white/70">{t.transfer.sentTo.replace("{email}", sent.sent_to)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="max-w-md text-sm text-white/75">{t.order.tickets.atDoor}</p>
          <div className="flex flex-wrap justify-center gap-3">
            <a
              href={`/${lang}/orders/${token}/calendar`}
              download
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-white px-5 font-medium text-night shadow-sm transition-[background-color,transform] duration-150 hover:bg-white/90 active:scale-[0.98]"
            >
              <CalendarIcon />
              {t.order.tickets.calendar}
            </a>
            <Link
              href={`/${lang}/orders/${token}/tickets`}
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-white/30 px-5 font-medium text-white transition-[background-color,transform] duration-150 hover:bg-white/10 active:scale-[0.98]"
            >
              <PrintIcon />
              {t.order.tickets.print}
            </Link>
          </div>
        </div>
      </section>
      <div className="mx-auto w-full max-w-xl px-6 py-12">
        <Summary t={t} lang={lang} order={order} />
      </div>
    </>
  );
}

function CalendarIcon() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
      <rect x="2.5" y="3.5" width="11" height="10" rx="1.5" />
      <path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" />
    </svg>
  );
}

function PrintIcon() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
      <path d="M4.5 6V2.5h7V6M4.5 11.5h-2v-5h11v5h-2" />
      <rect x="4.5" y="9.5" width="7" height="4" />
    </svg>
  );
}

function Summary({ t, lang, order }: { t: Dictionary; lang: Locale; order: Order }) {
  const price = (minor: number) => formatPrice(minor, order.currency, lang);
  const tax = taxLabel(t.tax, order.event.country, order.tax_rate_ppm, lang);
  return (
    <aside className="flex flex-col gap-4 self-start rounded-2xl border border-line bg-surface p-6 shadow-card lg:sticky lg:top-24">
      <div className="flex flex-col gap-1">
        <span className="text-xs text-muted">{t.order.number.replace("{id}", order.id.slice(0, 8).toUpperCase())}</span>
        <Link href={`/${lang}/events/${order.event.slug}`} className="font-display text-xl font-bold tracking-tight hover:underline">
          {order.event.name}
        </Link>
        <span className="text-sm text-muted">{formatWhen(order.event.starts_at, order.event.time_zone, lang)}</span>
      </div>
      <ul className="flex flex-col gap-2 border-t border-line pt-4">
        {order.items.map((item) => (
          <li key={item.ticket_type_id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
            <span>
              <span className="text-muted tabular-nums">{item.quantity} ×</span> {item.name}
            </span>
            <span className="tabular-nums">{price(item.price_minor * item.quantity)}</span>
            {order.seats.some((seat) => seat.ticket_type_id === item.ticket_type_id) && (
              <ul className="flex basis-full flex-wrap gap-1.5" aria-label={t.checkout.seats.yours}>
                {order.seats
                  .filter((seat) => seat.ticket_type_id === item.ticket_type_id)
                  .map(({ seat_id, seat }) => (
                    <li key={seat_id} className="rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium">
                      {seatText(t.checkout.seats.seat, t.dashboard.seats.kinds, seat)}
                    </li>
                  ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {order.discount_minor > 0 && (
        <div className="-mt-2 flex items-baseline justify-between gap-3 text-sm text-success-fg">
          <span>{t.order.discount.replace("{code}", order.promo_code ?? "")}</span>
          <span className="tabular-nums">−{price(order.discount_minor)}</span>
        </div>
      )}
      {order.tax_rate_ppm > 0 && !order.tax_included && (
        <div className="-mt-2 flex items-baseline justify-between gap-3 text-sm text-muted">
          <span>{tax}</span>
          <span className="tabular-nums">{price(order.tax_minor)}</span>
        </div>
      )}
      <div className="flex items-baseline justify-between border-t border-line pt-4">
        <span className="text-muted">{t.order.total}</span>
        <span className="font-display text-2xl font-bold tabular-nums">
          {order.total_minor === 0 ? t.home.free : price(order.total_minor)}
        </span>
      </div>
      {order.tax_rate_ppm > 0 && order.tax_included && order.total_minor > 0 && (
        <div className="-mt-2 flex items-baseline justify-between gap-3 text-xs text-muted">
          <span>{t.tax.includes.replace("{tax}", tax)}</span>
          <span className="tabular-nums">{price(order.tax_minor)}</span>
        </div>
      )}
      {order.refunded_minor > 0 && (
        <div className="-mt-2 flex items-baseline justify-between text-sm text-muted">
          <span>{t.order.refundedAmount}</span>
          <span className="tabular-nums">−{price(order.refunded_minor)}</span>
        </div>
      )}
      <p className="text-sm text-muted">{order.email}</p>
    </aside>
  );
}

function LockIcon() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}
