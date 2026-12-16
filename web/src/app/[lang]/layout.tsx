import type { Metadata } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { getDictionary } from "@/i18n/dictionaries";
import { locales } from "@/i18n/locales";
import { LanguageSwitch } from "./language-switch";
import { localeOf } from "./locale";
import { LogoMark } from "./logo";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  weight: ["500", "700"],
});

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return {
    title: t.meta.title,
    description: t.meta.description,
    metadataBase: new URL(process.env.WEB_URL ?? "http://localhost:3000"),
  };
}

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <html lang={lang} className={`${inter.variable} ${spaceGrotesk.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <header className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-6 py-5">
          <Link
            href={`/${lang}`}
            aria-label={t.nav.home}
            className="flex items-center gap-2 font-display text-xl font-bold tracking-tight"
          >
            <LogoMark size={32} />
            Doorline
          </Link>
          <nav className="flex items-center gap-5 text-sm">
            <Link href={`/${lang}/sign-in`} className="hover:underline">
              {t.nav.signIn}
            </Link>
            {/* The switch reads the address, which pages with IDs in it only know when they're asked for. */}
            <Suspense
              fallback={
                <Link href={`/${lang === "de" ? "en" : "de"}`} className="hover:underline">
                  {t.nav.otherLanguage}
                </Link>
              }
            >
              <LanguageSwitch label={t.nav.otherLanguage} />
            </Suspense>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
