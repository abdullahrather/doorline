import "server-only";
import { cache } from "react";
import { api } from "./api/client";
import type { components } from "./api/schema";

export type PublicEvent = components["schemas"]["PublicEvent"];
export type PublicEventSummary = components["schemas"]["PublicEventSummary"];
export type SalesStatus = components["schemas"]["SalesStatus"];

/** Published events that haven't ended, soonest first, for the home page. */
export async function upcomingEvents(): Promise<PublicEventSummary[]> {
  const { data, response } = await api.GET("/public/events");
  if (!data) throw new Error(`GET /public/events answered ${response.status}`);
  return data;
}

/** A published event by its address, or null when there is none. The page, its metadata and its
 * share image ask once per request. */
export const publicEvent = cache(async (slug: string): Promise<PublicEvent | null> => {
  const { data, response } = await api.GET("/public/events/{slug}", { params: { path: { slug } } });
  if (response.status === 404) return null;
  if (!data) throw new Error(`GET /public/events/{slug} answered ${response.status}`);
  return data;
});
