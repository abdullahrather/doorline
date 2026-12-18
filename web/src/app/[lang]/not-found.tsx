"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { getDictionary } from "@/i18n/dictionaries";
import { defaultLocale, hasLocale } from "@/i18n/locales";
import { buttonClass } from "./styles";

/**
 * What a missing event, order or ticket shows, inside the site's own layout. Without it Next draws
 * a bare page of its own, with no header and no language on the document.
 */
export default function NotFound() {
  const { lang } = useParams<{ lang: string }>();
  const locale = hasLocale(lang) ? lang : defaultLocale;
  const t = getDictionary(locale);
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 animate-enter flex-col items-center justify-center gap-5 px-6 py-20 text-center">
      <p className="font-display text-6xl font-bold tracking-tight text-primary">404</p>
      <h1 className="font-display text-3xl font-bold tracking-tight text-balance">{t.notFound.title}</h1>
      <p className="text-lg text-muted">{t.notFound.text}</p>
      <Link href={`/${locale}#events`} className={buttonClass()}>
        {t.notFound.home}
      </Link>
    </main>
  );
}
