import type { ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";

/** A box around a part of a dashboard page. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-line p-5">
      <h2 className="font-display text-lg font-bold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="font-display text-2xl font-bold tracking-tight">{children}</h1>;
}

export function Badge({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "success" }) {
  const colours = tone === "success" ? "bg-success-bg text-success-fg" : "border border-line text-muted";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${colours}`}>{children}</span>;
}

export function ReadOnlyNote({ t }: { t: Dictionary }) {
  return <p className="rounded-md border border-line p-3 text-sm text-muted">{t.dashboard.readOnly}</p>;
}

/** A moment as the clocks in the time zone show it, with the zone's short name, such as "Sat, 1 May 2027, 19:30 CEST". */
export function formatWhen(iso: string, timeZone: string, lang: Locale): string {
  return new Intl.DateTimeFormat(lang, {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(iso));
}

/** Every IANA time zone this server knows, for a select, plus the one chosen already if it's another name. */
export function timeZoneOptions(current?: string) {
  const zones = Intl.supportedValuesOf("timeZone");
  if (current && !zones.includes(current)) zones.unshift(current);
  return zones.map((zone) => ({ value: zone, label: zone.replaceAll("_", " ") }));
}

/** Every ISO 4217 currency this server knows, with its name in the visitor's language, plus the one chosen already. */
export function currencyOptions(lang: Locale, current?: string) {
  const names = new Intl.DisplayNames([lang], { type: "currency" });
  const codes = Intl.supportedValuesOf("currency");
  if (current && !codes.includes(current)) codes.unshift(current);
  return codes.map((code) => ({ value: code, label: `${code} – ${names.of(code) ?? code}` }));
}

export function countryName(code: string, lang: Locale): string {
  try {
    return new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
