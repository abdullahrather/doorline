import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { organisations, signedInUser } from "@/lib/dashboard";
import { localeOf } from "../locale";
import { CreateOrganisationForm } from "./forms";
import { Badge, PageTitle, Section } from "./ui";

export default async function OrganisationsPage({ params }: PageProps<"/[lang]/dashboard">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  await signedInUser(lang, `/${lang}/dashboard`);
  const list = await organisations(lang);
  return (
    <>
      <div className="flex flex-col gap-2">
        <PageTitle>{t.dashboard.title}</PageTitle>
        <p className="text-muted">{t.dashboard.intro}</p>
      </div>
      {list.length === 0 ? (
        <p>{t.dashboard.none}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
          {list.map((organisation) => (
            <li key={organisation.id}>
              <Link
                href={`/${lang}/dashboard/${organisation.id}`}
                className="flex items-center justify-between gap-4 px-5 py-4 font-medium hover:bg-line/40"
              >
                {organisation.name}
                <Badge>{t.dashboard.roles[organisation.role]}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="max-w-sm">
        <Section title={t.dashboard.create.title}>
          <CreateOrganisationForm t={t} lang={lang} />
        </Section>
      </div>
    </>
  );
}
