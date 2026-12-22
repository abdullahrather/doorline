import { notFound } from "next/navigation";
import { getDictionary } from "@/i18n/dictionaries";
import { aiAvailable, canManage, organisation as getOrganisation } from "@/lib/dashboard";
import { localeOf } from "../../../locale";
import { PageTitle } from "../../ui";
import { Ask } from "./ask";

export default async function AskPage({ params }: PageProps<"/[lang]/dashboard/[organisation]/ask">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const { organisation: id } = await params;
  const [organisation, ai] = await Promise.all([getOrganisation(lang, id), aiAvailable()]);
  if (!canManage(organisation.role) || !ai) notFound();
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <PageTitle>{t.dashboard.ask.title}</PageTitle>
        <p className="text-muted">{t.dashboard.ask.intro}</p>
      </div>
      <Ask t={t.dashboard.ask} path={`/${lang}/dashboard/${organisation.id}/ask/answer`} />
    </div>
  );
}
