export const locales = ["en", "de"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "en";

export function hasLocale(value: unknown): value is Locale {
  return locales.includes(value as Locale);
}

/** The best supported locale for an Accept-Language header, such as "de-DE,de;q=0.9,en;q=0.8". */
export function pickLocale(acceptLanguage: string | null): Locale {
  if (!acceptLanguage) return defaultLocale;
  const wanted = acceptLanguage
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { language: tag.trim().toLowerCase().split("-")[0], q: q ? Number(q.slice(2)) : 1, index };
    })
    .filter((w) => w.q > 0 && hasLocale(w.language))
    .sort((a, b) => b.q - a.q || a.index - b.index);
  return wanted.length > 0 ? (wanted[0].language as Locale) : defaultLocale;
}
