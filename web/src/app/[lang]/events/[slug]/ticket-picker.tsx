"use client";

import { useActionState, useEffect, useState, type ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { placeOrder } from "@/lib/checkout";
import type { FormState } from "@/lib/form-data";
import { formatPrice } from "@/lib/money";
import { taxOn } from "@/lib/tax";
import { Field, Spinner } from "../../forms";
import { buttonClass, inputClass } from "../../styles";

/** The event's tax, named and written as the visitor reads it. */
export type PickerTax = { ratePpm: number; included: boolean; label: string };

export type PickerTicket = {
  id: string;
  name: string;
  price_minor: number;
  /** How many one order can have; 0 when it isn't on sale. */
  max: number;
  /** The description, sales status and limits, drawn by the page. */
  details: ReactNode;
};

/** The tickets of an event with a count for each, a live total, and the buyer's details once something is chosen. */
export function TicketPicker({
  t,
  lang,
  slug,
  currency,
  tickets,
  tax,
  queueToken,
  onQueueOver,
}: {
  t: Dictionary;
  lang: Locale;
  slug: string;
  currency: string;
  tickets: PickerTicket[];
  tax: PickerTax;
  /** The waiting room's token of a buyer let in, sent with the order. */
  queueToken?: string;
  /** Called when the order was refused because the buyer's turn has run out. */
  onQueueOver?: () => void;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(placeOrder, {});
  useEffect(() => {
    if (state.queueOver) onQueueOver?.();
  }, [state, onQueueOver]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const change = (id: string, by: number, max: number) =>
    setCounts((now) => ({ ...now, [id]: Math.min(max, Math.max(0, (now[id] ?? 0) + by)) }));
  const chosen = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const total = tickets.reduce((sum, ticket) => sum + ticket.price_minor * (counts[ticket.id] ?? 0), 0);
  const price = (minor: number) => formatPrice(minor, currency, lang);
  const taxAmount = taxOn(total, tax.ratePpm, tax.included);
  const toPay = tax.included ? total : total + taxAmount;

  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="slug" value={slug} />
      {queueToken && <input type="hidden" name="queue_token" value={queueToken} />}
      <ul className="flex flex-col divide-y divide-line">
        {tickets.map((ticket) => {
          const count = counts[ticket.id] ?? 0;
          const error = state.fields?.[ticket.id];
          return (
            <li key={ticket.id} className="flex flex-col gap-1.5 py-4 first:pt-0">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-col">
                  <span className="font-medium">{ticket.name}</span>
                  <span className="font-display text-lg font-bold tabular-nums">
                    {ticket.price_minor === 0 ? t.home.free : price(ticket.price_minor)}
                  </span>
                </div>
                {ticket.max > 0 && (
                  <Stepper
                    count={count}
                    max={ticket.max}
                    fewer={t.checkout.fewer.replace("{name}", ticket.name)}
                    more={t.checkout.more.replace("{name}", ticket.name)}
                    onChange={(by) => change(ticket.id, by, ticket.max)}
                  />
                )}
              </div>
              {count > 0 && <input type="hidden" name={`quantity.${ticket.id}`} value={count} />}
              {ticket.details}
              {error && <p className="animate-enter text-sm text-danger">{error}</p>}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-col gap-1 border-t border-line pt-4">
        {tax.ratePpm > 0 && !tax.included && (
          <div className="flex items-baseline justify-between text-sm text-muted">
            <span>{tax.label}</span>
            <span className="tabular-nums">{price(taxAmount)}</span>
          </div>
        )}
        <div className="flex items-baseline justify-between">
          <span className="text-muted">{t.checkout.total}</span>
          <span key={toPay} className="animate-pop font-display text-2xl font-bold tabular-nums">
            {price(toPay)}
          </span>
        </div>
        {tax.ratePpm > 0 && tax.included && total > 0 && (
          <div className="flex items-baseline justify-between text-xs text-muted">
            <span>{t.tax.includes.replace("{tax}", tax.label)}</span>
            <span className="tabular-nums">{price(taxAmount)}</span>
          </div>
        )}
      </div>

      {state.error && (
        <p role="alert" className="animate-enter rounded-xl bg-danger-bg p-3 text-sm text-danger">
          {state.error}
        </p>
      )}

      {chosen > 0 && (
        <fieldset className="flex animate-enter flex-col gap-4">
          <legend className="mb-3 font-display font-bold tracking-tight">{t.checkout.details}</legend>
          <Field name="name" label={t.fields.name} autoComplete="name" state={state} />
          <Field name="email" label={t.fields.email} type="email" autoComplete="email" hint={t.checkout.detailsNote} state={state} />
          <PromoCode t={t} state={state} />
          <button type="submit" disabled={pending} aria-busy={pending || undefined} className={`${buttonClass()} w-full`}>
            {pending && <Spinner />}
            {toPay === 0 ? t.checkout.getFree : t.checkout.reserve.replace("{total}", price(toPay))}
          </button>
          {toPay > 0 && <p className="text-center text-xs text-muted">{t.checkout.hold}</p>}
        </fieldset>
      )}
    </form>
  );
}

function Stepper({
  count,
  max,
  fewer,
  more,
  onChange,
}: {
  count: number;
  max: number;
  fewer: string;
  more: string;
  onChange: (by: number) => void;
}) {
  const step = "flex size-9 items-center justify-center rounded-full text-lg transition-[background-color,transform] duration-150 hover:bg-surface-2 active:scale-90 disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <div className="flex shrink-0 items-center gap-1 rounded-full border border-line bg-surface p-0.5 shadow-xs">
      <button type="button" aria-label={fewer} disabled={count === 0} onClick={() => onChange(-1)} className={step}>
        −
      </button>
      <span key={count} aria-live="polite" className={`w-6 text-center font-medium tabular-nums ${count > 0 ? "animate-pop" : "text-muted"}`}>
        {count}
      </span>
      <button type="button" aria-label={more} disabled={count >= max} onClick={() => onChange(1)} className={step}>
        +
      </button>
    </div>
  );
}


/** The promo code field, folded away until the buyer has one; open when the code was refused or kept. */
function PromoCode({ t, state }: { t: Dictionary; state: FormState }) {
  const error = state.fields?.promo_code;
  return (
    <details open={Boolean(error || state.values?.promo_code)} className="group/promo">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-sm font-medium text-primary [&::-webkit-details-marker]:hidden">
        {t.checkout.promoAsk}
      </summary>
      <div className="mt-3 flex animate-enter flex-col gap-1.5">
        <label htmlFor="promo_code" className="text-sm font-medium">
          {t.checkout.promo}
        </label>
        <input
          id="promo_code"
          name="promo_code"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          defaultValue={state.values?.promo_code}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "promo_code-error" : undefined}
          className={`${inputClass} font-mono tracking-wider uppercase`}
        />
        {error && (
          <p id="promo_code-error" className="animate-enter text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}
