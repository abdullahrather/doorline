import type { APIRoute } from "astro";
import icon from "../../../web/src/app/icon.svg?raw";

export const GET: APIRoute = () => new Response(icon, { headers: { "Content-Type": "image/svg+xml" } });
