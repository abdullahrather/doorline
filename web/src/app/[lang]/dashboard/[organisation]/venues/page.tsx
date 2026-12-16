import { getDictionary } from "@/i18n/dictionaries";
import { canManage, organisation as getOrganisation, venues as getVenues } from "@/lib/dashboard";
import { deleteVenue } from "@/lib/organisers";
import { localeOf } from "../../../locale";
import { ActionButton, VenueForm } from "../../forms";
import { PageTitle, ReadOnlyNote, Section, countryName } from "../../ui";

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
        <p className="text-muted">{t.dashboard.venues.none}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
          {venues.map((venue) => (
            <li key={venue.id} className="flex flex-col gap-2 px-5 py-4">
              <div>
                <p className="font-medium">{venue.name}</p>
                <p className="text-sm text-muted">
                  {venue.address}, {venue.city}, {countryName(venue.country, lang)}
                </p>
              </div>
              {manage && (
                <details>
                  <summary className="cursor-pointer text-sm font-medium text-primary">{t.dashboard.edit}</summary>
                  <div className="flex max-w-sm flex-col gap-4 pt-3">
                    <VenueForm t={t} lang={lang} organisation={organisation.id} venue={venue} />
                    <ActionButton
                      action={deleteVenue}
                      fields={{ lang, organisation: organisation.id, venue: venue.id }}
                      label={t.dashboard.delete}
                      confirm={t.dashboard.confirmDelete}
                      danger
                    />
                  </div>
                </details>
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
