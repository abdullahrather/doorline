import { eventAnswer } from "@/lib/live";
import { localeOf } from "../../../locale";

/** The answer to a visitor's question about the event, as server-sent events while it is written. */
export async function POST(request: Request, { params }: RouteContext<"/[lang]/events/[slug]/ask">) {
  const lang = await localeOf(params);
  const { slug } = await params;
  return await eventAnswer(slug, lang, await request.text(), request.signal);
}
