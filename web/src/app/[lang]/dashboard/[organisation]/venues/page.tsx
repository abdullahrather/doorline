import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { canManage, organisation as getOrganisation, venues as getVenues } from "@/lib/dashboard";
import { deleteVenue } from "@/lib/organisers";
import { localeOf } from "../../../locale";
import { ActionButton, VenueForm } from "../../forms";
import { Disclosure, PageTitle, ReadOnlyNote, Section, countryName, listClass } from "../../ui";

export default async function VenuesPage({ params }: PageProps<"/[lang]/dashboard/[organisation]/venues">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const { organisation: id } = await params;
  const [organisation, venues] = await Promise.all([getOrganisation(lang, id), getVenues(lang, id)]);
  const manage = canManage(organisation.role);
  return (
    <>
      <PageTitle>{t.dashboard.venues.title}</PageTitle>
      {!manage && <ReadOnlyNote t={t} />}
      {venues.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-8 text-center text-muted">{t.dashboard.venues.none}</p>
      ) : (
        <ul className={listClass}>
          {venues.map((venue) => (
            <li key={venue.id} className="flex flex-col gap-2 px-5 py-4">
              <div>
                <p className="font-medium">{venue.name}</p>
                <p className="text-sm text-muted">
                  {venue.address}, {venue.city}, {countryName(venue.country, lang)}
                </p>
              </div>
              <Link
                href={`/${lang}/dashboard/${organisation.id}/venues/${venue.id}`}
                className="self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
              >
                {t.dashboard.venues.seatMap} →
              </Link>
              {manage && (
                <Disclosure label={t.dashboard.edit}>
                  <div className="flex max-w-sm flex-col gap-4">
                    <VenueForm t={t} lang={lang} organisation={organisation.id} venue={venue} />
                    <ActionButton
                      action={deleteVenue}
                      fields={{ lang, organisation: organisation.id, venue: venue.id }}
                      label={t.dashboard.delete}
                      confirm={t.dashboard.confirmDelete}
                      hold={t.dashboard.hold}
                      danger
                    />
                  </div>
                </Disclosure>
              )}
            </li>
          ))}
        </ul>
      )}
      {manage && (
        <div className="max-w-sm">
          <Section title={t.dashboard.venues.add}>
            <VenueForm t={t} lang={lang} organisation={organisation.id} />
          </Section>
        </div>
      )}
    </>
  );
}
