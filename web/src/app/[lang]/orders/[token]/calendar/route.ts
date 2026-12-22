import { getDictionary } from "@/i18n/dictionaries";
import { icsFile } from "@/lib/calendar";
import { orderByToken, publicEvent } from "@/lib/public";
import { localeOf } from "../../../locale";

/** A confirmed order's event as a calendar file. It links the public event page, never the order. */
export async function GET(_request: Request, { params }: RouteContext<"/[lang]/orders/[token]/calendar">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const order = await orderByToken((await params).token);
  if (!order || order.status !== "confirmed") return new Response("Not found", { status: 404 });
  const event = await publicEvent(order.event.slug, lang);
  const venue = event?.venue;
  const lines = order.items.map((item) => `${item.quantity} × ${item.name}`);
  const file = icsFile({
    uid: `${order.id}@doorline`,
    start: order.event.starts_at,
    end: order.event.ends_at,
    summary: order.event.name,
    location: venue ? `${venue.name}, ${venue.address}, ${venue.city}` : undefined,
    description: [...lines, "", t.order.tickets.calendarNote].join("\n"),
    url: `${process.env.WEB_URL ?? "http://localhost:3000"}/${lang}/events/${order.event.slug}`,
  });
  return new Response(file, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${order.event.slug}.ics"`,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
    },
  });
}
