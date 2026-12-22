import "server-only";
import type { Locale } from "@/i18n/locales";
import { visitorAddress } from "./api/client";
import { sessionToken } from "./session";

// Answers from the API that the browser takes straight, such as a stream or a file, passed
// through the website's server so the browser never holds the session token.

const eventPath = (organisationId: string, eventId: string) =>
  `/organisations/${encodeURIComponent(organisationId)}/events/${encodeURIComponent(eventId)}`;

/**
 * Asks the API for path and hands on its body with the headers headersOf picks. A refusal comes
 * back as its status alone. With a JSON body it posts that.
 */
async function passThrough(
  path: string,
  signal: AbortSignal,
  headers: HeadersInit,
  headersOf: (answer: Response) => HeadersInit,
  body?: string,
): Promise<Response> {
  const base = process.env.API_URL ?? "http://localhost:8200";
  let answer: Response;
  try {
    answer = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...headers, ...(body !== undefined && { "Content-Type": "application/json" }) },
      body,
      signal,
      cache: "no-store",
    });
  } catch {
    return new Response(null, { status: signal.aborted ? 499 : 502 });
  }
  if (!answer.ok || !answer.body) {
    await answer.body?.cancel();
    return new Response(null, { status: answer.status === 200 ? 502 : answer.status });
  }
  return new Response(answer.body, { headers: headersOf(answer) });
}

/** passThrough with the session as its bearer; 401 without one. */
async function passThroughSignedIn(
  path: string,
  signal: AbortSignal,
  accept: string,
  headersOf: (answer: Response) => HeadersInit,
  body?: string,
): Promise<Response> {
  const token = await sessionToken();
  if (!token) return new Response(null, { status: 401 });
  return await passThrough(path, signal, { Authorization: `Bearer ${token}`, Accept: accept }, headersOf, body);
}

const streamHeaders = () => ({
  "Content-Type": "text/event-stream; charset=utf-8",
  // no-transform keeps the server's compression from holding back each message.
  "Cache-Control": "no-store, no-transform",
  "X-Accel-Buffering": "no",
});

/** The answer to a question about the organisation's sales, as it is written; stops when the visitor leaves (signal). */
export async function salesAnswer(organisationId: string, question: string, signal: AbortSignal): Promise<Response> {
  return await passThroughSignedIn(`/organisations/${encodeURIComponent(organisationId)}/questions`, signal, "text/event-stream", streamHeaders, question);
}

/** The answer to a visitor's question about a published event, as it is written; stops when they leave (signal). */
export async function eventAnswer(slug: string, language: Locale, question: string, signal: AbortSignal): Promise<Response> {
  const visitor = await visitorAddress();
  return await passThrough(
    `/public/events/${encodeURIComponent(slug)}/questions?language=${language}`,
    signal,
    { Accept: "text/event-stream", ...(visitor && { "X-Forwarded-For": visitor }) },
    streamHeaders,
    question,
  );
}

/**
 * The event's live report. The API's stream goes on until the visitor leaves (signal) or the API
 * ends it; a refusal ends the browser's EventSource rather than retrying.
 */
export async function liveReport(organisationId: string, eventId: string, signal: AbortSignal): Promise<Response> {
  return await passThroughSignedIn(`${eventPath(organisationId, eventId)}/live`, signal, "text/event-stream", streamHeaders);
}

/** The CSV files an event can be downloaded as. */
export const exportFiles = ["orders.csv", "attendees.csv"] as const;

/** One of the event's CSV files, under the name the API gives it. */
export async function exportFile(organisationId: string, eventId: string, file: (typeof exportFiles)[number], signal: AbortSignal) {
  return await passThroughSignedIn(`${eventPath(organisationId, eventId)}/exports/${file}`, signal, "text/csv", (answer) => ({
    "Content-Type": answer.headers.get("Content-Type") ?? "text/csv; charset=utf-8",
    "Content-Disposition": answer.headers.get("Content-Disposition") ?? `attachment; filename="${file}"`,
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
  }));
}
