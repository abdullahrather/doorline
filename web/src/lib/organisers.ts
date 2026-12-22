"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { hasLocale, type Locale } from "@/i18n/locales";
import { api, type ApiError } from "./api/client";
import type { components } from "./api/schema";
import { localeOf, reach, text, type DraftState, type FormState, type TranslationState, type ExplanationState } from "./form-data";
import { toMinor } from "./money";
import { toPpm } from "./tax";
import { sessionToken } from "./session";
import { isTimeZone, zonedToUtc } from "./zoned-time";

type Role = "owner" | "manager" | "door_staff";
type SeatInput = components["schemas"]["SeatInput"];
type Answer = { error?: ApiError; response: Response };

/** The signed-in person's token for the API; without a session, off to sign in. */
async function auth(lang: Locale) {
  const token = await sessionToken();
  if (!token) redirect(`/${lang}/sign-in?next=${encodeURIComponent(`/${lang}/dashboard`)}`);
  return { Authorization: `Bearer ${token}` };
}

/** Why the API refused a field, in the visitor's language; some reasons read better per field. */
function reason(t: Dictionary, field: string, code: string): string {
  const reasons = t.reasons as Record<string, string>;
  return reasons[`${field}.${code}`] ?? reasons[code] ?? t.reasons.invalid;
}

/**
 * The form state for a refused call. Field names the form shows differently from the API, such as
 * price for price_minor, are renamed so the reason appears next to the right input.
 */
function failed(
  t: Dictionary,
  lang: Locale,
  answer: Answer,
  values?: Record<string, string>,
  rename: Record<string, string> = {},
): FormState {
  const { status } = answer.response;
  const error = answer.error;
  if (status === 401) redirect(`/${lang}/sign-in?next=${encodeURIComponent(`/${lang}/dashboard`)}`);
  if (status === 429) return { error: t.errors.rateLimited, values };
  if (status === 422 && error?.fields) {
    const fields = Object.fromEntries(
      Object.entries(error.fields).map(([field, code]) => [rename[field] ?? field, reason(t, field, code)]),
    );
    return { fields, values };
  }
  const codes = t.dashboard.errors as Record<string, string>;
  if (error?.code && codes[error.code]) return { error: codes[error.code], values };
  if (status === 403) return { error: t.dashboard.errors.forbidden, values };
  return { error: t.errors.generic, values };
}

/** Every dashboard page shows fresh data after a change. */
function changed() {
  revalidatePath("/[lang]/dashboard", "layout");
}

function role(form: FormData): Role {
  return text(form, "role") as Role;
}

function values(form: FormData, names: string[]): Record<string, string> {
  return Object.fromEntries(names.map((name) => [name, text(form, name)]));
}

const orgPath = (form: FormData) => ({ organisationId: text(form, "organisation") });

export async function createOrganisation(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const entered = values(form, ["name"]);
  const answer = await reach(() => api.POST("/organisations", { headers, body: { name: entered.name } }));
  if (!answer) return { error: t.errors.generic, values: entered };
  if (!answer.data) return failed(t, lang, answer, entered);
  changed();
  redirect(`/${lang}/dashboard/${answer.data.id}`);
}

export async function renameOrganisation(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const entered = values(form, ["name"]);
  const answer = await reach(() =>
    api.PUT("/organisations/{organisationId}", { headers, params: { path: orgPath(form) }, body: { name: entered.name } }),
  );
  if (!answer) return { error: t.errors.generic, values: entered };
  if (!answer.data) return failed(t, lang, answer, entered);
  changed();
  return { done: true, values: { name: answer.data.name } };
}

export async function inviteMember(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const entered = values(form, ["email", "role"]);
  const answer = await reach(() =>
    api.POST("/organisations/{organisationId}/invitations", {
      headers,
      params: { path: orgPath(form) },
      body: { email: entered.email, role: role(form) },
    }),
  );
  if (!answer) return { error: t.errors.generic, values: entered };
  if (answer.response.status !== 202) return failed(t, lang, answer, entered);
  changed();
  // The next invitation starts from an empty form; the message names who was invited.
  return { done: true, values: { invited: entered.email } };
}

