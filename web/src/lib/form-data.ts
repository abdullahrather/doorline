import type { components } from "./api/schema";
import { defaultLocale, hasLocale, locales, type Locale } from "@/i18n/locales";

/** What a form shows after it was sent. Passwords are never sent back. */
export type FormState = {
  done?: boolean;
  error?: string;
  fields?: Record<string, string>;
  values?: Record<string, string>;
  /** Sign-in was refused because the email address isn't confirmed yet. */
  unverified?: boolean;
  /** The order was refused because the buyer's turn in the waiting room has run out. */
  queueOver?: boolean;
};

/** The state of "Write from notes": the text the model wrote last, until it writes another. */
export type DraftState = FormState & { draft?: components["schemas"]["EventDraft"] };

/** The state of "Translate": the translation the model wrote last. */
export type TranslationState = FormState & { draft?: components["schemas"]["EventText"] };

/** The state of a form that explains a group of orders; nothing in it is saved. */
export type ExplanationState = FormState & { explanation?: components["schemas"]["OrderCheckExplanation"] };

export function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export function localeOf(form: FormData): Locale {
  const lang = text(form, "lang");
  return hasLocale(lang) ? lang : defaultLocale;
}

/** Runs a call to the API; null when the API can't be reached. */
export async function reach<T>(call: () => Promise<T>): Promise<T | null> {
  try {
    return await call();
  } catch (error) {
    console.error("Doorline API unreachable", error);
    return null;
  }
}

const base = "http://doorline.invalid";

/** A page on this website to go to after signing in, such as an invitation; null for anything else. */
export function safeNext(next: string): string | null {
  if (!next.startsWith("/")) return null;
  let url: URL;
  try {
    url = new URL(next, base);
  } catch {
    return null;
  }
  if (url.origin !== base) return null;
  if (!locales.some((locale) => url.pathname.startsWith(`/${locale}/`))) return null;
  return url.pathname + url.search;
}
