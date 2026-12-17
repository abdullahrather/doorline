// Tax on tickets, as the server works it out: a rate per event in millionths (70000 is 7 %),
// included in the prices, or added at checkout in the US and Canada.

/** Which name buyers in a country know the tax by. */
export function taxKind(country: string): "vat" | "gst" | "sales" | "tax" {
  if (country === "US") return "sales";
  if (country === "CA") return "tax";
  if (["AU", "NZ", "SG", "IN"].includes(country)) return "gst";
  return "vat";
}

/** The rate as the visitor's language writes it, such as "8.875%" or "7 %". */
export function formatRate(ratePpm: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 4 }).format(ratePpm / 1_000_000);
}

/** The tax in amount, rounded half up: the part that is tax when included, or what comes on top. */
export function taxOn(amount: number, ratePpm: number, included: boolean): number {
  if (included) return Math.floor((2 * amount * ratePpm + 1_000_000 + ratePpm) / (2 * (1_000_000 + ratePpm)));
  return Math.floor((2 * amount * ratePpm + 1_000_000) / 2_000_000);
}

/** The rate in millionths for a percentage typed as "7", "8.875" or "8,875"; empty is none; null when it isn't one. */
export function toPpm(percent: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{0,4}))?$/.exec(percent.trim() || "0");
  if (!match) return null;
  const [, whole, fraction = ""] = match;
  return Number(whole) * 10_000 + Number(fraction.padEnd(4, "0"));
}

/** The rate as a percentage for an input: 88750 is "8.875". */
export function fromPpm(ratePpm: number): string {
  return String(ratePpm / 10_000);
}

type TaxWords = { names: Record<"vat" | "gst" | "sales" | "tax", string>; line: string };

/** The tax with its rate as buyers in the venue's country read it, such as "VAT (7%)" or "Sales tax (8.875%)". */
export function taxLabel(words: TaxWords, country: string, ratePpm: number, locale: string): string {
  return words.line.replace("{name}", words.names[taxKind(country)]).replace("{rate}", formatRate(ratePpm, locale));
}