export async function setMemberRole(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const answer = await reach(() =>
    api.PUT("/organisations/{organisationId}/members/{userId}", {
      headers,
      params: { path: { ...orgPath(form), userId: text(form, "user") } },
      body: { role: role(form) },
    }),
  );
  if (!answer) return { error: t.errors.generic };
  if (answer.response.status !== 204) return failed(t, lang, answer);
  changed();
  return { done: true };
}

/** Removes a member; with leave set, the signed-in person leaves and goes back to their organisations. */
export async function removeMember(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const answer = await reach(() =>
    api.DELETE("/organisations/{organisationId}/members/{userId}", {
      headers,
      params: { path: { ...orgPath(form), userId: text(form, "user") } },
    }),
  );
  if (!answer) return { error: t.errors.generic };
  if (answer.response.status !== 204) return failed(t, lang, answer);
  changed();
  if (text(form, "leave")) redirect(`/${lang}/dashboard`);
  return { done: true };
}

export async function acceptInvitation(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  // Signed out, or the session ended: sign in and come back to the invitation.
  const back = `/${lang}/sign-in?next=${encodeURIComponent(`/${lang}/invitation?token=${encodeURIComponent(text(form, "token"))}`)}`;
  const token = await sessionToken();
  if (!token) redirect(back);
  const answer = await reach(() =>
    api.POST("/invitations/accept", {
      headers: { Authorization: `Bearer ${token}` },
      body: { token: text(form, "token") },
    }),
  );
  if (!answer) return { error: t.errors.generic };
  if (answer.data) {
    changed();
    redirect(`/${lang}/dashboard/${answer.data.id}`);
  }
  if (answer.response.status === 401) redirect(back);
  if (answer.response.status === 400) return { error: t.invitation.failed };
  if (answer.error?.code === "wrong_account") return { error: t.invitation.wrongAccount };
  return failed(t, lang, answer);
}

const venueFields = ["name", "address", "city", "country"];

/** Adds a venue, or changes the one named in the form. */
export async function saveVenue(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const entered = values(form, venueFields);
  const body = { name: entered.name, address: entered.address, city: entered.city, country: entered.country.trim().toUpperCase() };
  const venueId = text(form, "venue");
  const answer = await reach(() =>
    venueId
      ? api.PUT("/organisations/{organisationId}/venues/{venueId}", {
          headers,
          params: { path: { ...orgPath(form), venueId } },
          body,
        })
      : api.POST("/organisations/{organisationId}/venues", { headers, params: { path: orgPath(form) }, body }),
  );
  if (!answer) return { error: t.errors.generic, values: entered };
  if (!answer.data) return failed(t, lang, answer, entered);
  changed();
  // A new venue leaves the form empty for the next one; a changed one keeps what was saved.
  return venueId ? { done: true, values: { ...answer.data } } : { done: true };
}

export async function deleteVenue(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const answer = await reach(() =>
    api.DELETE("/organisations/{organisationId}/venues/{venueId}", {
      headers,
      params: { path: { ...orgPath(form), venueId: text(form, "venue") } },
    }),
  );
  if (!answer) return { error: t.errors.generic };
  if (answer.response.status !== 204) return failed(t, lang, answer);
  changed();
  return { done: true };
}

/**
 * Adds a section of seats to a venue, or changes the one named in the form: its name, and its seats
 * as drawn in the editor, sent as JSON.
 */
