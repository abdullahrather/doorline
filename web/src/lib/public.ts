import "server-only";
import { cache } from "react";
import type { Locale } from "@/i18n/locales";
import { api } from "./api/client";
import type { components } from "./api/schema";
import { reach } from "./form-data";

export type PublicEvent = components["schemas"]["PublicEvent"];
export type PublicEventSummary = components["schemas"]["PublicEventSummary"];
export type SalesStatus = components["schemas"]["SalesStatus"];

/** Published events that haven't ended, soonest first, for the home page, with their names in the visitor's language. */
export async function upcomingEvents(language: Locale): Promise<PublicEventSummary[]> {
  const { data, response } = await api.GET("/public/events", { params: { query: { language } } });
  if (!data) throw new Error(`GET /public/events answered ${response.status}`);
  return data;
}

/** A published event by its address, in the visitor's language where the organiser added it, or null when there is none. The page, its metadata and its
 * share image ask once per request. */
export const publicEvent = cache(async (slug: string, language: Locale): Promise<PublicEvent | null> => {
  const { data, response } = await api.GET("/public/events/{slug}", { params: { path: { slug }, query: { language } } });
  if (response.status === 404) return null;
  if (!data) throw new Error(`GET /public/events/{slug} answered ${response.status}`);
  return data;
});

/** Whether the API has an AI model set up; without one, or without an answer, its controls stay hidden. */
export const aiAvailable = cache(async () => (await reach(() => api.GET("/features")))?.data?.ai ?? false);

/** The seats a published event sells, with which are free; asked for when the page is. */
export async function publicSeats(slug: string): Promise<components["schemas"]["PublicSeatMap"]> {
  const { data, response } = await api.GET("/public/events/{slug}/seats", { params: { path: { slug } } });
  if (!data) throw new Error(`GET /public/events/{slug}/seats answered ${response.status}`);
  return data;
}

export type Order = components["schemas"]["Order"];
export type OrderStatus = components["schemas"]["OrderStatus"];

/** An order by the secret token in the buyer's link, or null when there is none. */
export async function orderByToken(token: string): Promise<Order | null> {
  const { data, response } = await api.GET("/public/orders/{token}", { params: { path: { token } } });
  if (response.status === 404) return null;
  if (!data) throw new Error(`GET /public/orders/{token} answered ${response.status}`);
  return data;
}

/** What the payment form needs to take the order's payment: Stripe's client secret, or why there is none. */
export type PaymentStart = { clientSecret: string } | { unavailable: "no_payments" | "not_payable" };

export async function startPayment(token: string): Promise<PaymentStart> {
  const { data, response } = await api.POST("/public/orders/{token}/payment", { params: { path: { token } } });
  if (data) return { clientSecret: data.client_secret };
  if (response.status === 503) return { unavailable: "no_payments" };
  if (response.status === 409) return { unavailable: "not_payable" };
  throw new Error(`POST /public/orders/{token}/payment answered ${response.status}`);
}

export type HeldTicket = components["schemas"]["HeldTicket"];

/** A ticket someone was sent, by the token in their link, or null when the link doesn't work. */
export async function heldTicket(token: string): Promise<HeldTicket | null> {
  const { data, response } = await api.GET("/public/tickets/{token}", { params: { path: { token } } });
  if (response.status === 404) return null;
  if (!data) throw new Error(`GET /public/tickets/{token} answered ${response.status}`);
  return data;
}
