import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { Done } from "../../forms";
import { localeOf } from "../../locale";
import { buttonClass } from "../../styles";
import { FormPage } from "../../ui";

export default async function AccountDeletedPage({ params }: PageProps<"/[lang]/account/deleted">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <FormPage lang={lang} title={t.account.deletedTitle}>
      <Done>{t.account.deletedText}</Done>
      <Link href={`/${lang}`} className={buttonClass("secondary")}>
        {t.notFound.home}
      </Link>
    </FormPage>
  );
}
