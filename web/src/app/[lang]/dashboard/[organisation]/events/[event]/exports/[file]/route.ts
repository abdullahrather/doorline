import { exportFile, exportFiles } from "@/lib/live";

/** The event's orders or attendees as a CSV download. */
export async function GET(request: Request, { params }: RouteContext<"/[lang]/dashboard/[organisation]/events/[event]/exports/[file]">) {
  const { organisation, event, file } = await params;
  const known = exportFiles.find((name) => name === file);
  if (!known) return new Response("Not found", { status: 404 });
  return await exportFile(organisation, event, known, request.signal);
}
