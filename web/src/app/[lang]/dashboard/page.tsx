import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { organisations, signedInUser } from "@/lib/dashboard";
import { localeOf } from "../locale";
import { CreateOrganisationForm } from "./forms";
import { Avatar, Badge, Chevron, PageTitle, Section, listClass, rowLinkClass } from "./ui";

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
        <p className="rounded-2xl border border-dashed border-line p-8 text-center text-muted">{t.dashboard.none}</p>
      ) : (
        <ul className={listClass}>
          {list.map((organisation) => (
            <li key={organisation.id}>
              <Link href={`/${lang}/dashboard/${organisation.id}`} className={rowLinkClass}>
                <Avatar name={organisation.name} />
                <span className="font-medium">{organisation.name}</span>
                <Badge>{t.dashboard.roles[organisation.role]}</Badge>
                <Chevron />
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
