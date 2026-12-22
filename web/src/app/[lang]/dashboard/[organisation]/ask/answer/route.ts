import { salesAnswer } from "@/lib/live";

/** The answer to a question about the organisation's sales, as server-sent events while it is written. */
export async function POST(request: Request, { params }: RouteContext<"/[lang]/dashboard/[organisation]/ask/answer">) {
  const { organisation } = await params;
  return await salesAnswer(organisation, await request.text(), request.signal);
}