export async function saveSection(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const s = t.dashboard.seats;
  const headers = await auth(lang);
  const entered = values(form, ["name", "seats"]);
  let seats: SeatInput[];
  try {
    seats = JSON.parse(entered.seats);
  } catch {
    return { error: t.errors.generic, values: entered };
  }
  const body = { name: entered.name, seats };
  const path = { ...orgPath(form), venueId: text(form, "venue") };
  const sectionId = text(form, "section");
  const answer = await reach(() =>
    sectionId
      ? api.PUT("/organisations/{organisationId}/venues/{venueId}/sections/{sectionId}", {
          headers,
          params: { path: { ...path, sectionId } },
          body,
        })
      : api.POST("/organisations/{organisationId}/venues/{venueId}/sections", { headers, params: { path }, body }),
  );
  if (!answer) return { error: t.errors.generic, values: entered };
  if (!answer.data) {
    const { status } = answer.response;
    const fields = answer.error?.fields ?? {};
    if (status === 409) return { error: s.inUse, values: entered };
    if (status === 422 && fields.name === "taken") return { fields: { name: s.nameTaken }, values: entered };
    if (status === 422 && fields.seats) return { error: s.seatsInvalid, values: entered };
    return failed(t, lang, answer, entered);
  }
  changed();
  return sectionId ? { done: true, values: entered } : { done: true };
}

export async function deleteSection(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const answer = await reach(() =>
    api.DELETE("/organisations/{organisationId}/venues/{venueId}/sections/{sectionId}", {
      headers,
      params: { path: { ...orgPath(form), venueId: text(form, "venue"), sectionId: text(form, "section") } },
    }),
  );
  if (!answer) return { error: t.errors.generic };
  if (answer.response.status === 409) return { error: t.dashboard.seats.sectionInUse };
  if (answer.response.status !== 204) return failed(t, lang, answer);
  changed();
  return { done: true };
}

/** Writes an event's name and description from the organiser's notes. Saves nothing. */
export async function draftEvent(previous: DraftState, form: FormData): Promise<DraftState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const entered = values(form, ["notes", "language"]);
  const answer = await reach(() =>
    api.POST("/organisations/{organisationId}/event-drafts", {
      headers,
      params: { path: orgPath(form) },
      body: { notes: entered.notes, language: hasLocale(entered.language) ? entered.language : lang },
    }),
  );
  // A failed try leaves the text from the one before.
  if (!answer) return { error: t.errors.generic, values: entered, draft: previous.draft };
  if (!answer.data) return { ...failed(t, lang, answer, entered), draft: previous.draft };
  return { values: entered, draft: answer.data };
}

const eventFields = ["name", "description", "venue_id", "starts_at", "ends_at", "time_zone", "currency", "tax_rate", "admit_per_minute"];

/**
 * Creates a draft event, or changes the one named in the form. The times are typed as the clocks
 * at the venue show them and sent in UTC.
 */
export async function saveEvent(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const entered = values(form, eventFields);

  if (!isTimeZone(entered.time_zone)) {
    return { fields: { time_zone: t.reasons.required }, values: entered };
  }
  const startsAt = zonedToUtc(entered.starts_at, entered.time_zone);
  const endsAt = zonedToUtc(entered.ends_at, entered.time_zone);
  const taxRate = toPpm(entered.tax_rate);
  const missing: Record<string, string> = {};
  if (!startsAt) missing.starts_at = t.reasons.required;
  if (!endsAt) missing.ends_at = t.reasons.required;
  if (taxRate === null) missing.tax_rate = reason(t, "tax_rate_ppm", "out_of_range");
  const admitPerMinute = entered.admit_per_minute.trim() ? whole(entered.admit_per_minute) : undefined;
  if (Number.isNaN(admitPerMinute)) missing.admit_per_minute = reason(t, "admit_per_minute", "out_of_range");
  if (Object.keys(missing).length > 0 || !startsAt || !endsAt || taxRate === null) return { fields: missing, values: entered };

  const body = {
    name: entered.name,
    description: entered.description,
    venue_id: entered.venue_id,
    starts_at: startsAt,
    ends_at: endsAt,
    time_zone: entered.time_zone,
    currency: entered.currency,
    tax_rate_ppm: taxRate,
    admit_per_minute: admitPerMinute,
  };
  const eventId = text(form, "event");
  const answer = await reach(() =>
    eventId
      ? api.PUT("/organisations/{organisationId}/events/{eventId}", {
          headers,
          params: { path: { ...orgPath(form), eventId } },
          body,
        })
      : api.POST("/organisations/{organisationId}/events", { headers, params: { path: orgPath(form) }, body }),
  );
  if (!answer) return { error: t.errors.generic, values: entered };
  if (!answer.data) return failed(t, lang, answer, entered, { tax_rate_ppm: "tax_rate" });
  changed();
  if (!eventId) redirect(`/${lang}/dashboard/${text(form, "organisation")}/events/${answer.data.id}`);
  return { done: true, values: entered };
}

