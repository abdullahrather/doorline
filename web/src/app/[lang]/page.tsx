import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { upcomingEvents, type PublicEventSummary } from "@/lib/public";
import { Skeleton } from "./dashboard/ui";
import { EventCard } from "./event-card";
import { localeOf } from "./locale";
import { Arrival, PageSlide, StandIn } from "./motion";
import { buttonClass } from "./styles";
import { TicketArt } from "./ui";

export default async function Home({ params }: PageProps<"/[lang]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <PageSlide>
      <main className="flex flex-1 flex-col">
        <section className="relative overflow-hidden">
          <div
            aria-hidden
            className="absolute inset-0 bg-[radial-gradient(50%_60%_at_80%_30%,rgb(52_211_153/0.18),transparent),radial-gradient(40%_50%_at_10%_90%,rgb(21_128_61/0.12),transparent)]"
          />
          <div className="relative mx-auto grid w-full max-w-6xl items-center gap-12 px-6 py-20 lg:grid-cols-[1.2fr_1fr] lg:py-28">
            <div className="flex animate-enter flex-col items-start gap-6">
              <span className="rounded-full border border-line bg-surface px-3 py-1 text-sm font-medium text-muted shadow-sm">
                {t.home.tagline}
              </span>
              <h1 className="font-display text-5xl leading-[1.05] font-bold tracking-tight text-balance sm:text-6xl">
                {t.home.headline}
              </h1>
              <p className="max-w-xl text-lg text-muted">{t.home.intro}</p>
              <div className="mt-2 flex flex-wrap gap-3">
                <Link href={`/${lang}/sign-up`} className={buttonClass()}>
                  {t.nav.signUp}
                </Link>
                <a href="#events" className={buttonClass("secondary")}>
                  {t.home.browse}
                </a>
              </div>
            </div>
            <div className="hidden justify-center rounded-[2rem] bg-night py-16 shadow-pop lg:flex">
              <TicketArt />
            </div>
          </div>
        </section>

        <section className="border-y border-line bg-surface">
          <ul className="mx-auto grid w-full max-w-6xl gap-8 px-6 py-12 sm:grid-cols-3">
            {t.home.features.map((feature, i) => (
              <li key={feature.title} className="flex flex-col gap-2">
                <span className="font-display text-sm font-bold text-primary">0{i + 1}</span>
                <p className="font-display text-xl font-bold tracking-tight">{feature.title}</p>
                <p className="text-muted">{feature.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="events" className="mx-auto flex w-full max-w-6xl scroll-mt-20 flex-col gap-8 px-6 py-16">
          <div className="flex flex-col gap-2">
            <h2 className="font-display text-3xl font-bold tracking-tight">{t.home.upcoming}</h2>
            <p className="text-muted">{t.home.upcomingIntro}</p>
          </div>
          <Suspense
            fallback={
              <StandIn>
                <EventsSkeleton />
              </StandIn>
            }
          >
            <Arrival>
              <Upcoming t={t} lang={lang} />
            </Arrival>
          </Suspense>
        </section>
      </main>
    </PageSlide>
  );
}

// Read on each visit, so a newly published event shows at once.
async function Upcoming({ t, lang }: { t: Dictionary; lang: Locale }) {
  let events: PublicEventSummary[];
  try {
    events = await upcomingEvents(lang);
  } catch (error) {
    unstable_rethrow(error);
    // The rest of the home page still works without the API.
    console.error("Doorline API unreachable", error);
    return <p className="rounded-2xl border border-dashed border-line p-8 text-center text-muted">{t.home.unavailable}</p>;
  }
  if (events.length === 0) {
    return <p className="rounded-2xl border border-dashed border-line p-8 text-center text-muted">{t.home.noEvents}</p>;
  }
  return (
    <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {events.map((event) => (
        <EventCard key={event.slug} t={t} lang={lang} event={event} />
      ))}
    </ul>
  );
}

function EventsSkeleton() {
  return (
    <div aria-busy className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="overflow-hidden rounded-2xl border border-line bg-surface">
          <Skeleton className="h-36 rounded-none" />
          <div className="flex flex-col gap-3 p-5">
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
      ))}
    </div>
  );
}
