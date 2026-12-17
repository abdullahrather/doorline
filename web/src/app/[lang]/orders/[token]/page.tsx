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
import OrderLoading from "./loading";
import { Confirming, HoldTimer, PaymentForm } from "./pay";

export async function generateMetadata({ params }: PageProps<"/[lang]/orders/[token]">): Promise<Metadata> {
  const t = getDictionary(await localeOf(params));
  // The address is the key to the order: no search engine, no referrer.
  return { title: `${t.order.title} – Doorline`, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function OrderPage({ params, searchParams }: PageProps<"/[lang]/orders/[token]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<OrderLoading />}>
        <OrderView t={t} lang={lang} params={params} searchParams={searchParams} />
      </Suspense>
    </main>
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
  if (order.status === "confirmed") return <Confirmed t={t} lang={lang} order={order} />;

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
            <HoldTimer expiresAt={order.expires_at} label={t.order.pay.heldFor} />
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

/** The order, confirmed: a ticket for each line flies in over the event's colours. */
function Confirmed({ t, lang, order }: { t: Dictionary; lang: Locale; order: Order }) {
  const when = formatWhen(order.event.starts_at, order.event.time_zone, lang);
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
          <ul className="flex flex-wrap justify-center gap-5">
            {order.items.map((item, i) => (
              <li key={item.ticket_type_id} className="animate-reveal" style={{ animationDelay: `${200 + i * 140}ms` }}>
                <TicketStub event={order.event.name} when={when} name={item.name} quantity={item.quantity} />
              </li>
            ))}
          </ul>
        </div>
      </section>
      <div className="mx-auto w-full max-w-xl px-6 py-12">
        <Summary t={t} lang={lang} order={order} />
      </div>
    </>
  );
}

function TicketStub({ event, when, name, quantity }: { event: string; when: string; name: string; quantity: number }) {
  return (
    <div className="relative flex h-full w-80 overflow-hidden rounded-2xl bg-white text-left text-night shadow-2xl">
      <div className="flex flex-1 flex-col gap-1 p-5">
        <span className="text-xs font-medium tracking-wide text-night/50 uppercase">{event}</span>
        <span className="font-display text-xl leading-tight font-bold">{name}</span>
        <span className="mt-auto pt-3 text-sm text-night/70">{when}</span>
      </div>
      <div className="relative flex w-20 flex-col items-center justify-center border-l-2 border-dashed border-night/15">
        <span className="absolute -top-3 -left-3 size-6 rounded-full bg-night/90" />
        <span className="absolute -bottom-3 -left-3 size-6 rounded-full bg-night/90" />
        <span className="font-display text-2xl font-bold tabular-nums">×{quantity}</span>
      </div>
    </div>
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
          <li key={item.ticket_type_id} className="flex items-baseline justify-between gap-3">
            <span>
              <span className="text-muted tabular-nums">{item.quantity} ×</span> {item.name}
            </span>
            <span className="tabular-nums">{price(item.price_minor * item.quantity)}</span>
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
