"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActionState, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import { locales, type Locale } from "@/i18n/locales";
import type { DraftState, ExplanationState, FormState, TranslationState } from "@/lib/form-data";
import {
  acceptInvitation,
  createOrganisation,
  createPromoCode,
  deleteTranslation,
  draftEvent,
  draftTranslation,
  explainOrderCheck,
  inviteMember,
  publishEvent,
  refundOrder,
  removeMember,
  renameOrganisation,
  saveEntrance,
  saveEvent,
  saveTicketType,
  saveTranslation,
  saveVenue,
  sendEventMessage,
  setMemberRole,
} from "@/lib/organisers";
import { Done, Message, Spinner, Submit } from "../forms";
import { buttonClass, inputClass } from "../styles";

type Action = (state: FormState, form: FormData) => Promise<FormState>;
type Option = { value: string; label: string };
type Common = { t: Dictionary; lang: Locale };

/** Hidden inputs that say what a form is about, such as the organisation and the event. */
function Hidden({ fields }: { fields: Record<string, string> }) {
  return Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
}

type FieldProps = {
  /** Keeps IDs unique when a page has several forms with the same fields. */
  form: string;
  name: string;
  label: string;
  state: FormState;
  initial?: string;
  hint?: string;
  required?: boolean;
};

function Field({
  form,
  name,
  label,
  state,
  initial = "",
  hint,
  required = true,
  type = "text",
  autoComplete = "off",
  options,
  multiline,
  ...input
}: FieldProps & {
  type?: string;
  autoComplete?: string;
  options?: Option[];
  multiline?: boolean;
  inputMode?: "decimal" | "numeric";
  maxLength?: number;
  placeholder?: string;
}) {
  const id = `${form}-${name}`;
  const error = state.fields?.[name];
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  const common = {
    id,
    name,
    required,
    defaultValue: state.values?.[name] ?? initial,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": described,
    className: inputClass,
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {options ? (
        // React resets a form after its action; a select resets to the option it was first drawn
        // with, so it's drawn afresh whenever the value to keep changes.
        <select key={common.defaultValue} {...common}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      ) : multiline ? (
        <textarea {...common} rows={4} maxLength={input.maxLength} placeholder={input.placeholder} />
      ) : (
        <input {...common} {...input} type={type} autoComplete={autoComplete} />
      )}
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function Tabs({ t, base, ask, owner }: { t: Dictionary; base: string; ask: boolean; owner: boolean }) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const tabs = [
    { href: base, label: t.dashboard.tabs.events, current: pathname === base || pathname.startsWith(`${base}/events`) },
    { href: `${base}/venues`, label: t.dashboard.tabs.venues },
    { href: `${base}/members`, label: t.dashboard.tabs.members },
    ...(ask ? [{ href: `${base}/ask`, label: t.dashboard.tabs.ask }] : []),
    ...(owner ? [{ href: `${base}/settings`, label: t.dashboard.tabs.settings }] : []),
  ];

  // The pill under the current tab glides to the next one. It's placed by hand, as the tabs' widths
  // depend on the language and the font.
  useLayoutEffect(() => {
    const place = () => {
      const current = nav.current?.querySelector<HTMLElement>("[aria-current=page]");
      if (!pill.current) return;
      pill.current.style.opacity = current ? "1" : "0";
      if (current) {
        pill.current.style.width = `${current.offsetWidth}px`;
        pill.current.style.transform = `translateX(${current.offsetLeft}px)`;
      }
    };
    place();
    // On a phone the tabs scroll sideways: keep the current one in view.
    const current = nav.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (nav.current && current) {
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      nav.current.scrollTo({ left: current.offsetLeft - (nav.current.clientWidth - current.offsetWidth) / 2, behavior: reduce ? "instant" : "smooth" });
    }
    const observer = new ResizeObserver(place);
    if (nav.current) observer.observe(nav.current);
    return () => observer.disconnect();
  }, [pathname]);

  return (
    <nav ref={nav} className="relative flex max-w-full self-start overflow-x-auto rounded-xl [scrollbar-width:none] border border-line bg-surface-2 p-1 text-sm">
      <span
        ref={pill}
        aria-hidden
        className="absolute top-1 bottom-1 left-0 rounded-lg bg-surface opacity-0 shadow-card transition-[transform,width] duration-300 ease-(--ease-out-soft)"
      />
      {tabs.map((tab) => {
        const current = tab.current ?? pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={current ? "page" : undefined}
            className="relative rounded-lg px-4 py-1.5 font-medium whitespace-nowrap text-muted transition-colors hover:text-foreground aria-[current=page]:text-foreground"
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** How long a destructive button has to be held. */
const holdMs = 900;

/**
 * A single button that runs an action. With confirm set it is held to confirm: pressed and held with a
 * pointer, Enter or Space while it fills, and let go early to call it off. A click with neither, as
 * assistive technology sends, asks the confirm question instead.
 */
export function ActionButton({
  action,
  fields,
  label,
  confirm,
  hold,
  danger,
}: {
  action: Action;
  fields: Record<string, string>;
  label: string;
  /** The question asked when the button can't be held. */
  confirm?: string;
  /** Says to hold the button; shown after a press too short to count. */
  hold?: string;
  danger?: boolean;
}) {
  const [state, run, pending] = useActionState(action, {});
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [holding, setHolding] = useState(false);
  const [short, setShort] = useState(false);
  const hintId = useId();

  const start = () => {
    clearTimeout(timer.current);
    setHolding(true);
    setShort(false);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      setHolding(false);
      form.current?.requestSubmit();
    }, holdMs);
  };
  const stop = () => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
    setShort(true);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const activates = (key: string) => key === "Enter" || key === " ";

  return (
    <form action={run} ref={form} className="flex flex-col gap-1">
      <Hidden fields={fields} />
      <button
        type="submit"
        disabled={pending}
        aria-describedby={confirm ? hintId : undefined}
        className={`relative self-start overflow-hidden ${confirm ? "touch-none select-none" : ""} ${buttonClass(danger ? "danger" : "secondary", "sm")}`}
        {...(confirm && {
          onPointerDown: (e) => e.button === 0 && start(),
          onPointerUp: stop,
          onPointerLeave: stop,
          onPointerCancel: stop,
          onContextMenu: (e) => e.preventDefault(),
          onKeyDown: (e) => {
            if (!activates(e.key)) return;
            e.preventDefault();
            if (!e.repeat) start();
          },
          onKeyUp: (e) => {
            if (!activates(e.key)) return;
            e.preventDefault();
            stop();
          },
          onClick: (e) => {
            e.preventDefault();
            // Neither a pointer nor a key was held: ask instead.
            if (e.detail === 0 && !holding && window.confirm(confirm)) form.current?.requestSubmit();
          },
        })}
      >
        {confirm && (
          <span
            aria-hidden
            className={`absolute inset-0 origin-left bg-current/15 ${holding ? "scale-x-100 transition-transform ease-linear" : "scale-x-0 transition-transform duration-150 ease-out"}`}
            style={holding ? { transitionDuration: `${holdMs}ms` } : undefined}
          />
        )}
        <span className="relative inline-flex items-center gap-2">
          {pending && <Spinner />}
          {label}
        </span>
      </button>
      {confirm && (
        <span id={hintId} className={short ? "animate-enter text-xs text-muted" : "sr-only"}>
          {hold}
        </span>
      )}
      <Message state={state} />
    </form>
  );
}

export function CreateOrganisationForm({ t, lang }: Common) {
  const [state, action, pending] = useActionState(createOrganisation, {});
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Hidden fields={{ lang }} />
      <Field form="new-organisation" name="name" label={t.dashboard.fields.name} state={state} maxLength={100} />
      <Message state={state} />
      <Submit pending={pending}>{t.dashboard.create.submit}</Submit>
    </form>
  );
}

export function RenameForm({ t, lang, organisation, name }: Common & { organisation: string; name: string }) {
  const [state, action, pending] = useActionState(renameOrganisation, {});
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Hidden fields={{ lang, organisation }} />
      <Field form="rename" name="name" label={t.dashboard.fields.name} state={state} initial={name} maxLength={100} />
      <Message state={state} />
      {state.done && <Done>{t.dashboard.saved}</Done>}
      <Submit pending={pending}>{t.dashboard.settings.save}</Submit>
    </form>
  );
}

function roleOptions(t: Dictionary): Option[] {
  return (["owner", "manager", "door_staff"] as const).map((role) => ({ value: role, label: t.dashboard.roles[role] }));
}

export function InviteForm({ t, lang, organisation }: Common & { organisation: string }) {
  const [state, action, pending] = useActionState(inviteMember, {});
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Hidden fields={{ lang, organisation }} />
      {state.done && <Done>{t.dashboard.members.invite.done.replace("{email}", state.values?.invited ?? "")}</Done>}
      <Field form="invite" name="email" label={t.dashboard.fields.email} type="email" autoComplete="off" state={state} />
      <Field
        form="invite"
        name="role"
        label={t.dashboard.fields.role}
        state={state}
        initial="manager"
        options={roleOptions(t)}
        hint={t.dashboard.members.roleHelp}
      />
      <Message state={state} />
      <Submit pending={pending}>{t.dashboard.members.invite.submit}</Submit>
    </form>
  );
}

export function RoleForm({ t, lang, organisation, user, role }: Common & { organisation: string; user: string; role: string }) {
  const [state, action, pending] = useActionState(setMemberRole, {});
  const id = `role-${user}`;
  return (
    <form action={action} className="flex flex-col gap-1">
      <Hidden fields={{ lang, organisation, user }} />
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="sr-only">
          {t.dashboard.fields.role}
        </label>
        <select id={id} name="role" defaultValue={role} className={`${inputClass} w-auto py-1.5 text-sm`}>
          {roleOptions(t).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <button type="submit" disabled={pending} className={buttonClass("secondary", "sm")}>
          {pending && <Spinner />}
          {t.dashboard.members.changeRole}
        </button>
      </div>
      <Message state={state} />
    </form>
  );
}

export function RemoveMemberButton({
  t,
  lang,
  organisation,
  user,
  leave,
}: Common & { organisation: string; user: string; leave?: boolean }) {
  return (
    <ActionButton
      action={removeMember}
      fields={{ lang, organisation, user, ...(leave ? { leave: "1" } : {}) }}
      label={leave ? t.dashboard.members.leave : t.dashboard.members.remove}
      confirm={leave ? t.dashboard.members.confirmLeave : t.dashboard.confirmDelete}
      hold={t.dashboard.hold}
      danger
    />
  );
}

export function VenueForm({
  t,
  lang,
  organisation,
  venue,
}: Common & { organisation: string; venue?: { id: string; name: string; address: string; city: string; country: string } }) {
  const [state, action, pending] = useActionState(saveVenue, {});
  const form = venue ? `venue-${venue.id}` : "new-venue";
  const f = t.dashboard.fields;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Hidden fields={{ lang, organisation, ...(venue ? { venue: venue.id } : {}) }} />
      <Field form={form} name="name" label={f.name} state={state} initial={venue?.name} maxLength={100} />
      <Field form={form} name="address" label={f.address} state={state} initial={venue?.address} maxLength={200} />
      <Field form={form} name="city" label={f.city} state={state} initial={venue?.city} maxLength={100} />
      <Field
        form={form}
        name="country"
        label={f.country}
        state={state}
        initial={venue?.country}
        hint={t.dashboard.hints.country}
        maxLength={2}
      />
      <Message state={state} />
      {state.done && <Done>{t.dashboard.saved}</Done>}
      <Submit pending={pending}>{venue ? t.dashboard.venues.save : t.dashboard.venues.add}</Submit>
    </form>
  );
}

export type EventValues = {
  id: string;
  name: string;
  description: string;
  venue_id: string;
  starts_at: string;
  ends_at: string;
  time_zone: string;
  currency: string;
  /** In percent, such as "7". */
  tax_rate: string;
  admit_per_minute: string;
};

type EventText = { name: string; description: string };

/** Reads and sets the name and description in the event form, which keeps its own values. */
function eventText(form: HTMLFormElement | null) {
  const input = (name: string) => form?.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement;
  return {
    read: (): EventText => ({ name: input("name").value, description: input("description").value }),
    write: (text: EventText) => {
      input("name").value = text.name;
      input("description").value = text.description;
    },
  };
}

/**
 * Writes the event's name and description from rough notes. The text is shown first; taking it fills
 * the event form, which the organiser still has to save, and the text it replaced can come back.
 */
function WriteFromNotes({ t, lang, organisation, target }: Common & { organisation: string; target: RefObject<HTMLFormElement | null> }) {
  const [state, action, pending] = useActionState<DraftState, FormData>(draftEvent, {});
  /** The text that was taken, and the one it replaced. */
  const [taken, setTaken] = useState<{ text: string; before: EventText }>();
  const d = t.dashboard.draft;
  const { draft } = state;
  // Tells texts apart: after a failed try the same one comes back as another object.
  const written = draft && `${draft.name}\n${draft.description}`;
  const inForm = taken !== undefined && taken.text === written;
  const headingId = useId();
  return (
    <details className="disclosure group/disclosure rounded-xl border border-line bg-surface-2">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <svg aria-hidden viewBox="0 0 20 20" className="size-4 text-primary" fill="currentColor">
          <path d="M8 2.5 9.6 7 14 8.6 9.6 10.2 8 14.7 6.4 10.2 2 8.6 6.4 7zM15 11.5l.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9z" />
        </svg>
        {d.open}
      </summary>
      <div className="flex flex-col gap-5 px-4 pt-1 pb-4">
        <form action={action} className="flex flex-col gap-4" noValidate>
          <Hidden fields={{ lang, organisation }} />
          <p className="text-sm text-muted">{d.intro}</p>
          <Field form="draft" name="notes" label={d.notes} state={state} placeholder={d.placeholder} maxLength={5000} multiline />
          <Field
            form="draft"
            name="language"
            label={d.language}
            state={state}
            initial={lang}
            options={locales.map((locale) => ({ value: locale, label: d.languages[locale] }))}
          />
          <Message state={state} />
          <Submit pending={pending}>{draft ? d.again : d.write}</Submit>
        </form>
        <p role="status" className={pending ? "text-sm text-muted" : "sr-only"}>
          {pending ? d.writing : draft && !inForm ? d.ready : ""}
        </p>
        {draft && (
          <section
            // A new text comes in again.
            key={written}
            aria-labelledby={headingId}
            aria-busy={pending || undefined}
            className={`flex animate-enter flex-col gap-4 rounded-xl border border-line bg-surface p-4 shadow-card transition-opacity duration-200 ${pending ? "opacity-60" : ""}`}
          >
            <p className="text-xs text-muted">{d.check}</p>
            <h3 id={headingId} className="font-display text-lg font-semibold break-words">
              {draft.name}
            </h3>
            <p className="text-sm break-words whitespace-pre-line">{draft.description}</p>
            {draft.missing.length > 0 && (
              <div className="flex flex-col gap-1.5 border-t border-line pt-4 text-sm">
                <h4 className="font-medium">{d.missing}</h4>
                <ul className="flex list-disc flex-col gap-1 pl-5">
                  {draft.missing.map((question, i) => (
                    <li key={i}>{question}</li>
                  ))}
                </ul>
                <p className="text-muted">{d.missingHint}</p>
              </div>
            )}
            {inForm ? (
              <div className="flex flex-col items-start gap-3">
                <Done>{d.used}</Done>
                <button
                  type="button"
                  className={buttonClass("secondary", "sm")}
                  onClick={() => {
                    eventText(target.current).write(taken.before);
                    setTaken(undefined);
                  }}
                >
                  {d.undo}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={pending}
                className={`self-start ${buttonClass("secondary", "sm")}`}
                onClick={() => {
                  const text = eventText(target.current);
                  setTaken({ text: `${draft.name}\n${draft.description}`, before: text.read() });
                  text.write(draft);
                }}
              >
                {d.use}
              </button>
            )}
          </section>
        )}
      </div>
    </details>
  );
}

export function EventForm({
  t,
  lang,
  organisation,
  event,
  venues,
  timeZones,
  currencies,
  ai,
}: Common & {
  organisation: string;
  /** The event to change, with its times as the venue's clocks show them; none for a new one. */
  event?: EventValues;
  venues: Option[];
  timeZones: Option[];
  currencies: Option[];
  /** An AI model is set up, so the text can be written from notes. */
  ai: boolean;
}) {
  const [state, action, pending] = useActionState(saveEvent, {});
  const form = event ? "event" : "new-event";
  const f = t.dashboard.fields;
  const choose = { value: "", label: f.choose };
  const target = useRef<HTMLFormElement>(null);
  return (
    <div className="flex flex-col gap-6">
      {ai && <WriteFromNotes t={t} lang={lang} organisation={organisation} target={target} />}
      <form action={action} ref={target} className="flex flex-col gap-4" noValidate>
        <Hidden fields={{ lang, organisation, ...(event ? { event: event.id } : {}) }} />
        <Field form={form} name="name" label={f.name} state={state} initial={event?.name} maxLength={150} />
        <Field
          form={form}
          name="description"
          label={f.description}
          state={state}
          initial={event?.description}
          hint={t.dashboard.hints.optional}
          required={false}
          multiline
        />
        <Field form={form} name="venue_id" label={f.venue_id} state={state} initial={event?.venue_id} options={[choose, ...venues]} />
        <div className="grid gap-4 @sm:grid-cols-2">
          <Field form={form} name="starts_at" label={f.starts_at} type="datetime-local" state={state} initial={event?.starts_at} />
          <Field form={form} name="ends_at" label={f.ends_at} type="datetime-local" state={state} initial={event?.ends_at} />
        </div>
        <Field
          form={form}
          name="time_zone"
          label={f.time_zone}
          state={state}
          initial={event?.time_zone}
          options={[choose, ...timeZones]}
          hint={t.dashboard.hints.times}
        />
        <Field
          form={form}
          name="currency"
          label={f.currency}
          state={state}
          initial={event?.currency}
          options={[choose, ...currencies]}
          hint={t.dashboard.hints.currency}
        />
        <Field
          form={form}
          name="tax_rate"
          label={f.tax_rate}
          state={state}
          initial={event?.tax_rate ?? "0"}
          inputMode="decimal"
          hint={t.dashboard.hints.taxRate}
          required={false}
        />
        <Field
          form={form}
          name="admit_per_minute"
          label={f.admit_per_minute}
          state={state}
          initial={event?.admit_per_minute}
          inputMode="numeric"
          hint={t.dashboard.hints.waitingRoom}
          required={false}
        />
        <Message state={state} />
        {state.done && <Done>{t.dashboard.saved}</Done>}
        <Submit pending={pending}>{event ? t.dashboard.events.save : t.dashboard.events.create}</Submit>
      </form>
    </div>
  );
}

/** Has the AI put a group of orders worth a look in words. */
export function ExplainOrdersForm({ t, fields }: { t: Dictionary; fields: Record<string, string> }) {
  const c = t.dashboard.orderChecks;
  const [state, action, pending] = useActionState<ExplanationState, FormData>(explainOrderCheck, {});
  const { explanation } = state;
  return (
    <div className="flex flex-col items-start gap-3">
      {!explanation && (
        <form action={action} className="flex flex-wrap items-center gap-3">
          <Hidden fields={fields} />
          <button type="submit" disabled={pending} aria-busy={pending || undefined} className={buttonClass("secondary", "sm")}>
            {pending && <Spinner />}
            {c.explain}
          </button>
          <p className="text-sm text-muted">{c.hint}</p>
        </form>
      )}
      <Message state={state} />
      <div role="status" className="w-full">
        {pending && <p className="sr-only">{c.explaining}</p>}
        {explanation && (
          <div className="flex animate-enter flex-col gap-3 rounded-xl bg-surface-2 p-4 text-sm">
            {(["stands_out", "harmless", "check"] as const).map((part) => (
              <div key={part} className="flex flex-col gap-0.5">
                <h4 className="font-medium">{c[part]}</h4>
                <p className="break-words whitespace-pre-line">{explanation[part]}</p>
              </div>
            ))}
            <p className="text-xs text-muted">{c.caution}</p>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The event's name and description in one language. A translation by the model fills the inputs, to be
 * checked and saved like one typed by hand.
 */
export function TranslationForm({
  t,
  lang,
  organisation,
  event,
  language,
  translation,
  ai,
}: Common & {
  organisation: string;
  event: string;
  language: Locale;
  /** The saved version, if there is one. */
  translation?: EventText;
  ai: boolean;
}) {
  const d = t.dashboard.translations;
  const target = useRef<HTMLFormElement>(null);
  /** The text a translation replaced, while the translation is in the inputs. */
  const [before, setBefore] = useState<EventText>();
  const [state, action, pending] = useActionState(async (previous: FormState, form: FormData) => {
    const next = await saveTranslation(previous, form);
    if (next.done) setBefore(undefined);
    return next;
  }, {});
  const [draft, translate, translating] = useActionState(async (previous: TranslationState, form: FormData) => {
    const next = await draftTranslation(previous, form);
    if (next.draft) {
      const text = eventText(target.current);
      const replaced = text.read();
      // Translating twice still brings back the person's own text.
      setBefore((first) => first ?? replaced);
      text.write(next.draft);
    }
    return next;
  }, {});
  const form = `translation-${language}`;
  const fields = { lang, organisation, event, language };
  return (
    <div className="flex flex-col gap-4">
      {ai && (
        <form action={translate} className="flex flex-col items-start gap-2">
          <Hidden fields={fields} />
          <button type="submit" disabled={translating || pending} aria-busy={translating || undefined} className={buttonClass("secondary", "sm")}>
            {translating && <Spinner />}
            {d.translate}
          </button>
          <p role="status" className="text-sm text-muted">
            {translating ? d.translating : before ? d.check : d.hint}
          </p>
          {before && !translating && (
            <button
              type="button"
              className={buttonClass("ghost", "sm")}
              onClick={() => {
                eventText(target.current).write(before);
                setBefore(undefined);
              }}
            >
              {d.undo}
            </button>
          )}
          <Message state={draft} />
        </form>
      )}
      <form action={action} ref={target} className="flex flex-col gap-4" noValidate>
        <Hidden fields={fields} />
        <Field form={form} name="name" label={t.dashboard.fields.name} state={state} initial={translation?.name} maxLength={150} />
        <Field
          form={form}
          name="description"
          label={t.dashboard.fields.description}
          state={state}
          initial={translation?.description}
          hint={d.description}
          required={false}
          multiline
        />
        <Message state={state} />
        {state.done && translation && <Done>{t.dashboard.saved}</Done>}
        <Submit pending={pending}>{d.save}</Submit>
      </form>
      {translation && (
        <ActionButton
          action={async (previous, form) => {
            const next = await deleteTranslation(previous, form);
            if (next.done) eventText(target.current).write({ name: "", description: "" });
            return next;
          }}
          fields={fields}
          label={d.remove}
          confirm={t.dashboard.confirmDelete}
          hold={t.dashboard.hold}
          danger
        />
      )}
    </div>
  );
}

export function PublishForm({ t, lang, organisation, event }: Common & { organisation: string; event: string }) {
  const [state, action, pending] = useActionState(publishEvent, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <Hidden fields={{ lang, organisation, event }} />
      <p className="text-sm text-muted">{t.dashboard.events.publishIntro}</p>
      <Message state={state} />
      <Submit pending={pending}>{t.dashboard.events.publish}</Submit>
    </form>
  );
}

export type TicketTypeValues = {
  id: string;
  name: string;
  description: string;
  price: string;
  quantity: string;
  max_per_order: string;
  max_per_buyer: string;
  sales_start: string;
  sales_end: string;
  section_ids: string[];
};

/** Ticked chips, one per option, sent as name once for each ticked. */
function ChipChoice({
  form,
  name,
  legend,
  hint,
  options,
  ticked,
  error,
}: {
  form: string;
  name: string;
  legend: string;
  hint: string;
  options: Option[];
  ticked: string[];
  error?: string;
}) {
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={`${form}-${name}-hint`}>
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      {/* Drawn afresh when the ticked options to keep change, as React resets a form after its action. */}
      <div key={ticked.join(",")} className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm transition-colors select-none hover:border-primary/60 has-checked:border-primary has-checked:bg-primary/10 has-checked:text-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary motion-reduce:transition-none"
          >
            <input type="checkbox" name={name} value={option.value} defaultChecked={ticked.includes(option.value)} className="size-4 accent-primary" />
            {option.label}
          </label>
        ))}
      </div>
      <p id={`${form}-${name}-hint`} className="text-sm text-muted">
        {hint}
      </p>
      {error && <p className="text-sm text-danger">{error}</p>}
    </fieldset>
  );
}

export function TicketTypeForm({
  t,
  lang,
  organisation,
  event,
  timeZone,
  currency,
  ticketType,
  sections,
}: Common & {
  organisation: string;
  event: string;
  timeZone: string;
  currency: string;
  /** The ticket type to change, with its price in the major unit and times as the venue's clocks show them. */
  ticketType?: TicketTypeValues;
  /** The venue's sections; none when it has no seat map. */
  sections: Option[];
}) {
  const [state, action, pending] = useActionState(saveTicketType, {});
  const form = ticketType ? `ticket-type-${ticketType.id}` : "new-ticket-type";
  const f = t.dashboard.fields;
  const h = t.dashboard.hints;
  const ticked = state.values ? state.values.sections.split(",").filter(Boolean) : (ticketType?.section_ids ?? []);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Hidden
        fields={{ lang, organisation, event, time_zone: timeZone, currency, ...(ticketType ? { ticket_type: ticketType.id } : {}) }}
      />
      <Field form={form} name="name" label={f.name} state={state} initial={ticketType?.name} maxLength={100} />
      <Field
        form={form}
        name="description"
        label={f.description}
        state={state}
        initial={ticketType?.description}
        hint={h.optional}
        required={false}
        multiline
      />
      <div className="grid gap-4 @sm:grid-cols-2 @lg:grid-cols-4">
        <Field
          form={form}
          name="price"
          label={f.price}
          state={state}
          initial={ticketType?.price}
          inputMode="decimal"
          hint={h.price.replace("{currency}", currency)}
        />
        <Field form={form} name="quantity" label={f.quantity} state={state} initial={ticketType?.quantity} inputMode="numeric" />
        <Field
          form={form}
          name="max_per_order"
          label={f.max_per_order}
          state={state}
          initial={ticketType?.max_per_order ?? "10"}
          inputMode="numeric"
        />
        <Field
          form={form}
          name="max_per_buyer"
          label={f.max_per_buyer}
          state={state}
          initial={ticketType?.max_per_buyer}
          inputMode="numeric"
          hint={h.perBuyer}
          required={false}
        />
      </div>
      <div className="grid gap-4 @sm:grid-cols-2">
        <Field
          form={form}
          name="sales_start"
          label={f.sales_start}
          type="datetime-local"
          state={state}
          initial={ticketType?.sales_start}
          hint={h.salesStart}
          required={false}
        />
        <Field
          form={form}
          name="sales_end"
          label={f.sales_end}
          type="datetime-local"
          state={state}
          initial={ticketType?.sales_end}
          hint={h.salesEnd}
          required={false}
        />
      </div>
      {sections.length > 0 && (
        <ChipChoice
          form={form}
          name="section"
          legend={t.dashboard.ticketTypes.sections}
          hint={t.dashboard.ticketTypes.sectionsHint}
          options={sections}
          ticked={ticked}
          error={state.fields?.sections}
        />
      )}
      <Message state={state} />
      {state.done && <Done>{t.dashboard.saved}</Done>}
      <Submit pending={pending}>{ticketType ? t.dashboard.ticketTypes.save : t.dashboard.ticketTypes.add}</Submit>
    </form>
  );
}

