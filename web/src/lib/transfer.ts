"use server";

import { redirect } from "next/navigation";
import { getDictionary } from "@/i18n/dictionaries";
import { hasLocale } from "@/i18n/locales";
import { api } from "./api/client";
import { localeOf, reach, text, type FormState } from "./form-data";

/**
 * Sends a ticket to someone else. With a `ticket` field it is one of the order the `token` opens,
 * and the buyer goes back to the order; without, it is the ticket the `token` of a holder's link
 * opens, which stops working, so they go to a page that says it was sent.
 */
export async function sendTicket(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const token = text(form, "token");
  const ticket = text(form, "ticket");
  const values = { name: text(form, "name"), email: text(form, "email"), locale: text(form, "locale") };
  const body = { name: values.name, email: values.email, locale: hasLocale(values.locale) ? values.locale : lang };

  const result = await reach(async () => {
    const { error, response } = ticket
      ? await api.POST("/public/orders/{token}/tickets/{ticketId}/transfer", { params: { path: { token, ticketId: ticket } }, body })
      : await api.POST("/public/tickets/{token}/transfer", { params: { path: { token } }, body });
    return { error, response };
  });
  if (!result) return { error: t.errors.generic, values };
  const { error, response } = result;
  if (response.ok) redirect(ticket ? `/${lang}/orders/${encodeURIComponent(token)}` : `/${lang}/tickets/sent`);
  if (response.status === 409) return { error: t.transfer.notTransferable, values };
  if (response.status === 404) return { error: t.transfer.gone, values };
  if (response.status === 429) return { error: t.errors.rateLimited, values };
  if (response.status === 422 && error?.fields) {
    const fields = Object.fromEntries(Object.entries(error.fields).map(([field, reason]) => [field, t.reasons[reason as keyof typeof t.reasons] ?? t.reasons.invalid]));
    return { fields, values };
  }
  return { error: t.errors.generic, values };
}
