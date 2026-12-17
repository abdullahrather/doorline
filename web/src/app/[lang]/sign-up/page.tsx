import { getDictionary } from "@/i18n/dictionaries";
import { SignUpForm } from "../forms";
import { localeOf } from "../locale";
import { FormPage } from "../ui";

export default async function SignUpPage({ params }: PageProps<"/[lang]/sign-up">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <FormPage lang={lang} title={t.signUp.title}>
      <SignUpForm t={t} lang={lang} />
    </FormPage>
  );
}
