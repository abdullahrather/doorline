import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary } from "@/i18n/dictionaries";
import { canManage, organisation as getOrganisation, venues as getVenues } from "@/lib/dashboard";
import { aiAvailable } from "@/lib/public";
import { localeOf } from "../../../../locale";
import { EventForm } from "../../../forms";
import { linkClass } from "../../../../styles";
import { PageTitle, currencyOptions, timeZoneOptions } from "../../../ui";

export default async function NewEventPage({ params }: PageProps<"/[lang]/dashboard/[organisation]/events/new">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const { organisation: id } = await params;
  const [organisation, venues, ai] = await Promise.all([getOrganisation(lang, id), getVenues(lang, id), aiAvailable()]);
  if (!canManage(organisation.role)) notFound();
  return (
    <div className="flex max-w-xl flex-col gap-6">
      <PageTitle>{t.dashboard.events.createTitle}</PageTitle>
      {venues.length === 0 ? (
        <p>
          {t.dashboard.events.noVenues}{" "}
          <Link href={`/${lang}/dashboard/${organisation.id}/venues`} className={linkClass}>
            {t.dashboard.events.addVenue}
          </Link>
        </p>
      ) : (
        <div className="rounded-2xl border border-line bg-surface p-6 shadow-card">
          <EventForm
            t={t}
            lang={lang}
            organisation={organisation.id}
            venues={venues.map((venue) => ({ value: venue.id, label: `${venue.name}, ${venue.city}` }))}
            timeZones={timeZoneOptions()}
            currencies={currencyOptions(lang)}
            ai={ai}
          />
        </div>
      )}
    </div>
  );
}
