import type { ReactNode } from "react";
import { getDictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";

/** The account pages: the form on the right, and on wide screens Doorline's brand panel on the left. */
export function FormPage({
  lang,
  title,
  intro,
  children,
}: {
  lang: Locale;
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  const t = getDictionary(lang);
  return (
    <main className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden border-r border-white/5 bg-night text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          aria-hidden
          className="absolute inset-0 bg-[radial-gradient(60%_50%_at_20%_10%,rgb(52_211_153/0.22),transparent),radial-gradient(50%_40%_at_90%_90%,rgb(21_128_61/0.35),transparent)]"
        />
        <div
          aria-hidden
          className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:32px_32px] [mask-image:radial-gradient(70%_60%_at_50%_40%,black,transparent)]"
        />
        <div className="relative flex flex-1 items-center justify-center py-12">
          <TicketArt />
        </div>
        <div className="relative max-w-md">
          <p className="font-display text-3xl font-bold tracking-tight">{t.home.tagline}</p>
          <p className="mt-3 text-white/70">{t.home.intro}</p>
        </div>
      </aside>
      <div className="flex items-start justify-center px-6 py-12 sm:py-20">
        <div className="flex w-full max-w-sm animate-enter flex-col gap-8">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-3xl font-bold tracking-tight">{title}</h1>
            {intro && <p className="text-muted">{intro}</p>}
          </div>
          {children}
        </div>
      </div>
    </main>
  );
}

/** A ticket with a code that a scanner line sweeps, then marks valid. Decoration only. */
export function TicketArt() {
  // A fixed pattern, so the server and the browser draw the same code.
  const cells = "111000111101000101111000111000010000011011001000010110111000010101001010111010111".split("");
  return (
    <div aria-hidden className="relative w-72 animate-float">
      <div className="absolute -inset-6 rounded-[2rem] bg-mint/20 blur-2xl" />
      <div className="relative rounded-2xl bg-white p-6 text-night shadow-2xl">
        <div className="absolute top-[58%] -left-3 size-6 rounded-full bg-night" />
        <div className="absolute top-[58%] -right-3 size-6 rounded-full bg-night" />
        <div className="flex items-center justify-between">
          <div className="h-2.5 w-24 rounded-full bg-night/80" />
          <div className="h-2.5 w-10 rounded-full bg-night/20" />
        </div>
        <div className="mt-3 h-2 w-36 rounded-full bg-night/20" />
        <div className="relative mx-auto mt-6 grid w-40 grid-cols-9 gap-1 overflow-hidden rounded-lg p-2">
          {cells.map((on, i) => (
            <span key={i} className={`aspect-square rounded-[2px] ${on === "1" ? "bg-night" : "bg-transparent"}`} />
          ))}
          <span className="absolute inset-x-0 h-0.5 animate-scan bg-mint shadow-[0_0_12px_2px_rgb(52_211_153/0.8)]" />
        </div>
        <div className="mt-6 border-t-2 border-dashed border-night/15 pt-4">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-full bg-primary text-white">
              <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                <path d="m3.5 8.5 3 3 6-7" />
              </svg>
            </span>
            <div className="h-2.5 w-20 rounded-full bg-primary/70" />
          </div>
        </div>
      </div>
    </div>
  );
}
