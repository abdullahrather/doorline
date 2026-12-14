import "server-only";
import { cookies } from "next/headers";
import { api, type User } from "./api/client";

/** The cookie holding the API session token. Only the website's server reads it. */
export const SESSION_COOKIE = "doorline_session";

export async function sessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** The signed-in person, or null when there is no valid session. */
export async function currentUser(): Promise<User | null> {
  const token = await sessionToken();
  if (!token) return null;
  const { data, response } = await api.GET("/me", { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401) return null;
  if (!data) throw new Error(`GET /me answered ${response.status}`);
  return data;
}
