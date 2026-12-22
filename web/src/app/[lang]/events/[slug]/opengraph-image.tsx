import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { getDictionary } from "@/i18n/dictionaries";
import { defaultLocale, hasLocale } from "@/i18n/locales";
import { publicEvent } from "@/lib/public";
import { formatWhen } from "../../dashboard/ui";
import { posterBackground } from "../../event-card";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Doorline event";

/** The picture shown when someone shares an event's page: its name, when and where, on its poster. */
export default async function Image({ params }: { params: Promise<{ lang: string; slug: string }> }) {
  const { lang: raw, slug } = await params;
  const lang = hasLocale(raw) ? raw : defaultLocale;
  const event = await publicEvent(slug, lang);
  if (!event) notFound();
  const t = getDictionary(lang);
  const display = await readFile(join(process.cwd(), "assets/fonts/SpaceGrotesk-Bold.ttf"));
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          color: "white",
          background: posterBackground(event.slug),
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontFamily: "Space Grotesk", fontSize: 34 }}>
          <svg width="56" height="56" viewBox="0 0 64 64">
            <path
              fill="white"
              fillRule="evenodd"
              d="M14 12H50a6 6 0 0 1 6 6v8a6 6 0 0 0 0 12v8a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6V38a6 6 0 0 0 0-12v-8a6 6 0 0 1 6-6ZM19 52V31a6.5 6.5 0 0 1 13 0v21Z"
            />
            <path fill="none" stroke="#34d399" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 5" d="M42 17v30" />
          </svg>
          Doorline
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontFamily: "Space Grotesk", fontSize: event.name.length > 40 ? 64 : 84, lineHeight: 1.05, letterSpacing: -2 }}>
            {event.name}
          </div>
          <div style={{ display: "flex", fontSize: 34, color: "rgba(255,255,255,0.85)" }}>
            {formatWhen(event.starts_at, event.time_zone, lang)}
          </div>
          <div style={{ display: "flex", fontSize: 34, color: "rgba(255,255,255,0.85)" }}>
            {event.venue.name}, {event.venue.city} · {t.event.by.replace("{name}", event.organisation_name)}
          </div>
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: "Space Grotesk", data: display, weight: 700, style: "normal" }] },
  );
}
