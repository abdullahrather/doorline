import type { APIRoute } from "astro";
import { readFileSync } from "node:fs";
import { root } from "../pages";

const picture = new URL("web/src/app/opengraph-image.png", root);

export const GET: APIRoute = () => new Response(readFileSync(picture), { headers: { "Content-Type": "image/png" } });
