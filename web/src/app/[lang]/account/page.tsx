import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { signOut } from "@/lib/accounts";
import { currentUser } from "@/lib/session";
import { localeOf } from "../locale";
import { FormPage } from "../ui";

export default async function AccountPage({ params }: PageProps<"/[lang]/account">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <FormPage title={t.account.title}>
      <Suspense fallback={<p className="text-muted">{t.account.loading}</p>}>
        <Account t={t} lang={lang} />
      </Suspense>
    </FormPage>
  );
}

async function Account({ t, lang }: { t: Dictionary; lang: Locale }) {
  const user = await currentUser();
  if (!user) redirect(`/${lang}/sign-in`);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-muted">{t.account.signedInAs}</p>
        <p className="font-medium">{user.name}</p>
        <p className="text-muted">{user.email}</p>
      </div>
      <Link href={`/${lang}/dashboard`} className="font-medium text-primary underline">
        {t.account.dashboard}
      </Link>
      <form action={signOut}>
        <input type="hidden" name="lang" value={lang} />
        <button type="submit" className="font-medium text-primary underline">
          {t.account.signOut}
        </button>
      </form>
    </div>
  );
}