const translationPath = (form: FormData) => ({
  ...orgPath(form),
  eventId: text(form, "event"),
  language: text(form, "language") as Locale, // the API refuses any other
});

/** Translates the event's saved name and description. Saves nothing. */
export async function draftTranslation(_: TranslationState, form: FormData): Promise<TranslationState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const answer = await reach(() =>
    api.POST("/organisations/{organisationId}/events/{eventId}/translations/{language}/draft", { headers, params: { path: translationPath(form) } }),
  );
  if (!answer) return { error: t.errors.generic };
  if (answer.data) return { draft: answer.data };
  // The button has no inputs, so a refusal is said in words.
  const state = failed(t, lang, answer);
  return state.fields ? { error: Object.values(state.fields).join(" ") } : state;
}

/** Has the AI explain a group of orders worth a look. Changes nothing. */
export async function explainOrderCheck(_: ExplanationState, form: FormData): Promise<ExplanationState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const answer = await reach(() =>
    api.POST("/organisations/{organisationId}/events/{eventId}/order-checks/{checkId}/explanation", {
      headers,
      params: { path: { organisationId: text(form, "organisation"), eventId: text(form, "event"), checkId: text(form, "check") } },
      body: { language: lang },
    }),
  );
  if (!answer) return { error: t.errors.generic };
  if (answer.data) return { explanation: answer.data };
  const state = failed(t, lang, answer);
  return state.fields ? { error: Object.values(state.fields).join(" ") } : state;
}

export async function saveTranslation(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const entered = values(form, ["name", "description"]);
  const answer = await reach(() =>
    api.PUT("/organisations/{organisationId}/events/{eventId}/translations/{language}", {
      headers,
      params: { path: translationPath(form) },
      body: { name: entered.name, description: entered.description },
    }),
  );
  if (!answer) return { error: t.errors.generic, values: entered };
  if (!answer.data) return failed(t, lang, answer, entered);
  changed();
  return { done: true, values: entered };
}

export async function deleteTranslation(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const answer = await reach(() =>
    api.DELETE("/organisations/{organisationId}/events/{eventId}/translations/{language}", { headers, params: { path: translationPath(form) } }),
  );
  if (!answer) return { error: t.errors.generic };
  if (answer.response.status !== 204) return failed(t, lang, answer);
  changed();
  return { done: true };
}

export async function publishEvent(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const answer = await reach(() =>
    api.POST("/organisations/{organisationId}/events/{eventId}/publish", {
      headers,
      params: { path: { ...orgPath(form), eventId: text(form, "event") } },
    }),
  );
  if (!answer) return { error: t.errors.generic };
  if (answer.data) {
    changed();
    return { done: true };
  }
  // The publish button has no inputs, so what's missing is said in words.
  const state = failed(t, lang, answer);
  if (state.fields) return { error: Object.values(state.fields).join(" ") };
  return state;
}

export async function deleteEvent(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const organisationId = text(form, "organisation");
  const answer = await reach(() =>
    api.DELETE("/organisations/{organisationId}/events/{eventId}", {
      headers,
      params: { path: { organisationId, eventId: text(form, "event") } },
    }),
  );
  if (!answer) return { error: t.errors.generic };
  if (answer.response.status !== 204) return failed(t, lang, answer);
  changed();
  redirect(`/${lang}/dashboard/${organisationId}`);
}

const ticketTypeFields = ["name", "description", "price", "quantity", "max_per_order", "max_per_buyer", "sales_start", "sales_end"];

function whole(value: string): number {
  return /^\s*\d+\s*$/.test(value) ? Number(value) : NaN;
}

/**
 * Adds a ticket type to an event, or changes the one named in the form. The price is typed in the
 * event's currency and the sales times in its time zone, both sent with the form.
 */
