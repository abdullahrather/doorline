import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { getDictionary } from "@/i18n/dictionaries";
import { locales } from "@/i18n/locales";
import { LanguageSwitch } from "./language-switch";
import { localeOf } from "./locale";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const t = getDictionary(await localeOf(params));
  return { title: t.meta.title, description: t.meta.description };
}

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <html lang={lang} className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-6 py-5">
          <Link href={`/${lang}`} aria-label={t.nav.home} className="text-lg font-semibold tracking-tight">
            Doorline
          </Link>
          <nav className="flex items-center gap-5 text-sm">
            <Link href={`/${lang}/sign-in`} className="hover:underline">
              {t.nav.signIn}
            </Link>
            <LanguageSwitch label={t.nav.otherLanguage} />
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
