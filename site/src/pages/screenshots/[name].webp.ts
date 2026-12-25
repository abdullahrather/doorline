import type { APIRoute } from "astro";
import { readdirSync, readFileSync } from "node:fs";
import { root } from "../../pages";

const folder = new URL("docs/screenshots/", root);

export const getStaticPaths = () => readdirSync(folder).map((file) => ({ params: { name: file.replace(/\.webp$/, "") } }));

export const GET: APIRoute = ({ params }) => new Response(readFileSync(new URL(`${params.name}.webp`, folder)), { headers: { "Content-Type": "image/webp" } });