export async function saveTicketType(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const sections = form.getAll("section").map(String);
  const entered: Record<string, string> = { ...values(form, ticketTypeFields), sections: sections.join(",") };
  const currency = text(form, "currency");
  const timeZone = text(form, "time_zone");

  const fields: Record<string, string> = {};
  const price = toMinor(entered.price, currency);
  if (price === null) fields.price = reason(t, "price", "invalid");
  const quantity = whole(entered.quantity);
  if (Number.isNaN(quantity)) fields.quantity = reason(t, "quantity", "out_of_range");
  const maxPerOrder = whole(entered.max_per_order);
  if (Number.isNaN(maxPerOrder)) fields.max_per_order = reason(t, "max_per_order", "out_of_range");
  const maxPerBuyer = entered.max_per_buyer.trim() ? whole(entered.max_per_buyer) : undefined;
  if (Number.isNaN(maxPerBuyer)) fields.max_per_buyer = reason(t, "max_per_buyer", "out_of_range");
  const salesStart = entered.sales_start ? zonedToUtc(entered.sales_start, timeZone) : undefined;
  if (salesStart === null) fields.sales_start = t.reasons.invalid;
  const salesEnd = entered.sales_end ? zonedToUtc(entered.sales_end, timeZone) : undefined;
  if (salesEnd === null) fields.sales_end = t.reasons.invalid;
  if (Object.keys(fields).length > 0) return { fields, values: entered };

  const body = {
    name: entered.name,
    description: entered.description,
    price_minor: price!,
    quantity,
    max_per_order: maxPerOrder,
    max_per_buyer: maxPerBuyer,
    sales_start: salesStart ?? undefined,
    sales_end: salesEnd ?? undefined,
    section_ids: sections,
  };
  const path = { ...orgPath(form), eventId: text(form, "event") };
  const ticketTypeId = text(form, "ticket_type");
  const answer = await reach(() =>
    ticketTypeId
      ? api.PUT("/organisations/{organisationId}/events/{eventId}/ticket-types/{ticketTypeId}", {
          headers,
          params: { path: { ...path, ticketTypeId } },
          body,
        })
      : api.POST("/organisations/{organisationId}/events/{eventId}/ticket-types", { headers, params: { path }, body }),
  );
  if (!answer) return { error: t.errors.generic, values: entered };
  if (!answer.data) return failed(t, lang, answer, entered, { price_minor: "price", section_ids: "sections" });
  changed();
  return ticketTypeId ? { done: true, values: entered } : { done: true };
}

export async function deleteTicketType(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const answer = await reach(() =>
    api.DELETE("/organisations/{organisationId}/events/{eventId}/ticket-types/{ticketTypeId}", {
      headers,
      params: { path: { ...orgPath(form), eventId: text(form, "event"), ticketTypeId: text(form, "ticket_type") } },
    }),
  );
  if (!answer) return { error: t.errors.generic };
  if (answer.response.status !== 204) return failed(t, lang, answer);
  changed();
  return { done: true };
}

export async function refundOrder(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const entered = values(form, ["amount"]);
  const amount = toMinor(entered.amount, text(form, "currency"));
  if (!amount) return { fields: { amount: reason(t, "amount_minor", "out_of_range") }, values: entered };
  const answer = await reach(() =>
    api.POST("/organisations/{organisationId}/events/{eventId}/orders/{orderId}/refunds", {
      headers,
      params: { path: { ...orgPath(form), eventId: text(form, "event"), orderId: text(form, "order") } },
      body: { amount_minor: amount },
    }),
  );
  if (!answer) return { error: t.errors.generic, values: entered };
  if (!answer.data) return failed(t, lang, answer, entered, { amount_minor: "amount" });
  changed();
  return { done: true };
}

