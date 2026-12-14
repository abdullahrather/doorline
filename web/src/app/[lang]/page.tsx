import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { localeOf } from "./locale";
import { LogoMark } from "./logo";

export default async function Home({ params }: PageProps<"/[lang]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-4 px-6 py-24">
      <LogoMark size={88} />
      <h1 className="font-display text-5xl font-bold tracking-tight">Doorline</h1>
      <p className="text-xl text-muted">{t.home.tagline}</p>
      <p className="text-muted">{t.home.intro}</p>
      <div className="mt-4 flex gap-4">
        <Link
          href={`/${lang}/sign-up`}
          className="rounded-md bg-primary px-4 py-2 font-medium text-on-primary hover:bg-primary-hover"
        >
          {t.nav.signUp}
        </Link>
        <Link href={`/${lang}/sign-in`} className="px-4 py-2 font-medium text-primary underline">
          {t.nav.signIn}
        </Link>
      </div>
    </main>
  );
}
