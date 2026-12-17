"use client";

import { useActionState, useRef } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import { locales, type Locale } from "@/i18n/locales";
import { sendTicket } from "@/lib/transfer";
import { Message, Spinner } from "../../forms";
import { buttonClass, inputClass } from "../../styles";

/** Each language by its own name, as people look for theirs. */
const languageNames: Record<Locale, string> = { en: "English", de: "Deutsch" };

/**
 * A button under a ticket that opens a dialog to send it to someone else. `ticket` names one of the
 * order that `token` opens; without it, `token` is a holder's link.
 */
export function SendTicket({ t, lang, token, ticket }: { t: Dictionary; lang: Locale; token: string; ticket?: string }) {
  const [state, action, pending] = useActionState(sendTicket, {});
  const dialog = useRef<HTMLDialogElement>(null);
  const id = `send-${ticket ?? "held"}`;
  const s = t.transfer;
  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white"
      >
        <SendIcon />
        {s.send}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-2xl border border-line bg-surface p-0 text-left text-foreground shadow-2xl backdrop:bg-night/60 backdrop:backdrop-blur-sm open:animate-enter"
        onClick={(e) => {
          // A click on the backdrop lands on the dialog itself.
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <form action={action} className="flex flex-col gap-4 p-6" noValidate>
          <input type="hidden" name="lang" value={lang} />
          <input type="hidden" name="token" value={token} />
          {ticket && <input type="hidden" name="ticket" value={ticket} />}
          <div className="flex flex-col gap-1">
            <h2 id={`${id}-title`} className="font-display text-xl font-bold tracking-tight">
              {s.title}
            </h2>
            <p className="text-sm text-muted">{s.intro}</p>
          </div>
          <Input id={id} name="name" label={s.name} autoComplete="off" state={state} />
          <Input id={id} name="email" label={s.email} type="email" autoComplete="off" state={state} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-locale`} className="text-sm font-medium">
              {s.language}
            </label>
            <select key={state.values?.locale ?? lang} id={`${id}-locale`} name="locale" defaultValue={state.values?.locale || lang} className={inputClass}>
              {locales.map((l) => (
                <option key={l} value={l}>
                  {languageNames[l]}
                </option>
              ))}
            </select>
          </div>
          <Message state={state} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => dialog.current?.close()} className={buttonClass("ghost")}>
              {s.cancel}
            </button>
            <button type="submit" disabled={pending} aria-busy={pending || undefined} className={buttonClass()}>
              {pending && <Spinner />}
              {s.submit}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

function Input({
  id,
  name,
  label,
  type = "text",
  autoComplete,
  state,
}: {
  id: string;
  name: string;
  label: string;
  type?: string;
  autoComplete: string;
  state: { fields?: Record<string, string>; values?: Record<string, string> };
}) {
  const field = `${id}-${name}`;
  const error = state.fields?.[name];
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={field} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={field}
        name={name}
        type={type}
        autoComplete={autoComplete}
        required
        defaultValue={state.values?.[name]}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${field}-error` : undefined}
        className={inputClass}
      />
      {error && (
        <p id={`${field}-error`} className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function SendIcon() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2 7 9M14 2l-4.5 12L7 9 2 6.5 14 2Z" />
    </svg>
  );
}
