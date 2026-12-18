import "server-only";
import { sessionToken } from "./session";

// Answers from the API that the browser takes straight, such as a stream or a file, passed
// through the website's server so the browser never holds the session token.

const eventPath = (organisationId: string, eventId: string) =>
  `/organisations/${encodeURIComponent(organisationId)}/events/${encodeURIComponent(eventId)}`;

/**
 * Asks the API for path with the session as its bearer and hands on its body with the headers
 * headersOf picks. A refusal comes back as its status alone.
 */
async function passThrough(
  path: string,
  signal: AbortSignal,
  accept: string,
  headersOf: (answer: Response) => HeadersInit,
): Promise<Response> {
  const token = await sessionToken();
  if (!token) return new Response(null, { status: 401 });
  const base = process.env.API_URL ?? "http://localhost:8200";
  let answer: Response;
  try {
    answer = await fetch(base + path, { headers: { Authorization: `Bearer ${token}`, Accept: accept }, signal, cache: "no-store" });
  } catch {
    return new Response(null, { status: signal.aborted ? 499 : 502 });
  }
  if (!answer.ok || !answer.body) {
    await answer.body?.cancel();
    return new Response(null, { status: answer.status === 200 ? 502 : answer.status });
  }
  return new Response(answer.body, { headers: headersOf(answer) });
}

/**
 * The event's live report. The API's stream goes on until the visitor leaves (signal) or the API
 * ends it; a refusal ends the browser's EventSource rather than retrying.
 */
export async function liveReport(organisationId: string, eventId: string, signal: AbortSignal): Promise<Response> {
  return await passThrough(`${eventPath(organisationId, eventId)}/live`, signal, "text/event-stream", () => ({
    "Content-Type": "text/event-stream; charset=utf-8",
    // no-transform keeps the server's compression from holding back each message.
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  }));
}

/** The CSV files an event can be downloaded as. */
export const exportFiles = ["orders.csv", "attendees.csv"] as const;

/** One of the event's CSV files, under the name the API gives it. */
export async function exportFile(organisationId: string, eventId: string, file: (typeof exportFiles)[number], signal: AbortSignal) {
  return await passThrough(`${eventPath(organisationId, eventId)}/exports/${file}`, signal, "text/csv", (answer) => ({
    "Content-Type": answer.headers.get("Content-Type") ?? "text/csv; charset=utf-8",
    "Content-Disposition": answer.headers.get("Content-Disposition") ?? `attachment; filename="${file}"`,
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
  }));
}
