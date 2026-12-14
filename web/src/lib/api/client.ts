import "server-only";
import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

/** The Doorline API, called only from the website's server. */
export const api = createClient<paths>({
  baseUrl: process.env.API_URL ?? "http://localhost:8200",
  // Looked up on each call, so tests can replace fetch.
  fetch: (request) => fetch(request),
});

export type User = components["schemas"]["User"];
export type ApiError = components["schemas"]["Error"];
