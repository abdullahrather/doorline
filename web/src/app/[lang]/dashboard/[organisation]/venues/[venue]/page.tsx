import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary } from "@/i18n/dictionaries";
import { canManage, organisation as getOrganisation, sections as getSections, venues as getVenues } from "@/lib/dashboard";
import { counted } from "@/lib/seat-map";
import { localeOf } from "../../../../locale";
import { PageTitle, ReadOnlyNote } from "../../../ui";
import { SeatMap } from "./seat-map";

export default async function SeatMapPage({ params }: PageProps<"/[lang]/dashboard/[organisation]/venues/[venue]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const s = t.dashboard.seats;
  const { organisation: organisationId, venue: venueId } = await params;
  const [organisation, venues, sections] = await Promise.all([
    getOrganisation(lang, organisationId),
    getVenues(lang, organisationId),
    getSections(lang, organisationId, venueId),
  ]);
  const venue = venues.find((v) => v.id === venueId);
  if (!venue) notFound();
  const manage = canManage(organisation.role);
  const seats = sections.flatMap((section) => section.seats);
  return (
    <>
      <div className="flex flex-col gap-2">
        <Link
          href={`/${lang}/dashboard/${organisation.id}/venues`}
          className="self-start text-sm text-muted transition-colors hover:text-foreground"
        >
          ← {s.back}
        </Link>
        <PageTitle>
          {s.title} · {venue.name}
        </PageTitle>
        <p className="text-muted tabular-nums">
          {[
            counted(sections.length, s.counts.section, lang),
            counted(seats.length, s.counts.seat, lang),
            counted(seats.filter((seat) => seat.kind === "wheelchair").length, s.counts.wheelchair, lang),
          ].join(" · ")}
        </p>
      </div>
      {!manage && <ReadOnlyNote t={t} />}
      <SeatMap
        t={t}
        ids={{ lang, organisation: organisation.id, venue: venue.id }}
        venueName={venue.name}
        sections={sections}
        manage={manage}
      />
    </>
  );
}
