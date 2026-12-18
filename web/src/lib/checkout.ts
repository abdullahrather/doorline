"use server";

import { redirect } from "next/navigation";
import { getDictionary } from "@/i18n/dictionaries";
import { api } from "./api/client";
import type { components } from "./api/schema";
import { localeOf, reach, text, type FormState } from "./form-data";

/** The form field that holds how many tickets of a ticket type the buyer wants. */
const quantityPrefix = "quantity.";
/** The form field that holds the seats chosen for a seated ticket type, their IDs joined by commas. */
const seatsPrefix = "seats.";

export type SeatMap = components["schemas"]["PublicSeatMap"];

/** The event's seats as they are now, for the seat picker; null when they can't be had. */
export async function currentSeats(slug: string): Promise<SeatMap | null> {
  const result = await reach(() => api.GET("/public/events/{slug}/seats", { params: { path: { slug } } }));
  return result?.data ?? null;
}

/**
 * Orders the chosen tickets, which holds them for 10 minutes, and goes to the order's page to pay.
 * Problems with a ticket type come back under its ID.
 */
export async function placeOrder(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const values = { name: text(form, "name"), email: text(form, "email"), promo_code: text(form, "promo_code") };
  const items = [...form.keys()]
    .filter((key) => key.startsWith(quantityPrefix))
    .map((key) => {
      const id = key.slice(quantityPrefix.length);
      const seats = text(form, seatsPrefix + id).split(",").filter(Boolean);
      return { ticket_type_id: id, quantity: Number(text(form, key)), ...(seats.length > 0 && { seat_ids: seats }) };
    })
    .filter((item) => Number.isInteger(item.quantity) && item.quantity > 0);
  const seatIds = new Set(items.flatMap((item) => item.seat_ids ?? []));
  if (items.length === 0) return { error: t.checkout.chooseTickets, values };

  const result = await reach(() =>
    api.POST("/public/events/{slug}/orders", {
      params: { path: { slug: text(form, "slug") } },
      body: {
        name: values.name,
        email: values.email,
        promo_code: values.promo_code.trim() || undefined,
        locale: lang,
        items,
        queue_token: text(form, "queue_token") || undefined,
      },
    }),
  );
  if (!result) return { error: t.errors.generic, values };
  const { data, error, response } = result;
  if (data) redirect(`/${lang}/orders/${encodeURIComponent(data.token)}`);
  if (response.status === 429) return { error: t.errors.rateLimited, values };
  if (response.status === 403) return { error: t.queue.over, values, queueOver: true };
  if (response.status === 404) return { error: t.checkout.eventGone, values };
  if (response.status === 422 && error?.fields) {
    const reasons: Record<string, string> = { ...t.reasons, ...t.checkout.reasons };
    const fields = Object.fromEntries(
      Object.entries(error.fields).map(([field, reason]) => [
        field,
        (seatIds.has(field) ? t.checkout.seatReasons[reason as keyof typeof t.checkout.seatReasons] : undefined) ??
          reasons[`${field}.${reason}`] ??
          reasons[reason] ??
          t.reasons.invalid,
      ]),
    );
    if (fields.items) return { error: t.checkout.chooseTickets, fields, values };
    return { fields, values };
  }
  return { error: t.errors.generic, values };
}
