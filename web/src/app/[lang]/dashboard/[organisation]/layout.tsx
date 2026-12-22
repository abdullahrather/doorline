import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { canManage, organisation as getOrganisation } from "@/lib/dashboard";
import { aiAvailable } from "@/lib/public";
import { localeOf } from "../../locale";
import { Tabs } from "../forms";
import { Avatar, Badge } from "../ui";

export default async function OrganisationLayout({ children, params }: LayoutProps<"/[lang]/dashboard/[organisation]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  const { organisation: id } = await params;
  const [organisation, ai] = await Promise.all([getOrganisation(lang, id), aiAvailable()]);
  const base = `/${lang}/dashboard/${organisation.id}`;
  return (
    <>
      <div className="flex flex-col gap-3">
        <Link href={`/${lang}/dashboard`} className="self-start text-sm text-muted transition-colors hover:text-foreground">
          ← {t.dashboard.title}
        </Link>
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={organisation.name} size="lg" />
          <p className="font-display text-3xl font-bold tracking-tight">{organisation.name}</p>
          <Badge>{t.dashboard.roles[organisation.role]}</Badge>
        </div>
      </div>
      <Tabs t={t} base={base} ask={ai && canManage(organisation.role)} owner={organisation.role === "owner"} />
      {children}
    </>
  );
}
