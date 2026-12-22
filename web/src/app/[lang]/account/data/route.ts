import { api } from "@/lib/api/client";
import { sessionToken } from "@/lib/session";

/** Everything kept about the signed-in person, as a download. */
export async function GET() {
  const token = await sessionToken();
  if (!token) return new Response("Sign in first", { status: 401 });
  const { data, response } = await api.GET("/me/export", { headers: { Authorization: `Bearer ${token}` } });
  if (!data) return new Response("Not available", { status: response.status === 401 ? 401 : 502 });
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="doorline-my-data.json"',
      "Cache-Control": "no-store",
    },
  });
}
