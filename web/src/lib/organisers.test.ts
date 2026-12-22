import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The cookie jar, redirects and revalidation of Next, as plain objects.
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined) }),
}));
vi.mock("next/navigation", () => ({
  unstable_rethrow: () => {},
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
const revalidated: string[] = [];
vi.mock("next/cache", () => ({ revalidatePath: (path: string, type: string) => revalidated.push(`${path} ${type}`) }));

class Redirect extends Error {
  constructor(public url: string) {
    super(`redirect to ${url}`);
  }
}

const {
  acceptInvitation,
  createPromoCode,
  deleteEntrance,
  deleteSection,
  deleteTicketType,
  endPromoCode,
  deleteVenue,
  draftEvent,
  draftTranslation,
  explainOrderCheck,
  saveTranslation,
  inviteMember,
  publishEvent,
  refundOrder,
  removeMember,
  saveEntrance,
  saveEvent,
  saveSection,
  saveTicketType,
  sendEventMessage,
  setMemberRole,
} = await import("./organisers");

type Call = { method: string; path: string; body: unknown; authorization: string | null };
let calls: Call[];

/** Makes the API answer with status and body, and records what was sent to it. */
function apiAnswers(status: number, body?: unknown) {
  vi.stubGlobal("fetch", async (request: Request) => {
    const text = await request.text();
    calls.push({
      method: request.method,
      path: new URL(request.url).pathname,
      body: text ? JSON.parse(text) : undefined,
      authorization: request.headers.get("authorization"),
    });
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  });
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const org = "0193a000-0000-7000-8000-000000000001";
const eventId = "0193a000-0000-7000-8000-000000000002";
const venueId = "0193a000-0000-7000-8000-000000000003";

const event = {
  id: eventId,
  slug: "spring-night-ab12cd34",
  status: "draft",
  venue_id: venueId,
  name: "Spring Night",
  description: "",
  starts_at: "2027-05-01T17:30:00Z",
  ends_at: "2027-05-01T21:00:00Z",
  time_zone: "Europe/Berlin",
  currency: "EUR",
  ticket_types: [],
};

const eventForm = {
  lang: "en",
  organisation: org,
  name: "Spring Night",
  description: "",
  venue_id: venueId,
  starts_at: "2027-05-01T19:30",
  ends_at: "2027-05-01T23:00",
  time_zone: "Europe/Berlin",
  currency: "EUR",
};

beforeEach(() => {
  jar.clear();
  jar.set("doorline_session", "session-token");
  calls = [];
  revalidated.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

describe("without a session", () => {
  it("signs in first and calls nothing", async () => {
    jar.clear();
    apiAnswers(201, event);
    await expect(saveEvent({}, form(eventForm))).rejects.toEqual(new Redirect("/en/sign-in?next=%2Fen%2Fdashboard"));
    expect(calls).toEqual([]);
  });

  it("signs in again when the API says the session ended", async () => {
    apiAnswers(401, { code: "unauthenticated", message: "…" });
    await expect(deleteVenue({}, form({ lang: "de", organisation: org, venue: venueId }))).rejects.toEqual(
      new Redirect("/de/sign-in?next=%2Fde%2Fdashboard"),
    );
  });
});

describe("draftEvent", () => {
  const notes = { lang: "de", organisation: org, notes: "3 bands, doors 18", language: "en" };
  const draft = { name: "Harbour Lights", description: "Three bands.", missing: ["How old do visitors have to be?"] };

  it("asks for a text in the language chosen, not the website's, and keeps the notes", async () => {
    apiAnswers(200, draft);
    expect(await draftEvent({}, form(notes))).toEqual({ draft, values: { notes: "3 bands, doors 18", language: "en" } });
    expect(calls[0]).toMatchObject({
      method: "POST",
      path: `/organisations/${org}/event-drafts`,
      authorization: "Bearer session-token",
      body: { notes: "3 bands, doors 18", language: "en" },
    });
    expect(revalidated).toEqual([]);
  });

  it("says why there is no text, and leaves the one from before", async () => {
    apiAnswers(422, { code: "invalid", message: "…", fields: { notes: "refused" } });
    const refused = await draftEvent({ draft }, form(notes));
    expect(refused).toMatchObject({ draft, values: { notes: "3 bands, doors 18" } });
    expect(refused.fields?.notes).toMatch(/abgelehnt/);

    apiAnswers(503, { code: "ai_unavailable", message: "…" });
    const unavailable = await draftEvent({ draft }, form(notes));
    expect(unavailable.draft).toEqual(draft);
    expect(unavailable.error).toMatch(/keine brauchbare Antwort/);
  });
});

describe("translations", () => {
  // The website is in English, the version in German.
  const version = { lang: "en", organisation: org, event: eventId, language: "de", name: "Frühlingsnacht", description: "" };
  const path = `/organisations/${org}/events/${eventId}/translations/de`;

  it("saves the version in its own language", async () => {
    apiAnswers(200, { language: "de", name: "Frühlingsnacht", description: "", outdated: false });
    expect(await saveTranslation({}, form(version))).toEqual({ done: true, values: { name: "Frühlingsnacht", description: "" } });
    expect(calls[0]).toMatchObject({ method: "PUT", path, body: { name: "Frühlingsnacht", description: "" } });
    expect(revalidated).toEqual(["/[lang]/dashboard layout"]);
  });

  it("hands over a translation without saving it, and says why there is none", async () => {
    apiAnswers(200, { name: "Frühlingsnacht", description: "" });
    expect(await draftTranslation({}, form(version))).toEqual({ draft: { name: "Frühlingsnacht", description: "" } });
    expect(calls[0]).toMatchObject({ method: "POST", path: `${path}/draft` });
    expect(revalidated).toEqual([]);

    apiAnswers(422, { code: "invalid", message: "…", fields: { description: "refused" } });
    expect(await draftTranslation({}, form(version))).toEqual({ error: "The AI declined to translate this text." });
  });
});

describe("explainOrderCheck", () => {
  it("asks in the page's language, and says why there is no explanation", async () => {
    const explanation = { stands_out: "Two orders.", harmless: "A friend.", check: "Ask." };
    const fields = { lang: "de", organisation: org, event: eventId, check: "same_name-1" };
    apiAnswers(200, explanation);
    expect(await explainOrderCheck({}, form(fields))).toEqual({ explanation });
    expect(calls[0]).toMatchObject({
      method: "POST",
      path: `/organisations/${org}/events/${eventId}/order-checks/same_name-1/explanation`,
      body: { language: "de" },
    });
    expect(revalidated).toEqual([]);

    apiAnswers(422, { code: "invalid", message: "…", fields: { explanation: "refused" } });
    expect(await explainOrderCheck({}, form(fields))).toEqual({ error: "Die KI hat es abgelehnt, das zu erklären." });
  });
});

describe("saveEvent", () => {
  it("sends the venue's clock times in UTC and opens the new draft", async () => {
    apiAnswers(201, event);
    await expect(saveEvent({}, form(eventForm))).rejects.toEqual(new Redirect(`/en/dashboard/${org}/events/${eventId}`));
    expect(calls[0]).toMatchObject({
      method: "POST",
      path: `/organisations/${org}/events`,
      authorization: "Bearer session-token",
      body: { starts_at: "2027-05-01T17:30:00.000Z", ends_at: "2027-05-01T21:00:00.000Z", time_zone: "Europe/Berlin" },
    });
    expect(revalidated).toEqual(["/[lang]/dashboard layout"]);
  });

  it("changes an existing event in place", async () => {
    apiAnswers(200, event);
    const state = await saveEvent({}, form({ ...eventForm, event: eventId }));
    expect(calls[0]).toMatchObject({ method: "PUT", path: `/organisations/${org}/events/${eventId}` });
    expect(state).toMatchObject({ done: true, values: { starts_at: "2027-05-01T19:30" } });
  });

  it("sends the tax rate typed in percent as millionths; empty is none", async () => {
    apiAnswers(200, event);
    await saveEvent({}, form({ ...eventForm, event: eventId, tax_rate: "8,875" }));
    await saveEvent({}, form({ ...eventForm, event: eventId, tax_rate: "" }));
    expect(calls.map((c) => (c.body as { tax_rate_ppm: number }).tax_rate_ppm)).toEqual([88_750, 0]);
  });

  it("refuses a tax rate that isn't a percentage, and shows the API's reason next to it", async () => {
    apiAnswers(200, event);
    const state = await saveEvent({}, form({ ...eventForm, tax_rate: "19%" }));
    expect(state.fields).toEqual({ tax_rate: "From 0 to 50, with at most 4 decimals." });
    expect(calls).toEqual([]);
    apiAnswers(422, { code: "invalid", message: "…", fields: { tax_rate_ppm: "out_of_range" } });
    expect((await saveEvent({}, form({ ...eventForm, tax_rate: "60" }))).fields).toEqual({ tax_rate: "From 0 to 50, with at most 4 decimals." });
  });

  it("sends the waiting room's rate; empty is none, and one it can't read is refused", async () => {
    apiAnswers(200, event);
    await saveEvent({}, form({ ...eventForm, event: eventId, admit_per_minute: " 500 " }));
    await saveEvent({}, form({ ...eventForm, event: eventId, admit_per_minute: "" }));
    expect(calls.map((c) => (c.body as { admit_per_minute?: number }).admit_per_minute)).toEqual([500, undefined]);
    const state = await saveEvent({}, form({ ...eventForm, admit_per_minute: "lots" }));
    expect(state.fields).toEqual({ admit_per_minute: "From 1 to 100,000 a minute, or empty for no waiting room." });
    expect(calls).toHaveLength(2);
  });

  it("asks for the time zone before it can read the times", async () => {
    apiAnswers(201, event);
    const state = await saveEvent({}, form({ ...eventForm, time_zone: "" }));
    expect(state.fields).toEqual({ time_zone: "Fill this in." });
    expect(calls).toEqual([]);
  });

  it("explains refused fields, with field-specific wording where it reads better", async () => {
    apiAnswers(422, { code: "invalid", message: "…", fields: { ends_at: "too_long", currency: "invalid" } });
    const state = await saveEvent({}, form(eventForm));
    expect(state.fields).toEqual({ ends_at: "An event can last at most 31 days.", currency: "This doesn't look right." });
    expect(state.values?.name).toBe("Spring Night");
    expect(revalidated).toEqual([]);
  });
});

describe("saveTicketType", () => {
  const ticketForm = {
    lang: "de",
    organisation: org,
    event: eventId,
    time_zone: "Europe/Berlin",
    currency: "EUR",
    name: "Early bird",
    description: "",
    price: "12,50",
    quantity: "200",
    max_per_order: "4",
    max_per_buyer: "",
    sales_start: "",
    sales_end: "2027-04-30T23:59",
  };

  it("sends the price in cents and the sales times in UTC, leaving out empty ones", async () => {
    apiAnswers(201, { id: "tt", name: "Early bird", description: "", price_minor: 1250, quantity: 200, max_per_order: 4 });
    const state = await saveTicketType({}, form(ticketForm));
    expect(calls[0]).toMatchObject({ method: "POST", path: `/organisations/${org}/events/${eventId}/ticket-types` });
    expect(calls[0].body).toEqual({
      name: "Early bird",
      description: "",
      price_minor: 1250,
      quantity: 200,
      max_per_order: 4,
      sales_end: "2027-04-30T21:59:00.000Z",
      section_ids: [],
    });
    expect(state).toEqual({ done: true });
  });

  it("sells seats in the sections ticked, and keeps them when the API refuses", async () => {
    apiAnswers(201, {});
    const ticked = form(ticketForm);
    ticked.append("section", "s1");
    ticked.append("section", "s2");
    await saveTicketType({}, ticked);
    expect(calls[0].body).toMatchObject({ section_ids: ["s1", "s2"] });

    apiAnswers(422, { code: "invalid", message: "…", fields: { section_ids: "has_orders" } });
    const state = await saveTicketType({}, ticked);
    expect(state.fields).toEqual({ sections: "Für diese Ticketart gibt es Bestellungen, daher bleiben ihre Bereiche, wie sie sind." });
    expect(state.values?.sections).toBe("s1,s2");
  });

  it("sends a limit per person when one is set", async () => {
    apiAnswers(201, {});
    await saveTicketType({}, form({ ...ticketForm, max_per_buyer: " 6 " }));
    expect(calls[0].body).toMatchObject({ max_per_order: 4, max_per_buyer: 6 });
  });

  it("refuses a price or count it can't read, without calling the API", async () => {
    apiAnswers(201, {});
    const state = await saveTicketType({}, form({ ...ticketForm, price: "12.505", quantity: "lots", max_per_buyer: "two" }));
    expect(state.fields).toEqual({
      price: "Einen Preis wie 12,50 eingeben, oder 0 für kostenlose Tickets.",
      quantity: "Von 1 bis 1.000.000.",
      max_per_buyer: "Von 1 bis 1.000, oder leer für keine Grenze.",
    });
    expect(calls).toEqual([]);
  });

  it("shows the API's price reason next to the price input", async () => {
    apiAnswers(422, { code: "invalid", message: "…", fields: { price_minor: "out_of_range", sales_end: "after_event" } });
    const state = await saveTicketType({}, form({ ...ticketForm, lang: "en" }));
    expect(state.fields).toEqual({
      price: "Enter a price such as 12.50, or 0 for free tickets.",
      sales_end: "This has to be before the event ends.",
    });
  });
});

describe("publishEvent", () => {
  it("says in words what is missing, since the button has no inputs", async () => {
    apiAnswers(422, { code: "invalid", message: "…", fields: { ticket_types: "required" } });
    const state = await publishEvent({}, form({ lang: "en", organisation: org, event: eventId }));
    expect(state).toEqual({ error: "Add a ticket type before publishing." });
  });

  it("publishes and refreshes the dashboard", async () => {
    apiAnswers(200, { ...event, status: "published" });
    const state = await publishEvent({}, form({ lang: "en", organisation: org, event: eventId }));
    expect(calls[0]).toMatchObject({ method: "POST", path: `/organisations/${org}/events/${eventId}/publish` });
    expect(state).toEqual({ done: true });
    expect(revalidated).toHaveLength(1);
  });
});

describe("members", () => {
  it("explains conflicts by their code", async () => {
    apiAnswers(409, { code: "last_owner", message: "…" });
    const state = await setMemberRole({}, form({ lang: "en", organisation: org, user: "u1", role: "manager" }));
    expect(state.error).toBe("An organisation needs an owner. Make someone else an owner first.");

    apiAnswers(409, { code: "in_use", message: "…" });
    expect((await deleteVenue({}, form({ lang: "en", organisation: org, venue: venueId }))).error).toBe(
      "An event takes place at this venue, so it can't be deleted.",
    );

    apiAnswers(409, { code: "has_orders", message: "…" });
    expect((await deleteTicketType({}, form({ lang: "en", organisation: org, event: eventId, ticket_type: "t1" }))).error).toBe(
      "Orders include this ticket type, so it can't be deleted.",
    );
  });

  it("says when the role doesn't allow it", async () => {
    apiAnswers(403, { code: "forbidden", message: "…" });
    const state = await inviteMember({}, form({ lang: "en", organisation: org, email: "kai@example.com", role: "door_staff" }));
    expect(state.error).toBe("Your role doesn't allow this.");
    expect(state.values).toEqual({ email: "kai@example.com", role: "door_staff" });
  });

  it("empties the invitation form for the next one and names who was invited", async () => {
    apiAnswers(202);
    const state = await inviteMember({}, form({ lang: "en", organisation: org, email: "kai@example.com", role: "door_staff" }));
    expect(calls[0].body).toEqual({ email: "kai@example.com", role: "door_staff" });
    expect(state).toEqual({ done: true, values: { invited: "kai@example.com" } });
  });

  it("goes back to the organisations after leaving one", async () => {
    apiAnswers(204);
    await expect(removeMember({}, form({ lang: "en", organisation: org, user: "me", leave: "1" }))).rejects.toEqual(
      new Redirect("/en/dashboard"),
    );
    expect(calls[0]).toMatchObject({ method: "DELETE", path: `/organisations/${org}/members/me` });
  });
});

describe("acceptInvitation", () => {
  it("opens the organisation after joining", async () => {
    apiAnswers(200, { id: org, name: "Northside Live", role: "manager" });
    await expect(acceptInvitation({}, form({ lang: "en", token: "tok" }))).rejects.toEqual(
      new Redirect(`/en/dashboard/${org}`),
    );
    expect(calls[0].body).toEqual({ token: "tok" });
  });

  it("says when the invitation is for someone else, or no longer works", async () => {
    apiAnswers(403, { code: "wrong_account", message: "…" });
    expect((await acceptInvitation({}, form({ lang: "en", token: "tok" }))).error).toMatch(/another email address/);
    apiAnswers(400, { code: "invalid_token", message: "…" });
    expect((await acceptInvitation({}, form({ lang: "en", token: "tok" }))).error).toMatch(/doesn't work any more/);
  });

  it("signs in first and comes back to the invitation", async () => {
    jar.clear();
    const back = new Redirect(`/en/sign-in?next=${encodeURIComponent("/en/invitation?token=a%2Bb")}`);
    await expect(acceptInvitation({}, form({ lang: "en", token: "a+b" }))).rejects.toEqual(back);

    jar.set("doorline_session", "expired");
    apiAnswers(401, { code: "unauthenticated", message: "…" });
    await expect(acceptInvitation({}, form({ lang: "en", token: "a+b" }))).rejects.toEqual(back);
  });
});

describe("refundOrder", () => {
  const orderId = "0193a000-0000-7000-8000-000000000009";
  const refund = (amount: string, lang = "en") =>
    form({ lang, organisation: org, event: eventId, order: orderId, currency: "EUR", amount });

  it("sends the amount in minor units and shows the change", async () => {
    apiAnswers(200, { id: orderId });
    expect(await refundOrder({}, refund("12,50"))).toEqual({ done: true });
    expect(calls).toEqual([
      expect.objectContaining({
        method: "POST",
        path: `/organisations/${org}/events/${eventId}/orders/${orderId}/refunds`,
        body: { amount_minor: 1250 },
      }),
    ]);
    expect(revalidated.at(-1)).toBe("/[lang]/dashboard layout");
  });

  it("refuses an amount that isn't one before asking", async () => {
    apiAnswers(200, {});
    for (const amount of ["0", "", "abc", "1.234"]) {
      const state = await refundOrder({}, refund(amount));
      expect(state.fields).toEqual({ amount: "Enter an amount above 0, up to what is left." });
    }
    expect(calls).toEqual([]);
  });

  it("puts the API's reasons next to the amount or above the form", async () => {
    apiAnswers(422, { code: "invalid", message: "Invalid.", fields: { amount_minor: "out_of_range" } });
    expect((await refundOrder({}, refund("99", "de"))).fields).toEqual({ amount: "Geben Sie einen Betrag über 0 ein, höchstens den Rest." });
    apiAnswers(409, { code: "not_refundable", message: "Nothing left." });
    expect((await refundOrder({}, refund("1"))).error).toBe("There is nothing left to refund on this order.");
    apiAnswers(503, { code: "payments_unavailable", message: "No payments." });
    expect((await refundOrder({}, refund("1"))).error).toBe("This server takes no payments, so it can't refund either.");
  });
});

describe("createPromoCode", () => {
  const code = (fields: Record<string, string>) =>
    form({ lang: "en", organisation: org, event: eventId, currency: "EUR", time_zone: "Europe/Berlin", code: "summer-20", max_uses: "", ends_at: "", ...fields });

  it("sends a percentage, or an amount in minor units, with the end in the venue's time", async () => {
    apiAnswers(201, { id: "x" });
    expect(await createPromoCode({}, code({ kind: "percent", value: "20", max_uses: "50" }))).toEqual({ done: true });
    expect(await createPromoCode({}, code({ kind: "amount", value: "7,50", ends_at: "2027-05-01T18:00" }))).toEqual({ done: true });
    expect(calls.map((c) => c.body)).toEqual([
      { code: "summer-20", percent_off: 20, max_uses: 50 },
      { code: "summer-20", amount_off_minor: 750, ends_at: "2027-05-01T16:00:00.000Z" },
    ]);
    expect(calls[0].path).toBe(`/organisations/${org}/events/${eventId}/promo-codes`);
  });

  it("refuses values that aren't numbers before asking", async () => {
    apiAnswers(201, {});
    const state = await createPromoCode({}, code({ kind: "percent", value: "20%", max_uses: "many" }));
    expect(state.fields).toEqual({ value: "From 1 to 100.", max_uses: "From 1 to 1,000,000." });
    expect((await createPromoCode({}, code({ kind: "amount", value: "0" }))).fields).toEqual({ value: "Enter an amount above 0." });
    expect(calls).toEqual([]);
  });

  it("puts the API's reasons next to the fields the form shows", async () => {
    apiAnswers(422, { code: "invalid", message: "Invalid.", fields: { code: "taken", percent_off: "out_of_range" } });
    const state = await createPromoCode({}, code({ kind: "percent", value: "120" }));
    expect(state.fields).toEqual({ code: "The event has this code already.", value: "From 1 to 100." });
  });
});

describe("sendEventMessage", () => {
  const message = (fields: Record<string, string>) => form({ lang: "de", organisation: org, event: eventId, subject: "Einlass", body: "Ab 19 Uhr.", ...fields });

  it("sends the message and refreshes the history", async () => {
    apiAnswers(201, { id: "m" });
    expect(await sendEventMessage({}, message({}))).toEqual({ done: true });
    expect(calls[0]).toMatchObject({ method: "POST", path: `/organisations/${org}/events/${eventId}/messages`, body: { subject: "Einlass", body: "Ab 19 Uhr." } });
    expect(revalidated).toHaveLength(1);
  });

  it("says when the day's messages are used up, keeping what was written", async () => {
    apiAnswers(429, { code: "rate_limited", message: "Too many." });
    expect(await sendEventMessage({}, message({}))).toEqual({
      error: "Diese Veranstaltung hat heute schon 5 Nachrichten gesendet. Bitte morgen wieder.",
      values: { subject: "Einlass", body: "Ab 19 Uhr." },
    });
  });

  it("explains a refusal next to its field, or that nobody has a ticket", async () => {
    apiAnswers(422, { code: "invalid", message: "Invalid.", fields: { subject: "invalid" } });
    expect((await sendEventMessage({}, message({ subject: "a\nb" }))).fields).toEqual({ subject: "Bitte schreiben Sie den Betreff in eine Zeile." });
    apiAnswers(409, { code: "no_recipients", message: "Nobody." });
    expect((await sendEventMessage({}, message({}))).error).toBe("Noch hat niemand ein Ticket, also gibt es niemanden anzuschreiben.");
  });
});

describe("endPromoCode", () => {
  it("ends the code and shows the change", async () => {
    apiAnswers(200, { id: "x" });
    expect(await endPromoCode({}, form({ lang: "en", organisation: org, event: eventId, promo_code: "abc" }))).toEqual({ done: true });
    expect(calls[0]).toMatchObject({ method: "POST", path: `/organisations/${org}/events/${eventId}/promo-codes/abc/end` });
  });
});

describe("saveEntrance", () => {
  const entrance = (fields: Record<string, string>, types: string[]) => {
    const data = form({ lang: "en", organisation: org, event: eventId, ...fields });
    for (const type of types) data.append("ticket_type", type);
    return data;
  };

  it("adds an entrance with the ticket types ticked, or changes one", async () => {
    apiAnswers(201, { id: "x" });
    expect(await saveEntrance({}, entrance({ name: "VIP lounge" }, ["a", "b"]))).toEqual({ done: true });
    expect(await saveEntrance({}, entrance({ name: "Main door", entrance: "e1" }, []))).toEqual({
      done: true,
      values: { name: "Main door", ticket_types: "" },
    });
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([
      ["POST", `/organisations/${org}/events/${eventId}/entrances`, { name: "VIP lounge", ticket_type_ids: ["a", "b"] }],
      ["PUT", `/organisations/${org}/events/${eventId}/entrances/e1`, { name: "Main door", ticket_type_ids: [] }],
    ]);
    expect(revalidated).toContain("/[lang]/dashboard layout");
  });

  it("keeps what was entered and puts the reasons next to the fields", async () => {
    apiAnswers(422, { code: "invalid", message: "Invalid.", fields: { name: "taken", ticket_type_ids: "invalid" } });
    expect(await saveEntrance({}, entrance({ name: "Main door" }, ["a"]))).toEqual({
      fields: { name: "The event has an entrance with this name.", ticket_types: "Pick ticket types of this event." },
      values: { name: "Main door", ticket_types: "a" },
    });
  });
});

describe("deleteEntrance", () => {
  it("removes the entrance", async () => {
    apiAnswers(204);
    expect(await deleteEntrance({}, form({ lang: "en", organisation: org, event: eventId, entrance: "e1" }))).toEqual({ done: true });
    expect(calls[0]).toMatchObject({ method: "DELETE", path: `/organisations/${org}/events/${eventId}/entrances/e1` });
  });
});

describe("saveSection", () => {
  const seats = [{ row: "A", number: "1", x: 0, y: 0, kind: "wheelchair" }];
  const section = (fields: Record<string, string>) =>
    form({ lang: "en", organisation: org, venue: venueId, name: "Stalls", seats: JSON.stringify(seats), ...fields });

  it("adds a section with its seats, or changes one", async () => {
    apiAnswers(201, { id: "s1", name: "Stalls", seats: [] });
    expect(await saveSection({}, section({}))).toEqual({ done: true });
    expect(await saveSection({}, section({ section: "s1", name: "Parkett" }))).toMatchObject({ done: true, values: { name: "Parkett" } });
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([
      ["POST", `/organisations/${org}/venues/${venueId}/sections`, { name: "Stalls", seats }],
      ["PUT", `/organisations/${org}/venues/${venueId}/sections/s1`, { name: "Parkett", seats }],
    ]);
    expect(revalidated).toContain("/[lang]/dashboard layout");
  });

  it("says why the API refused, in words for seat maps", async () => {
    apiAnswers(422, { code: "invalid", message: "…", fields: { name: "taken" } });
    expect((await saveSection({}, section({}))).fields).toEqual({ name: "The venue has a section with this name." });
    apiAnswers(422, { code: "invalid", message: "…", fields: { seats: "invalid" } });
    expect((await saveSection({}, section({}))).error).toBe("Two seats share a row and number, or a seat is off the map.");
    apiAnswers(409, { code: "in_use", message: "…" });
    expect((await saveSection({}, section({ section: "s1" }))).error).toBe("A seat this would remove was sold or is held, so it stays.");
  });

  it("sends nothing when the seats aren't JSON", async () => {
    apiAnswers(201, {});
    expect((await saveSection({}, section({ seats: "not json" }))).error).toBe("Something went wrong. Please try again.");
    expect(calls).toEqual([]);
  });
});

describe("deleteSection", () => {
  it("removes the section, or says why it stays", async () => {
    apiAnswers(204);
    const fields = form({ lang: "de", organisation: org, venue: venueId, section: "s1" });
    expect(await deleteSection({}, fields)).toEqual({ done: true });
    expect(calls[0]).toMatchObject({ method: "DELETE", path: `/organisations/${org}/venues/${venueId}/sections/s1` });
    apiAnswers(409, { code: "in_use", message: "…" });
    expect((await deleteSection({}, fields)).error).toMatch(/^Eine Ticketart verkauft diesen Bereich/);
  });
});