export function AcceptInvitationForm({ t, lang, token }: Common & { token: string }) {
  const [state, action, pending] = useActionState(acceptInvitation, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <Hidden fields={{ lang, token }} />
      <Message state={state} />
      <Submit pending={pending}>{t.invitation.submit}</Submit>
    </form>
  );
}

export function RefundForm({
  t,
  lang,
  organisation,
  event,
  order,
  currency,
  left,
  leftText,
}: Common & {
  organisation: string;
  event: string;
  order: string;
  currency: string;
  /** What is left to refund, in the major unit, such as "40.00". */
  left: string;
  /** The same, as the visitor's language writes it. */
  leftText: string;
}) {
  const [state, action, pending] = useActionState(refundOrder, {});
  const o = t.dashboard.orders;
  return (
    <form
      action={action}
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        if (!window.confirm(o.confirm)) e.preventDefault();
      }}
    >
      <Hidden fields={{ lang, organisation, event, order, currency }} />
      <Field
        form={`refund-${order}`}
        name="amount"
        label={o.amount}
        state={state}
        initial={left}
        inputMode="decimal"
        hint={o.amountHint.replace("{left}", leftText)}
      />
      <Message state={state} />
      <button type="submit" disabled={pending} aria-busy={pending || undefined} className={`self-start ${buttonClass("danger")}`}>
        {pending && <Spinner />}
        {o.refund}
      </button>
    </form>
  );
}

