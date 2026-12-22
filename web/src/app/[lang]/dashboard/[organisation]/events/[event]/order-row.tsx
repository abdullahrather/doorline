import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import type { EventDetail, EventOrder } from "@/lib/dashboard";
import { formatPrice, fromMinor } from "@/lib/money";
import { RefundForm } from "../../../forms";
import { Avatar, Badge, Disclosure, formatWhen } from "../../../ui";

/** One order in a list, with its refund form for owners and managers. */
export function OrderRow({
  t,
  lang,
  organisation,
  event,
  order,
  manage,
}: {
  t: Dictionary;
  lang: Locale;
  organisation: string;
  event: EventDetail;
  order: EventOrder;
  manage: boolean;
}) {
  const price = (minor: number) => formatPrice(minor, event.currency, lang);
  const left = order.total_minor - order.refunded_minor;
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0">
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
          <Disclosure label={t.dashboard.orders.refund}>
            <div className="max-w-sm">
              <RefundForm
                t={t}
                lang={lang}
                organisation={organisation}
                event={event.id}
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
