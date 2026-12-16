import Link from "next/link";
import { Suspense } from "react";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { sessionToken } from "@/lib/session";
import { AcceptInvitationForm } from "../dashboard/forms";
import { localeOf } from "../locale";
import { FormPage } from "../ui";

// The link in an invitation email opens this page. Joining takes a click by the signed-in
// person the invitation is for.
export default async function InvitationPage({ params, searchParams }: PageProps<"/[lang]/invitation">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <FormPage title={t.invitation.title} intro={t.invitation.intro}>
      <Suspense>
        <Invitation t={t} lang={lang} searchParams={searchParams} />
      </Suspense>
    </FormPage>
  );
}

async function Invitation({
  t,
  lang,
  searchParams,
}: {
  t: Dictionary;
  lang: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token: raw } = await searchParams;
  const token = typeof raw === "string" ? raw : "";
  if (await sessionToken()) return <AcceptInvitationForm t={t} lang={lang} token={token} />;
  const back = encodeURIComponent(`/${lang}/invitation?token=${encodeURIComponent(token)}`);
  return (
    <div className="flex flex-col gap-4">
      <p>{t.invitation.signedOut}</p>
      <Link
        href={`/${lang}/sign-in?next=${back}`}
        className="self-start rounded-md bg-primary px-4 py-2 font-medium text-on-primary hover:bg-primary-hover"
      >
        {t.nav.signIn}
      </Link>
      <Link href={`/${lang}/sign-up`} className="font-medium text-primary underline">
        {t.nav.signUp}
      </Link>
    </div>
  );
}
