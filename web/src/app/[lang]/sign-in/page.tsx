import { Suspense } from "react";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { SignInForm } from "../forms";
import { localeOf } from "../locale";
import { FormPage } from "../ui";

export default async function SignInPage({ params, searchParams }: PageProps<"/[lang]/sign-in">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <FormPage lang={lang} title={t.signIn.title}>
      <Suspense>
        <WithNext t={t} lang={lang} searchParams={searchParams} />
      </Suspense>
    </FormPage>
  );
}

// Where to go after signing in, such as back to an invitation. The sign-in action checks it.
async function WithNext({ t, lang, searchParams }: { t: Dictionary; lang: Locale; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { next } = await searchParams;
  return <SignInForm t={t} lang={lang} next={typeof next === "string" ? next : ""} />;
}
