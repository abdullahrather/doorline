import { notFound } from "next/navigation";
import { getDictionary } from "@/i18n/dictionaries";
import { organisation as getOrganisation } from "@/lib/dashboard";
import { localeOf } from "../../../locale";
import { RenameForm } from "../../forms";
import { PageTitle, Section } from "../../ui";

export default async function SettingsPage({ params }: PageProps<"/[lang]/dashboard/[organisation]/settings">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const { organisation: id } = await params;
  const organisation = await getOrganisation(lang, id);
  if (organisation.role !== "owner") notFound();
  return (
    <>
      <PageTitle>{t.dashboard.settings.title}</PageTitle>
      <div className="max-w-sm">
        <Section title={t.dashboard.settings.rename}>
          <RenameForm t={t} lang={lang} organisation={organisation.id} name={organisation.name} />
        </Section>
      </div>
    </>
  );
}
