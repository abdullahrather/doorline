import { Suspense } from "react";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { ResetPasswordForm } from "../forms";
import { localeOf } from "../locale";
import { FormPage } from "../ui";

export default async function ResetPasswordPage({ params, searchParams }: PageProps<"/[lang]/reset-password">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <FormPage lang={lang} title={t.reset.title} intro={t.reset.intro}>
      <Suspense>
        <WithToken t={t} lang={lang} searchParams={searchParams} />
      </Suspense>
    </FormPage>
  );
}

async function WithToken({ t, lang, searchParams }: { t: Dictionary; lang: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await searchParams;
  return <ResetPasswordForm t={t} lang={lang} token={typeof token === "string" ? token : ""} />;
}