export function PromoCodeForm({
  t,
  lang,
  organisation,
  event,
  timeZone,
  currency,
}: Common & { organisation: string; event: string; timeZone: string; currency: string }) {
  const [state, action, pending] = useActionState(createPromoCode, {});
  const p = t.dashboard.promoCodes;
  const form = "new-promo-code";
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Hidden fields={{ lang, organisation, event, time_zone: timeZone, currency }} />
      <Field form={form} name="code" label={p.code} state={state} hint={p.hints.code} maxLength={32} />
      <div className="grid gap-4 @sm:grid-cols-2">
        <Field
          form={form}
          name="kind"
          label={p.kind}
          state={state}
          initial="percent"
          options={[
            { value: "percent", label: p.kinds.percent },
            { value: "amount", label: p.kinds.amount },
          ]}
        />
        <Field form={form} name="value" label={p.value} state={state} inputMode="decimal" hint={p.hints.value.replace("{currency}", currency)} />
      </div>
      <div className="grid gap-4 @sm:grid-cols-2">
        <Field form={form} name="max_uses" label={p.maxUses} state={state} inputMode="numeric" hint={p.hints.maxUses} required={false} />
        <Field form={form} name="ends_at" label={p.endsAt} type="datetime-local" state={state} hint={p.hints.endsAt} required={false} />
      </div>
      <Message state={state} />
      {state.done && <Done>{t.dashboard.saved}</Done>}
      <Submit pending={pending}>{p.add}</Submit>
    </form>
  );
}

