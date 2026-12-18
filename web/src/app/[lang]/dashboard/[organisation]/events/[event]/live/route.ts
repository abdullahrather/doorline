import { liveReport } from "@/lib/live";

/** The event's report each time it changes, as server-sent events. */
export async function GET(request: Request, { params }: RouteContext<"/[lang]/dashboard/[organisation]/events/[event]/live">) {
  const { organisation, event } = await params;
  return await liveReport(organisation, event, request.signal);
}
