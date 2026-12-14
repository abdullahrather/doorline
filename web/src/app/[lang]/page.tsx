import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { localeOf } from "./locale";

export default async function Home({ params }: PageProps<"/[lang]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-4 px-6 py-24">
      <h1 className="text-4xl font-semibold tracking-tight">Doorline</h1>
      <p className="text-xl text-zinc-600 dark:text-zinc-400">{t.home.tagline}</p>
      <p className="text-zinc-600 dark:text-zinc-400">{t.home.intro}</p>
      <div className="mt-4 flex gap-4">
        <Link
          href={`/${lang}/sign-up`}
          className="rounded-md bg-zinc-900 px-4 py-2 font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          {t.nav.signUp}
        </Link>
        <Link href={`/${lang}/sign-in`} className="px-4 py-2 font-medium underline">
          {t.nav.signIn}
        </Link>
      </div>
    </main>
  );
}
