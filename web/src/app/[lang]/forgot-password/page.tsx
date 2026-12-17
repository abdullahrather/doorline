import { getDictionary } from "@/i18n/dictionaries";
import { ForgotPasswordForm } from "../forms";
import { localeOf } from "../locale";
import { FormPage } from "../ui";

export default async function ForgotPasswordPage({ params }: PageProps<"/[lang]/forgot-password">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <FormPage lang={lang} title={t.forgot.title} intro={t.forgot.intro}>
      <ForgotPasswordForm t={t} lang={lang} />
    </FormPage>
  );
}
