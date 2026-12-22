import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { canManage, event as getEvent, eventOrders as getEventOrders, organisation as getOrganisation } from "@/lib/dashboard";
import { localeOf } from "../../../../../locale";
import { buttonClass } from "../../../../../styles";
import { ListEmpty, ListPages, ListSearch, PageTitle, listQuery } from "../../../../ui";
import { OrderRow } from "../order-row";

/** The event's paid, free and refunded orders, searchable, 50 at a time, with refunds. */
export default async function OrdersPage({ params, searchParams }: PageProps<"/[lang]/dashboard/[organisation]/events/[event]/orders">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const o = t.dashboard.orders;
  const { organisation: organisationId, event: eventId } = await params;
  const { q, after } = listQuery(await searchParams);
  const [organisation, event, page] = await Promise.all([
    getOrganisation(lang, organisationId),
    getEvent(lang, organisationId, eventId),
    getEventOrders(lang, organisationId, eventId, q, after),
  ]);
  const here = `/${lang}/dashboard/${organisationId}/events/${eventId}`;
  const path = `${here}/orders`;
  return (
    <>
      <div className="flex flex-col gap-2">
        <Link href={here} className="self-start text-sm text-muted transition-colors hover:text-foreground">
          ← {event.name}
        </Link>
        <PageTitle>{o.title}</PageTitle>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <ListSearch t={t} id="order-search" path={path} q={q} />
        <a href={`${here}/exports/orders.csv`} download className={buttonClass("secondary", "sm")}>
          {t.dashboard.attendees.ordersCsv}
        </a>
      </div>

      {page.orders.length === 0 ? (
        <ListEmpty t={t} path={path} q={q} none={o.none} />
      ) : (
        <div className="rounded-2xl border border-line bg-surface p-6 shadow-card">
          <ul className="flex flex-col divide-y divide-line">
            {page.orders.map((order) => (
              <OrderRow key={order.id} t={t} lang={lang} organisation={organisation.id} event={event} order={order} manage={canManage(organisation.role)} />
            ))}
          </ul>
        </div>
      )}

      <ListPages t={t} path={path} q={q} after={after} next={page.next} />
    </>
  );
}