export async function createPromoCode(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const entered = values(form, ["code", "kind", "value", "max_uses", "ends_at"]);
  const fields: Record<string, string> = {};
  let discount: { percent_off: number } | { amount_off_minor: number } | undefined;
  if (entered.kind === "percent") {
    const percent = whole(entered.value);
    if (Number.isNaN(percent)) fields.value = reason(t, "percent_off", "out_of_range");
    else discount = { percent_off: percent };
  } else {
    const amount = toMinor(entered.value, text(form, "currency"));
    if (!amount) fields.value = reason(t, "amount_off_minor", "out_of_range");
    else discount = { amount_off_minor: amount };
  }
  const maxUses = entered.max_uses.trim() ? whole(entered.max_uses) : undefined;
  if (Number.isNaN(maxUses)) fields.max_uses = reason(t, "max_uses", "out_of_range");
  const endsAt = entered.ends_at ? zonedToUtc(entered.ends_at, text(form, "time_zone")) : undefined;
  if (endsAt === null) fields.ends_at = t.reasons.invalid;
  if (Object.keys(fields).length > 0 || !discount) return { fields, values: entered };

  const answer = await reach(() =>
    api.POST("/organisations/{organisationId}/events/{eventId}/promo-codes", {
      headers,
      params: { path: { ...orgPath(form), eventId: text(form, "event") } },
      body: { code: entered.code, ...discount, max_uses: maxUses, ends_at: endsAt ?? undefined },
    }),
  );
  if (!answer) return { error: t.errors.generic, values: entered };
  if (!answer.data) return failed(t, lang, answer, entered, { percent_off: "value", amount_off_minor: "value" });
  changed();
  return { done: true };
}

export async function sendEventMessage(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const entered = values(form, ["subject", "body"]);
  const answer = await reach(() =>
    api.POST("/organisations/{organisationId}/events/{eventId}/messages", {
      headers,
      params: { path: { ...orgPath(form), eventId: text(form, "event") } },
      body: { subject: entered.subject, body: entered.body },
    }),
  );
  if (!answer) return { error: t.errors.generic, values: entered };
  if (answer.response.status === 429) return { error: t.dashboard.messages.limit, values: entered };
  if (!answer.data) return failed(t, lang, answer, entered);
  changed();
  return { done: true };
}

export async function endPromoCode(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const answer = await reach(() =>
    api.POST("/organisations/{organisationId}/events/{eventId}/promo-codes/{promoCodeId}/end", {
      headers,
      params: { path: { ...orgPath(form), eventId: text(form, "event"), promoCodeId: text(form, "promo_code") } },
    }),
  );
  if (!answer) return { error: t.errors.generic };
  if (!answer.data) return failed(t, lang, answer);
  changed();
  return { done: true };
}

/** Adds an entrance, or changes the one named in the form, admitting the ticket types ticked. */
export async function saveEntrance(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const ticketTypes = form.getAll("ticket_type").map(String);
  const entered = { name: text(form, "name"), ticket_types: ticketTypes.join(",") };
  const body = { name: entered.name, ticket_type_ids: ticketTypes };
  const path = { ...orgPath(form), eventId: text(form, "event") };
  const entranceId = text(form, "entrance");
  const answer = await reach(() =>
    entranceId
      ? api.PUT("/organisations/{organisationId}/events/{eventId}/entrances/{entranceId}", {
          headers,
          params: { path: { ...path, entranceId } },
          body,
        })
      : api.POST("/organisations/{organisationId}/events/{eventId}/entrances", { headers, params: { path }, body }),
  );
  if (!answer) return { error: t.errors.generic, values: entered };
  if (!answer.data) return failed(t, lang, answer, entered, { ticket_type_ids: "ticket_types" });
  changed();
  return entranceId ? { done: true, values: entered } : { done: true };
}

export async function deleteEntrance(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const headers = await auth(lang);
  const answer = await reach(() =>
    api.DELETE("/organisations/{organisationId}/events/{eventId}/entrances/{entranceId}", {
      headers,
      params: { path: { ...orgPath(form), eventId: text(form, "event"), entranceId: text(form, "entrance") } },
    }),
  );
  if (!answer) return { error: t.errors.generic };
  if (answer.response.status !== 204) return failed(t, lang, answer);
  changed();
  return { done: true };
}
