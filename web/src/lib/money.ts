// Prices travel as whole numbers of the currency's minor unit (cents for EUR, yen for JPY).
// Organisers type them in the major unit, with a point or a comma before the cents.

/** How many digits the currency has after the decimal point, such as 2 for EUR and 0 for JPY. */
export function minorDigits(currency: string): number {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

/** The price in minor units for text such as "12.50" or "12,5"; null when it isn't a price in that currency. */
export function toMinor(price: string, currency: string): number | null {
  const digits = minorDigits(currency);
  const match = /^(\d+)(?:[.,](\d*))?$/.exec(price.trim());
  if (!match) return null;
  const [, whole, fraction = ""] = match;
  if (fraction.length > digits) return null;
  return Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, "0") || "0");
}

/** The price in the major unit with a point, for an input: 1250 EUR is "12.50". */
export function fromMinor(minor: number, currency: string): string {
  const digits = minorDigits(currency);
  return digits === 0 ? String(minor) : (minor / 10 ** digits).toFixed(digits);
}

/** The price as the visitor's language writes it, such as "12,50 €" in German. */
export function formatPrice(minor: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(minor / 10 ** minorDigits(currency));
}
