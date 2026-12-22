import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { signOut } from "@/lib/accounts";
import { currentUser } from "@/lib/session";
import { DeleteAccountForm } from "../forms";
import { localeOf } from "../locale";
import { buttonClass, initials } from "../styles";
import { FormPage } from "../ui";

export default async function AccountPage({ params }: PageProps<"/[lang]/account">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <FormPage lang={lang} title={t.account.title}>
      <Suspense fallback={<div role="status" aria-label={t.account.loading} className="h-[98px] animate-pulse rounded-2xl bg-surface-2" />}>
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
      <div className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-5 shadow-card">
        <span
          aria-hidden
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-primary font-display text-xl font-bold text-on-primary"
        >
          {initials(user.name)}
        </span>
        <div className="min-w-0">
          <p className="text-sm text-muted">{t.account.signedInAs}</p>
          <p className="truncate font-medium">{user.name}</p>
          <p className="truncate text-sm text-muted">{user.email}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link href={`/${lang}/dashboard`} className={buttonClass()}>
          {t.account.dashboard}
        </Link>
        <form action={signOut}>
          <input type="hidden" name="lang" value={lang} />
          <button type="submit" className={buttonClass("secondary")}>
            {t.account.signOut}
          </button>
        </form>
      </div>
      <section className="flex flex-col items-start gap-3 border-t border-line pt-6">
        <h2 className="font-display text-lg font-bold">{t.account.dataTitle}</h2>
        <p className="text-sm text-muted">{t.account.dataText}</p>
        <a href={`/${lang}/account/data`} download className={buttonClass("secondary")}>
          {t.account.download}
        </a>
      </section>
      <section className="flex flex-col gap-3 border-t border-line pt-6">
        <h2 className="font-display text-lg font-bold">{t.account.deleteTitle}</h2>
        <p className="text-sm text-muted">{t.account.deleteText}</p>
        <DeleteAccountForm t={t} lang={lang} />
      </section>
    </div>
  );
}
