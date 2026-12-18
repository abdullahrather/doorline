import "server-only";
import { sessionToken } from "./session";

/**
 * The event's live report, passed through from the API so the browser never holds the session
 * token. The API's stream goes on until the visitor leaves (signal) or the API ends it. A refusal
 * comes back as its status alone, which ends the browser's EventSource rather than retrying.
 */
export async function liveReport(organisationId: string, eventId: string, signal: AbortSignal): Promise<Response> {
  const token = await sessionToken();
  if (!token) return new Response(null, { status: 401 });
  const base = process.env.API_URL ?? "http://localhost:8200";
  const path = `/organisations/${encodeURIComponent(organisationId)}/events/${encodeURIComponent(eventId)}/live`;
  let answer: Response;
  try {
    answer = await fetch(base + path, { headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" }, signal, cache: "no-store" });
  } catch {
    return new Response(null, { status: signal.aborted ? 499 : 502 });
  }
  if (!answer.ok || !answer.body) {
    await answer.body?.cancel();
    return new Response(null, { status: answer.status === 200 ? 502 : answer.status });
  }
  return new Response(answer.body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      // no-transform keeps the server's compression from holding back each message.
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
