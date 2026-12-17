import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { localeOf } from "../../locale";
import { buttonClass } from "../../styles";

export async function generateMetadata({ params }: PageProps<"/[lang]/tickets/sent">): Promise<Metadata> {
  const t = getDictionary(await localeOf(params));
  return { title: `${t.transfer.sent.title} – Doorline`, robots: { index: false, follow: false } };
}

/** Where a holder lands after sending their ticket on, since their link no longer opens it. */
export default async function TicketSentPage({ params }: PageProps<"/[lang]/tickets/sent">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 px-6 py-16 text-center">
      <span className="flex size-16 animate-pop items-center justify-center rounded-full bg-mint text-night shadow-[0_0_40px_rgb(52_211_153/0.45)]">
        <svg aria-hidden viewBox="0 0 16 16" className="size-7" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2 7 9M14 2l-4.5 12L7 9 2 6.5 14 2Z" />
        </svg>
      </span>
      <div className="flex animate-enter flex-col gap-2">
        <h1 className="font-display text-3xl font-bold tracking-tight">{t.transfer.sent.title}</h1>
        <p className="text-muted">{t.transfer.sent.intro}</p>
      </div>
      <Link href={`/${lang}`} className={buttonClass()}>
        {t.transfer.sent.home}
      </Link>
    </main>
  );
}
