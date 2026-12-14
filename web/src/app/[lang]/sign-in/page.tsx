import { getDictionary } from "@/i18n/dictionaries";
import { SignInForm } from "../forms";
import { localeOf } from "../locale";
import { FormPage } from "../ui";

export default async function SignInPage({ params }: PageProps<"/[lang]/sign-in">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <FormPage title={t.signIn.title}>
      <SignInForm t={t} lang={lang} />
    </FormPage>
  );
}
