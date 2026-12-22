import Link from "next/link";
import type { ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { buttonClass, initials, inputClass } from "../styles";

/** A card around a part of a dashboard page. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="@container flex flex-col gap-5 rounded-2xl border border-line bg-surface p-6 shadow-card">
      <h2 className="font-display text-lg font-bold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

/** A list drawn as one card with rows. */
export const listClass = "flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card";

/** A row of a list card that opens something. */
export const rowLinkClass = "group flex items-center gap-4 px-5 py-4 transition-colors duration-150 hover:bg-surface-2";

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="font-display text-2xl font-bold tracking-tight">{children}</h1>;
}

export function Badge({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "success" }) {
  const colours = tone === "success" ? "bg-success-bg text-success-fg" : "border border-line text-muted";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${colours}`}>
      {tone === "success" && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/** A square with someone's or something's initials. */
export function Avatar({ name, size = "md" }: { name: string; size?: "md" | "lg" }) {
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-xl bg-primary/12 font-display font-bold text-success-fg ${size === "lg" ? "size-12 text-lg" : "size-10 text-sm"}`}
    >
      {initials(name)}
    </span>
  );
}

/** The arrow at the end of a row that opens something. */
export function Chevron() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 20 20"
      className="ml-auto size-5 shrink-0 text-muted transition-transform duration-150 group-hover:translate-x-0.5"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m8 5 5 5-5 5" />
    </svg>
  );
}

/** The month and day of a moment as the clocks in the time zone show them, for a calendar tile. */
export function calendarParts(iso: string, timeZone: string, lang: Locale): { month: string; day: string } {
  const parts = new Intl.DateTimeFormat(lang, { timeZone, month: "short", day: "numeric" }).formatToParts(new Date(iso));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { month: part("month").replace(".", ""), day: part("day") };
}

export function CalendarTile({ iso, timeZone, lang }: { iso: string; timeZone: string; lang: Locale }) {
  const { month, day } = calendarParts(iso, timeZone, lang);
  return (
    <span aria-hidden className="flex w-14 shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-surface text-center">
      <span className="bg-primary py-0.5 text-[0.7rem] font-bold tracking-wide text-on-primary uppercase">{month}</span>
      <span className="py-1 font-display text-xl font-bold text-foreground">{day}</span>
    </span>
  );
}

/** A part that opens on a click, such as a form to change a row. */
export function Disclosure({ label, open, children }: { label: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="disclosure group/disclosure" open={open}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-lg py-1 text-sm font-medium text-primary [&::-webkit-details-marker]:hidden">
        {label}
        <svg
          aria-hidden
          viewBox="0 0 20 20"
          className="size-4 transition-transform duration-200 group-open/disclosure:rotate-180"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m5 8 5 5 5-5" />
        </svg>
      </summary>
      <div className="animate-enter pt-4">{children}</div>
    </details>
  );
}

export function ReadOnlyNote({ t }: { t: Dictionary }) {
  return <p className="rounded-xl border border-line bg-surface-2 p-3 text-sm text-muted">{t.dashboard.readOnly}</p>;
}

/** A grey stand-in while a part of the page loads. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-lg bg-surface-2 ${className}`} />;
}

/** A list card's stand-in. */
export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className={listClass}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-4">
          <Skeleton className="size-12 rounded-xl" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-72 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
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

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What a searchable list's address asks for: the search, and the cursor of the page. */
export function listQuery(search: Record<string, string | string[] | undefined>): { q: string; after?: string } {
  return {
    q: (typeof search.q === "string" ? search.q : "").trim().slice(0, 200),
    after: typeof search.after === "string" && uuid.test(search.after) ? search.after : undefined,
  };
}

/** The address of a searchable list at path, with a search and a page's cursor. */
export function listLink(path: string, q: string, after?: string): string {
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (after) query.set("after", after);
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

/** Searches the list at path by name or email. */
export function ListSearch({ t, id, path, q }: { t: Dictionary; id: string; path: string; q: string }) {
  const l = t.dashboard.list;
  return (
    <form role="search" action={path} className="flex w-full max-w-md gap-2">
      <label htmlFor={id} className="sr-only">
        {l.search}
      </label>
      <input id={id} name="q" type="search" defaultValue={q} placeholder={l.search} maxLength={200} className={inputClass} />
      <button type="submit" className={buttonClass("secondary")}>
        {l.searchButton}
      </button>
    </form>
  );
}

/** What stands in for a list without entries: none, or that nobody matches the search. */
export function ListEmpty({ t, path, q, none }: { t: Dictionary; path: string; q: string; none: string }) {
  const l = t.dashboard.list;
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-line p-8 text-muted">
      <p>{q ? l.noMatch.replace("{q}", () => q) : none}</p>
      {q && (
        <Link href={path} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          {l.clear}
        </Link>
      )}
    </div>
  );
}

/** Links from a page of the list at path to the first and the next. */
export function ListPages({ t, path, q, after, next }: { t: Dictionary; path: string; q: string; after?: string; next?: string }) {
  if (!after && !next) return null;
  const l = t.dashboard.list;
  return (
    <nav className="flex flex-wrap justify-between gap-3">
      {after ? (
        <Link href={listLink(path, q)} className={buttonClass("secondary", "sm")}>
          {l.first}
        </Link>
      ) : (
        <span />
      )}
      {next && (
        <Link href={listLink(path, q, next)} className={buttonClass("secondary", "sm")}>
          {l.next} →
        </Link>
      )}
    </nav>
  );
}
