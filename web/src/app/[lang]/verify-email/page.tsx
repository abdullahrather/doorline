import { Suspense } from "react";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { VerifyEmailForm } from "../forms";
import { localeOf } from "../locale";
import { FormPage } from "../ui";

// The link in the email opens this page. Confirming takes a click, so mail scanners that
// open links don't use it up.
export default async function VerifyEmailPage({ params, searchParams }: PageProps<"/[lang]/verify-email">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <FormPage lang={lang} title={t.verify.title} intro={t.verify.intro}>
      <Suspense>
        <WithToken t={t} lang={lang} searchParams={searchParams} />
      </Suspense>
    </FormPage>
  );
}

async function WithToken({ t, lang, searchParams }: { t: Dictionary; lang: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token } = await searchParams;
  return <VerifyEmailForm t={t} lang={lang} token={typeof token === "string" ? token : ""} />;
}
