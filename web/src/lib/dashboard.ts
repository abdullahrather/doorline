import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import type { Locale } from "@/i18n/locales";
import { api, type User } from "./api/client";
import type { components } from "./api/schema";
import { currentUser, sessionToken } from "./session";

export type Organisation = components["schemas"]["Organisation"];
export type Members = components["schemas"]["Members"];
export type Venue = components["schemas"]["Venue"];
export type Event = components["schemas"]["Event"];
export type EventDetail = components["schemas"]["EventDetail"];
export type TicketType = components["schemas"]["TicketType"];
export type Role = components["schemas"]["Role"];
export type EventOrder = components["schemas"]["EventOrder"];
export type PromoCode = components["schemas"]["PromoCode"];
export type Entrance = components["schemas"]["Entrance"];
export type CheckInCounts = components["schemas"]["CheckInCounts"];
export type Attendee = components["schemas"]["Attendee"];
export type EventTranslation = components["schemas"]["EventTranslation"];
export type OrderCheck = components["schemas"]["OrderCheck"];
export type EventMessage = components["schemas"]["EventMessage"];

// What the dashboard pages read. Each call happens once per request, however many parts of the
// page ask. Without a session the visitor signs in first and comes back here.

function signIn(lang: Locale, back: string): never {
  redirect(`/${lang}/sign-in?next=${encodeURIComponent(back)}`);
}

async function headers(lang: Locale, back: string) {
  const token = await sessionToken();
  if (!token) signIn(lang, back);
  return { Authorization: `Bearer ${token}` };
}

/**
 * The data of an answer; 401 signs in again and 404 is not found. So is 422: these calls send no
 * body, so the API only refuses the ID in the address, such as one that isn't a UUID.
 */
export async function dataOf<T>(lang: Locale, back: string, answer: { data?: T; response: Response }): Promise<T> {
  const { status } = answer.response;
  if (status === 401) signIn(lang, back);
  if (status === 404 || status === 422) notFound();
  if (answer.data === undefined) throw new Error(`The API answered ${status}`);
  return answer.data;
}

export const signedInUser = cache(async (lang: Locale, back: string): Promise<User> => {
  const user = await currentUser();
  if (!user) signIn(lang, back);
  return user;
});

export const organisations = cache(async (lang: Locale) => {
  const back = `/${lang}/dashboard`;
  return await dataOf(lang, back, await api.GET("/organisations", { headers: await headers(lang, back) }));
});

export const organisation = cache(async (lang: Locale, organisationId: string) => {
  const back = `/${lang}/dashboard/${organisationId}`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}", { headers: await headers(lang, back), params: { path: { organisationId } } }),
  );
});

export const members = cache(async (lang: Locale, organisationId: string) => {
  const back = `/${lang}/dashboard/${organisationId}/members`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/members", {
      headers: await headers(lang, back),
      params: { path: { organisationId } },
    }),
  );
});

export const venues = cache(async (lang: Locale, organisationId: string) => {
  const back = `/${lang}/dashboard/${organisationId}/venues`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/venues", {
      headers: await headers(lang, back),
      params: { path: { organisationId } },
    }),
  );
});

/** A venue's seat map: its sections with their seats. */
export const sections = cache(async (lang: Locale, organisationId: string, venueId: string) => {
  const back = `/${lang}/dashboard/${organisationId}/venues/${venueId}`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/venues/{venueId}/sections", {
      headers: await headers(lang, back),
      params: { path: { organisationId, venueId } },
    }),
  );
});

/** The event's versions in the website's languages. */
export const eventTranslations = cache(async (lang: Locale, organisationId: string, eventId: string) => {
  const back = `/${lang}/dashboard/${organisationId}/events/${eventId}`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/events/{eventId}/translations", {
      headers: await headers(lang, back),
      params: { path: { organisationId, eventId } },
    }),
  );
});

export const orderChecks = cache(async (lang: Locale, organisationId: string, eventId: string) => {
  const back = `/${lang}/dashboard/${organisationId}/events/${eventId}`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/events/{eventId}/order-checks", {
      headers: await headers(lang, back),
      params: { path: { organisationId, eventId } },
    }),
  );
});

export const events = cache(async (lang: Locale, organisationId: string) => {
  const back = `/${lang}/dashboard/${organisationId}`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/events", {
      headers: await headers(lang, back),
      params: { path: { organisationId } },
    }),
  );
});

export const event = cache(async (lang: Locale, organisationId: string, eventId: string) => {
  const back = `/${lang}/dashboard/${organisationId}/events/${eventId}`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/events/{eventId}", {
      headers: await headers(lang, back),
      params: { path: { organisationId, eventId } },
    }),
  );
});

/** The event's confirmed and refunded orders, newest first, 50 at a time; q searches the buyers' names and emails. */
export const eventOrders = cache(async (lang: Locale, organisationId: string, eventId: string, q = "", after?: string) => {
  const back = `/${lang}/dashboard/${organisationId}/events/${eventId}`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/events/{eventId}/orders", {
      headers: await headers(lang, back),
      params: { path: { organisationId, eventId }, query: { q: q || undefined, after } },
    }),
  );
});

/** The event's promo codes, newest first, with their uses. */
export const promoCodes = cache(async (lang: Locale, organisationId: string, eventId: string) => {
  const back = `/${lang}/dashboard/${organisationId}/events/${eventId}`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/events/{eventId}/promo-codes", {
      headers: await headers(lang, back),
      params: { path: { organisationId, eventId } },
    }),
  );
});

/** The event's entrances, oldest first, with the ticket types each admits. */
export const entrances = cache(async (lang: Locale, organisationId: string, eventId: string) => {
  const back = `/${lang}/dashboard/${organisationId}/events/${eventId}`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/events/{eventId}/entrances", {
      headers: await headers(lang, back),
      params: { path: { organisationId, eventId } },
    }),
  );
});

/** How many valid tickets are checked in, per ticket type and per entrance. */
export const checkInCounts = cache(async (lang: Locale, organisationId: string, eventId: string) => {
  const back = `/${lang}/dashboard/${organisationId}/events/${eventId}`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/events/{eventId}/door/counts", {
      headers: await headers(lang, back),
      params: { path: { organisationId, eventId } },
    }),
  );
});

/** The event's sales and check-ins as they are now; the page follows changes from here. */
export const eventReport = cache(async (lang: Locale, organisationId: string, eventId: string) => {
  const back = `/${lang}/dashboard/${organisationId}/events/${eventId}`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/events/{eventId}/report", {
      headers: await headers(lang, back),
      params: { path: { organisationId, eventId } },
    }),
  );
});

/** A page of the event's tickets and whom each is for; q searches names and emails. */
export const attendees = cache(async (lang: Locale, organisationId: string, eventId: string, q: string, after?: string) => {
  const back = `/${lang}/dashboard/${organisationId}/events/${eventId}/attendees`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/events/{eventId}/attendees", {
      headers: await headers(lang, back),
      params: { path: { organisationId, eventId }, query: { q: q || undefined, after } },
    }),
  );
});

/** The messages sent to the event's ticket holders, newest first. */
export const eventMessages = cache(async (lang: Locale, organisationId: string, eventId: string) => {
  const back = `/${lang}/dashboard/${organisationId}/events/${eventId}`;
  return await dataOf(
    lang,
    back,
    await api.GET("/organisations/{organisationId}/events/{eventId}/messages", {
      headers: await headers(lang, back),
      params: { path: { organisationId, eventId } },
    }),
  );
});

/** Owners and managers change events and venues; door staff only look. */
export function canManage(role: Role): boolean {
  return role === "owner" || role === "manager";
}
