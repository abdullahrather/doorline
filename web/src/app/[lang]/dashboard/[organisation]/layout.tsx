import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { organisation as getOrganisation } from "@/lib/dashboard";
import { localeOf } from "../../locale";
import { Tabs } from "../forms";
import { Badge } from "../ui";

export default async function OrganisationLayout({ children, params }: LayoutProps<"/[lang]/dashboard/[organisation]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const { organisation: id } = await params;
  const organisation = await getOrganisation(lang, id);
  const base = `/${lang}/dashboard/${organisation.id}`;
  return (
    <>
      <div className="flex flex-col gap-1">
        <Link href={`/${lang}/dashboard`} className="text-sm text-muted hover:underline">
          {t.dashboard.title}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <p className="font-display text-3xl font-bold tracking-tight">{organisation.name}</p>
          <Badge>{t.dashboard.roles[organisation.role]}</Badge>
        </div>
      </div>
      <Tabs t={t} base={base} owner={organisation.role === "owner"} />
      {children}
    </>
  );
}
