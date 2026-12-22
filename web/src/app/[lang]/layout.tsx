import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { getDictionary } from "@/i18n/dictionaries";
import { locales, type Locale } from "@/i18n/locales";
import { currentUser } from "@/lib/session";
import { AccountMenu } from "./account-menu";
import { LanguageSwitch } from "./language-switch";
import { localeOf } from "./locale";
import { LogoMark } from "./logo";
import { ServiceWorker } from "./service-worker";
import { buttonClass } from "./styles";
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

export const viewport: Viewport = {
  // The browser's bar and an installed app's title bar take the page's background.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f7f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1220" },
  ],
};

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <html lang={lang} className={`${inter.variable} ${spaceGrotesk.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <a
          href="#content"
          className="fixed top-3 left-3 z-50 -translate-y-20 rounded-lg bg-primary px-4 py-2.5 font-medium text-on-primary transition-transform focus-visible:shadow-pop focus-visible:translate-y-0 print:hidden"
        >
          {t.nav.skip}
        </a>
        <header className="sticky top-0 z-40 border-b border-line/70 bg-background/80 backdrop-blur-md [view-transition-name:site-header] print:hidden">
          <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-6">
            <Link
              href={`/${lang}`}
              aria-label={t.nav.home}
              className="group flex items-center gap-2 font-display text-xl font-bold tracking-tight"
            >
              <span className="transition-transform duration-300 ease-out group-hover:-rotate-6">
                <LogoMark size={30} />
              </span>
              Doorline
            </Link>
            <nav className="flex items-center gap-2 text-sm">
              {/* The switch reads the address, which pages with IDs in it only know when they're asked for. */}
              <Suspense
                fallback={
                  <Link href={`/${lang === "de" ? "en" : "de"}`} className={buttonClass("ghost", "sm")}>
                    {t.nav.otherLanguage}
                  </Link>
                }
              >
                <LanguageSwitch label={t.nav.otherLanguage} className={buttonClass("ghost", "sm")} />
              </Suspense>
              {/* Who is signed in is known per request; the rest of the header is drawn ahead. */}
              <Suspense fallback={<span className="size-9" />}>
                <Account lang={lang} />
              </Suspense>
            </nav>
          </div>
        </header>
        <div id="content" tabIndex={-1} className="flex flex-1 flex-col outline-none">
          {children}
        </div>
        <ServiceWorker />
      </body>
    </html>
  );
}

/** The avatar menu when someone is signed in, otherwise the ways to sign in. */
async function Account({ lang }: { lang: Locale }) {
  const t = getDictionary(lang);
  let user = null;
  try {
    user = await currentUser();
  } catch (error) {
    // Next's own signals, such as the one that stops prerendering at cookies(), go on up.
    unstable_rethrow(error);
    // The header shouldn't take the page down with it when the API is unreachable.
    console.error("Doorline API unreachable", error);
  }
  if (user) return <AccountMenu t={t} lang={lang} name={user.name} email={user.email} />;
  return (
    <>
      <Link href={`/${lang}/sign-in`} className={buttonClass("ghost", "sm")}>
        {t.nav.signIn}
      </Link>
      <Link href={`/${lang}/sign-up`} className={`${buttonClass("primary", "sm")} max-sm:hidden`}>
        {t.nav.signUp}
      </Link>
    </>
  );
}