export function EntranceForm({
  t,
  lang,
  organisation,
  event,
  ticketTypes,
  entrance,
}: Common & {
  organisation: string;
  event: string;
  ticketTypes: Option[];
  /** The entrance to change. */
  entrance?: { id: string; name: string; ticket_type_ids: string[] };
}) {
  const [state, action, pending] = useActionState(saveEntrance, {});
  const d = t.dashboard.door;
  const form = entrance ? `entrance-${entrance.id}` : "new-entrance";
  const ticked = state.values ? state.values.ticket_types.split(",").filter(Boolean) : (entrance?.ticket_type_ids ?? []);
  const error = state.fields?.ticket_types;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Hidden fields={{ lang, organisation, event, ...(entrance ? { entrance: entrance.id } : {}) }} />
      <Field form={form} name="name" label={d.name} state={state} initial={entrance?.name} maxLength={80} />
      <ChipChoice
        form={form}
        name="ticket_type"
        legend={d.admits}
        hint={d.admitsHint}
        options={ticketTypes}
        ticked={ticked}
        error={error}
      />
      <Message state={state} />
      {state.done && <Done>{t.dashboard.saved}</Done>}
      <Submit pending={pending}>{entrance ? d.save : d.add}</Submit>
    </form>
  );
}

export function EventMessageForm({ t, lang, organisation, event }: Common & { organisation: string; event: string }) {
  const [state, action, pending] = useActionState(sendEventMessage, {});
  const m = t.dashboard.messages;
  const form = "event-message";
  return (
    <form
      action={action}
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        if (!window.confirm(m.confirm)) e.preventDefault();
      }}
    >
      <Hidden fields={{ lang, organisation, event }} />
      <Field form={form} name="subject" label={m.subject} state={state} maxLength={150} />
      <Field form={form} name="body" label={m.body} state={state} multiline maxLength={5000} hint={m.hint} />
      <Message state={state} />
      {state.done && <Done>{m.sent}</Done>}
      <Submit pending={pending}>{m.send}</Submit>
    </form>
  );
}
