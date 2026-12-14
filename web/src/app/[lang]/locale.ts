import { notFound } from "next/navigation";
import { hasLocale, type Locale } from "@/i18n/locales";

/** The page's locale from its params; other values are not found. */
export async function localeOf(params: Promise<{ lang: string }>): Promise<Locale> {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return lang;
}
