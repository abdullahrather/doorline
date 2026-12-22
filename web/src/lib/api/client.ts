import "server-only";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

/** The Doorline API, called only from the website's server. */
export const api = createClient<paths>({
  baseUrl: process.env.API_URL ?? "http://localhost:8200",
  // Looked up on each call, so tests can replace fetch.
  fetch: async (request) => {
    const visitor = await visitorAddress();
    if (visitor) request.headers.set("X-Forwarded-For", visitor);
    return fetch(request);
  },
});

/**
 * Who the website is asking for, as the request to the website named them, so the API's rate
 * limits count each visitor and not the website. The API believes it only from TRUSTED_PROXIES.
 */
export async function visitorAddress(): Promise<string | undefined> {
  try {
    return (await headers()).get("x-forwarded-for") ?? undefined;
  } catch (error) {
    // Next's own signals go on up; outside a request there is no visitor.
    unstable_rethrow(error);
    return undefined;
  }
}

export type User = components["schemas"]["User"];
export type ApiError = components["schemas"]["Error"];
